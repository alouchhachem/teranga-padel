-- Tests de l'inscription sans compte : demande (anon), validations (e-mail, conditions, appareil), champ piège,
-- doublon, 3 demandes en attente par e-mail et par tableau, limites par appareil / adresse IP / e-mail (empreintes,
-- aucune IP en clair), liste d'attente, e-mail de confirmation à usage unique, lien d'annulation (usage unique,
-- promotion de la liste d'attente), contacts lisibles par l'organisateur et les co-organisateurs seulement,
-- e-mails de validation / refus (sans compte et avec compte), promotion d'une équipe sans compte, rattachement à
-- un compte au même e-mail vérifié (déclencheur et claim_guest_registrations, jamais sans vérification ni pour un
-- compte anonyme), inscription avec compte (téléphone privé), duplication (contacts non recopiés), suppression.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/inscription_sans_compte.sql
-- Chaque échec lève une erreur ; « SANS COMPTE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Africa/Dakar';

create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.expect_error(sql text, label text, expected text default null) returns void
language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if expected is not null and position(expected in sqlerrm) = 0 then
      raise exception 'ÉCHEC % : erreur inattendue « % »', label, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ÉCHEC % : aucune erreur levée', label;
end;
$$;

create function tests.expect_equal(actual text, expected text, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'ÉCHEC % : « % » au lieu de « % »', label, actual, expected;
  end if;
end;
$$;

create function tests.login(p_user text, p_anon boolean default false) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
  perform set_config('request.jwt.claims', case when p_user is null then '' else jsonb_build_object('sub', p_user, 'is_anonymous', p_anon)::text end, false);
end;
$$;

create function tests.expect_equal(actual boolean, expected boolean, label text) returns void
language sql as $$ select tests.expect_equal(actual::text, expected::text, label) $$;

-- Adresse IP vue par l'API (en-tête posé par Cloudflare ; x-forwarded-for falsifié en premier).
create function tests.ip(p_ip text) returns void
language plpgsql as $$
begin
  perform set_config('request.headers', case when p_ip is null then '' else
    jsonb_build_object('cf-connecting-ip', p_ip, 'x-forwarded-for', '6.6.6.6, ' || p_ip)::text end, false);
end;
$$;

-- Lecture sans RLS (vérifications).
create function tests.val(p_sql text) returns text
language plpgsql security definer as $$
declare
  v text;
begin
  execute p_sql into v;
  return v;
end;
$$;

-- Demande sans compte (double) : renvoie le résultat jsonb.
create function tests.guest(p_draw text, p1 text, p2 text, p_email text, p_device text default 'appareil-0001',
  p_website text default null, p_waitlist boolean default false, p_phone text default null) returns jsonb
language sql as $$
  select public.register_team_guest(current_setting(p_draw)::uuid, null, null,
    jsonb_build_array(jsonb_build_object('full_name', p1, 'seed', 120), jsonb_build_object('full_name', p2, 'seed', null)),
    p_email, p_phone, true, 'en', p_device, p_website, p_waitlist);
$$;

grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set joueur '00000000-0000-4000-8000-0000000000b1'
\set awa '00000000-0000-4000-8000-0000000000d1'
\set anonyme '00000000-0000-4000-8000-0000000000d2'
\set khady '00000000-0000-4000-8000-0000000000d3'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, email_confirmed_at) values
  (:'orga', 'orga@test.fr', '{"display_name":"Olivia Orga"}', false, now()),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Camille Co"}', false, now()),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arthur Arbitre"}', false, now()),
  (:'joueur', 'joueur@test.fr', '{"display_name":"Jules Joueur"}', false, now()),
  (:'anonyme', null, '{}', true, null);
update public.profiles set locale = 'de' where id = :'joueur';

-- ============ Tournoi publié : P250 (double, 4 places, 10 000 F CFA par joueur), Fermé ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament('Open sans compte (test)', 'padel', null, current_date + 10, current_date + 11,
  'Club', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P250 Mixte', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'registration_link', true), '{}')::text, false);
select set_config('tests.d2', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'Fermé', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'registration_link', true), '{}')::text, false);
select public.set_payment_settings(current_setting('tests.t')::uuid, 'XOF',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d'), 'amount', 10000, 'per', 'player')));
reset role;
insert into public.tournament_members (tournament_id, user_id, role, joined_at) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', now()),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee', now());
update public.draws set registration_open = false where id = current_setting('tests.d2')::uuid;

-- ============ Tournoi non publié : refusé ============
set role anon;
select tests.login(null);
select tests.ip('41.82.1.1');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', 'awa@example.com')$$,
  'tournoi non publié', 'pas encore ouvertes');
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;

-- ============ Validations ============
set role anon;
select tests.expect_error($$select tests.guest('tests.d2', 'Awa Diop', 'Moussa Sarr', 'awa@example.com')$$, 'lien fermé', 'fermées');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', 'awa@example')$$, 'e-mail sans domaine', 'Adresse e-mail invalide.');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', 'awa diop@example.com')$$, 'e-mail avec espace', 'Adresse e-mail invalide.');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', '')$$, 'e-mail vide', 'Adresse e-mail invalide.');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', 'awa@example.com', 'x')$$, 'appareil invalide', 'Appareil invalide.');
select tests.expect_error(format($$select public.register_team_guest(%L, null, null, '[{"full_name":"Awa Diop"},{"full_name":"Moussa Sarr"}]',
  'awa@example.com', null, false, 'fr', 'appareil-0001')$$, current_setting('tests.d')), 'conditions non acceptées', 'Acceptez les conditions');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', '', 'awa@example.com')$$, 'deux joueurs attendus', 'Deux joueurs attendus.');
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', 'awa@example.com', p_phone => 'abc')$$, 'téléphone invalide', 'téléphone');

-- ============ Champ piège : réponse « envoyée », rien n'est créé ============
select tests.expect_equal(tests.guest('tests.d', 'Robot Un', 'Robot Deux', 'robot@example.com', 'appareil-robot', 'http://spam.example')::text,
  '{"status": "pending", "team_id": null, "mail_token": null}', 'champ piège : réponse identique sans équipe');
reset role;
select tests.expect_equal(tests.val(format('select count(*) from public.teams where draw_id = %L', current_setting('tests.d'))), '0', 'champ piège : aucune équipe');

-- ============ Demande sans compte ============
set role anon;
select set_config('tests.r1', tests.guest('tests.d', 'Awa Diop', 'Moussa Sarr', ' Awa.Diop@Example.com ', p_phone => '+221 77 123 45 67')::text, false);
select set_config('tests.g1', current_setting('tests.r1')::jsonb ->> 'team_id', false);
select tests.expect_equal(current_setting('tests.r1')::jsonb ->> 'status', 'pending', 'demande en attente de validation');
select tests.expect_equal((current_setting('tests.r1')::jsonb ->> 'mail_token') is not null, true, 'jeton d''e-mail renvoyé');
reset role;
select tests.expect_equal(tests.val(format('select status || ''/'' || coalesce(registered_by::text, ''-'') || ''/'' || coalesce(contact_phone, ''-'') from public.teams where id = %L', current_setting('tests.g1'))),
  'pending/-/-', 'équipe sans compte, téléphone hors de teams');
select tests.expect_equal(tests.val(format('select email || '' '' || phone || '' '' || locale || '' '' || (terms_accepted_at is not null) from public.team_contacts where team_id = %L', current_setting('tests.g1'))),
  'awa.diop@example.com +221 77 123 45 67 en true', 'contact enregistré (e-mail en minuscules)');
select tests.expect_equal(tests.val(format('select string_agg(full_name || '':'' || coalesce(seed::text, ''-''), '','' order by slot) from public.team_players where team_id = %L', current_setting('tests.g1'))),
  'Awa Diop:120,Moussa Sarr:-', 'joueurs et classements');

-- Doublon (même équipe, même e-mail) ; 3 demandes en attente au plus par e-mail et par tableau.
set role anon;
select tests.expect_error($$select tests.guest('tests.d', 'moussa sarr', 'AWA DIOP', 'awa.diop@example.com')$$, 'doublon', 'déjà inscrite avec cette adresse');
select set_config('tests.g2', tests.guest('tests.d', 'Awa Diop', 'Fatou Ndiaye', 'awa.diop@example.com') ->> 'team_id', false);
select set_config('tests.g3', tests.guest('tests.d', 'Awa Diop', 'Khady Ba', 'awa.diop@example.com', 'appareil-0002') ->> 'team_id', false);
select tests.expect_error($$select tests.guest('tests.d', 'Awa Diop', 'Ousmane Sy', 'awa.diop@example.com', 'appareil-0002')$$,
  '4e demande en attente pour cet e-mail', 'déjà 3 demandes en attente');

-- ============ Confidentialité des contacts ============
select tests.expect_error('select * from public.team_contacts', 'anon : lecture directe des contacts', 'permission denied');
select tests.expect_error(format('select public.get_team_contacts(%L)', current_setting('tests.d')), 'anon : get_team_contacts', 'permission denied');
select tests.expect_error('select * from public.guest_registration_attempts', 'anon : traces des demandes', 'permission denied');
select tests.expect_error('select * from public.registration_notifications', 'anon : boîte d''envoi', 'permission denied');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error('select * from public.team_contacts', 'arbitre : lecture directe', 'permission denied');
select tests.expect_equal(public.get_team_contacts(current_setting('tests.d')::uuid)::text, '[]', 'arbitre : aucun contact');
select tests.expect_equal((select count(*)::text from public.teams where id = current_setting('tests.g1')::uuid), '1', 'arbitre : voit la demande (sans contact)');
select tests.login(:'joueur');
select tests.expect_equal(public.get_team_contacts(current_setting('tests.d')::uuid)::text, '[]', 'joueur : aucun contact');
select tests.expect_error(format($$update public.team_contacts set email = 'pirate@example.com' where team_id = %L$$, current_setting('tests.g1')), 'joueur : écriture directe', 'permission denied');
select tests.login(:'coorga');
select tests.expect_equal((select x ->> 'origin' || ' ' || (x ->> 'email') || ' ' || (x ->> 'phone') from jsonb_array_elements(public.get_team_contacts(current_setting('tests.d')::uuid)) x
  where x ->> 'team_id' = current_setting('tests.g1')), 'guest awa.diop@example.com +221 77 123 45 67', 'co-organisateur : contact visible');
select tests.login(:'orga');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.get_team_contacts(current_setting('tests.d')::uuid))), '3', 'organisateur : contacts des 3 équipes');

-- ============ Limites par appareil, adresse IP et e-mail ============
set role anon;
select tests.login(null);
-- Appareil appareil-0001 : 2 demandes (le doublon refusé ne compte pas) ; 8 de plus = 10, la 11e est refusée.
reset role;
update public.draws set registration_open = true where id = current_setting('tests.d2')::uuid;
set role anon;
select count(*) from (select tests.guest('tests.d2', 'Joueur ' || i, 'Partenaire ' || i, 'limite' || i || '@example.com', 'appareil-0001') from generate_series(1, 8) i) x;
select tests.expect_error($$select tests.guest('tests.d2', 'Joueur 11', 'Partenaire 11', 'limite11@example.com', 'appareil-0001')$$,
  '11e demande par appareil en une heure', 'Trop de demandes envoyées depuis cet appareil');
-- Autres appareils, même adresse IP : 20 par heure (12 déjà : 1 piège + 11 demandes depuis 41.82.1.1).
select count(*) from (select tests.guest('tests.d2', 'Joueuse ' || i, 'Amie ' || i, 'ip' || i || '@example.com', 'appareil-ip-' || i) from generate_series(1, 8) i) x;
select tests.expect_error($$select tests.guest('tests.d2', 'Joueuse 21', 'Amie 21', 'ip21@example.com', 'appareil-ip-21')$$,
  '21e demande par adresse IP en une heure', 'Trop de demandes envoyées depuis cet appareil');
-- Autre IP (x-forwarded-for falsifié ignoré : seule l'IP de Cloudflare compte) : accepté.
select tests.ip('41.82.2.2');
select tests.expect_equal((tests.guest('tests.d2', 'Joueuse 21', 'Amie 21', 'ip21@example.com', 'appareil-ip-21') ->> 'team_id') is not null, true, 'autre IP : acceptée');
-- E-mail : 5 demandes par jour, tous tableaux confondus (awa.diop : 3 sur P250).
select tests.guest('tests.d2', 'Awa Diop', 'Ami Un', 'awa.diop@example.com', 'appareil-e-1') is not null;
select tests.guest('tests.d2', 'Awa Diop', 'Ami Deux', 'awa.diop@example.com', 'appareil-e-2') is not null;
select tests.expect_error($$select tests.guest('tests.d2', 'Awa Diop', 'Ami Trois', 'awa.diop@example.com', 'appareil-e-3')$$,
  '6e demande par e-mail en un jour', 'Trop de demandes pour cette adresse e-mail');
reset role;
-- Empreintes seulement : ni IP, ni e-mail, ni appareil en clair.
select tests.expect_equal(tests.val($$select count(*) from public.guest_registration_attempts
  where actor like '%41.82%' or actor like '%example.com%' or actor like '%appareil%' or actor !~ '^(d|e|ip):[0-9a-f]{64}$'$$), '0',
  'traces hachées, aucune IP en clair');
-- Les traces de plus d'un jour sont effacées à la demande suivante.
update public.guest_registration_attempts set created_at = now() - interval '2 days';
set role anon;
select tests.ip('41.82.3.3');
select tests.expect_equal((tests.guest('tests.d2', 'Awa Diop', 'Ami Trois', 'awa.diop@example.com', 'appareil-e-3') ->> 'team_id') is not null, true, 'limite levée après un jour');
reset role;
select tests.expect_equal(tests.val('select count(*) from public.guest_registration_attempts where created_at < now() - interval ''1 day'''), '0', 'anciennes traces effacées');

-- ============ Liste d'attente ============
set role authenticated;
select tests.login(:'orga');
update public.teams set status = 'confirmed' where id in (current_setting('tests.g1')::uuid, current_setting('tests.g2')::uuid, current_setting('tests.g3')::uuid);
select public.save_team(current_setting('tests.d')::uuid, null, null, null, '[{"full_name":"Sy Ousmane","seed":null},{"full_name":"Ba Khady","seed":null}]');
set role anon;
select tests.login(null);
select tests.ip('41.82.4.4');
select tests.expect_error($$select tests.guest('tests.d', 'Lamine Gueye', 'Ibou Fall', 'khady.ba@example.com', 'appareil-w-1')$$, 'complet sans liste d''attente', 'complet');
select set_config('tests.w', tests.guest('tests.d', 'Lamine Gueye', 'Ibou Fall', 'khady.ba@example.com', 'appareil-w-1', p_waitlist => true)::text, false);
select tests.expect_equal(current_setting('tests.w')::jsonb ->> 'status', 'waitlisted', 'tableau complet : liste d''attente');
reset role;
select tests.expect_equal(tests.val(format('select status || '':'' || waitlist_position from public.teams where id = %L', current_setting('tests.w')::jsonb ->> 'team_id')),
  'waitlisted:1', 'position 1');

-- ============ E-mail de confirmation : jeton à usage unique ============
set role anon;
select set_config('tests.m1', public.take_guest_registration_email((current_setting('tests.r1')::jsonb ->> 'mail_token')::uuid)::text, false);
select tests.expect_equal(current_setting('tests.m1')::jsonb ->> 'email', 'awa.diop@example.com', 'e-mail : adresse');
select tests.expect_equal(concat_ws(' ', current_setting('tests.m1')::jsonb ->> 'locale', current_setting('tests.m1')::jsonb ->> 'team',
  current_setting('tests.m1')::jsonb ->> 'draw', ((current_setting('tests.m1')::jsonb ->> 'entry_fee')::numeric = 10000)::text, current_setting('tests.m1')::jsonb ->> 'entry_fee_per',
  current_setting('tests.m1')::jsonb ->> 'currency'), 'en Awa Diop / Moussa Sarr P250 Mixte true player XOF', 'e-mail : langue, équipe, tableau, prix');
select tests.expect_equal(current_setting('tests.m1')::jsonb ->> 'cancel_token' ~ '^[0-9a-f]{64}$', true, 'e-mail : lien d''annulation');
select tests.expect_equal(public.take_guest_registration_email((current_setting('tests.r1')::jsonb ->> 'mail_token')::uuid)::text, null, 'jeton d''e-mail déjà utilisé');
select tests.expect_equal(public.take_guest_registration_email(gen_random_uuid())::text, null, 'jeton d''e-mail inconnu');
reset role;
select tests.expect_equal(tests.val(format('select count(*) from public.team_contacts where team_id = %L and cancel_token_hash = encode(sha256(convert_to(%L, ''UTF8'')), ''hex'')',
  current_setting('tests.g1'), current_setting('tests.m1')::jsonb ->> 'cancel_token')), '1', 'seule l''empreinte du lien est gardée');
update public.team_contacts set mail_token_expires_at = now() - interval '1 minute' where team_id = (current_setting('tests.w')::jsonb ->> 'team_id')::uuid;
set role anon;
select tests.expect_equal(public.take_guest_registration_email((current_setting('tests.w')::jsonb ->> 'mail_token')::uuid)::text, null, 'jeton d''e-mail expiré');

-- ============ Lien d'annulation ============
select tests.expect_equal(public.get_guest_registration('0000')::text, '{"found": false}', 'lien inconnu');
select tests.expect_equal(public.get_guest_registration(repeat('a', 64))::text, '{"found": false}', 'lien faux');
select tests.expect_equal((public.get_guest_registration(current_setting('tests.m1')::jsonb ->> 'cancel_token') ->> 'status'), 'confirmed', 'page d''annulation : statut de l''équipe');
select tests.expect_equal((public.get_guest_registration(current_setting('tests.m1')::jsonb ->> 'cancel_token') ->> 'can_cancel'), 'true', 'lien valide : annulable');
select tests.expect_equal((public.get_guest_registration(current_setting('tests.m1')::jsonb ->> 'cancel_token') ? 'email'), false, 'page d''annulation : sans e-mail');
select tests.expect_equal(public.cancel_guest_registration(current_setting('tests.m1')::jsonb ->> 'cancel_token') ->> 'status', 'cancelled', 'annulation par le lien');
select tests.expect_equal(public.cancel_guest_registration(current_setting('tests.m1')::jsonb ->> 'cancel_token') ->> 'status', 'unknown', 'lien à usage unique');
reset role;
select tests.expect_equal(tests.val(format('select count(*) from public.teams where id = %L', current_setting('tests.g1'))), '0', 'équipe supprimée');
select tests.expect_equal(tests.val(format('select count(*) from public.team_contacts where team_id = %L', current_setting('tests.g1'))), '0', 'contact supprimé avec l''équipe');
-- Place libérée : l'équipe sans compte de la liste d'attente monte, prévenue à son e-mail de contact.
select tests.expect_equal(tests.val(format('select status from public.teams where id = %L', current_setting('tests.w')::jsonb ->> 'team_id')), 'confirmed', 'liste d''attente : promue');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.take_waitlist_notifications(%L)', current_setting('tests.d')), 'arbitre : e-mails de promotion', 'Vous ne pouvez pas modifier ce tableau.');
select tests.login(:'orga');
select tests.expect_equal((select string_agg(x ->> 'email' || ' ' || (x ->> 'locale') || ' ' || (x ->> 'guest') || ' ' || (x ->> 'display_name'), ',')
  from jsonb_array_elements(public.take_waitlist_notifications(current_setting('tests.d')::uuid)) x),
  'khady.ba@example.com en true Lamine Gueye', 'promotion : e-mail au contact sans compte');

-- ============ Validation / refus par l'organisateur : e-mails ============
-- Demande sans compte sur Fermé (déjà en base) et demande avec compte.
select set_config('tests.gx', tests.val(format($$select x.id from public.teams x join public.team_contacts c on c.team_id = x.id
  where x.draw_id = %L and c.email = 'ip21@example.com'$$, current_setting('tests.d2'))), false);
select tests.login(:'joueur');
select set_config('tests.a1', public.register_team(current_setting('tests.d2')::uuid, null, null,
  '[{"full_name":"Jules Joueur"},{"full_name":"Paul Partenaire"}]', '06 12 34 56 78')::text, false);
select tests.login(:'orga');
update public.teams set status = 'confirmed' where id = current_setting('tests.gx')::uuid;
update public.teams set status = 'rejected' where id = current_setting('tests.a1')::uuid;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.take_registration_notifications(%L)', current_setting('tests.d2')), 'arbitre : e-mails de décision', 'Vous ne pouvez pas modifier ce tableau.');
select tests.login(:'coorga');
select tests.expect_equal((select string_agg(x ->> 'decision' || ' ' || (x ->> 'email') || ' ' || (x ->> 'locale') || ' ' || (x ->> 'guest'), ',' order by x ->> 'decision')
  from jsonb_array_elements(public.take_registration_notifications(current_setting('tests.d2')::uuid)) x),
  'confirmed ip21@example.com en true,rejected joueur@test.fr de false', 'e-mails de validation (sans compte) et de refus (compte)');
select tests.expect_equal(public.take_registration_notifications(current_setting('tests.d2')::uuid)::text, '[]', 'envoyés une seule fois');
-- Accepté finalement : nouvel e-mail ; une décision non envoyée est remplacée par la suivante.
select set_config('tests.gy', tests.val(format($$select x.id from public.teams x join public.team_players p on p.team_id = x.id
  where x.draw_id = %L and p.full_name = 'Ami Un'$$, current_setting('tests.d2'))), false);
update public.teams set status = 'confirmed' where id = current_setting('tests.a1')::uuid;
update public.teams set status = 'rejected' where id = current_setting('tests.gy')::uuid;
update public.teams set status = 'confirmed' where id = current_setting('tests.gy')::uuid;
select tests.expect_equal((select string_agg(x ->> 'decision' || ' ' || (x ->> 'email'), ',' order by x ->> 'email')
  from jsonb_array_elements(public.take_registration_notifications(current_setting('tests.d2')::uuid)) x),
  'confirmed awa.diop@example.com,confirmed joueur@test.fr', 'dernière décision seulement');
-- Équipe saisie par l'organisation : aucun e-mail.
select tests.expect_equal(tests.val(format($$select count(*) from public.registration_notifications n join public.teams x on x.id = n.team_id
  where n.draw_id = %L and x.registered_by is null and not exists (select 1 from public.team_contacts c where c.team_id = x.id)$$, current_setting('tests.d'))), '0', 'saisie manuelle : aucun e-mail');
-- Décision vieille de plus de 7 jours : abandonnée.
reset role;
insert into public.registration_notifications (team_id, draw_id, decision, created_at)
values (current_setting('tests.a1')::uuid, current_setting('tests.d2')::uuid, 'confirmed', now() - interval '8 days');
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.take_registration_notifications(current_setting('tests.d2')::uuid)::text, '[]', 'décision trop ancienne : pas d''e-mail');

-- ============ Inscription avec compte : téléphone privé, origine « Compte » ============
select tests.expect_equal((select x ->> 'origin' || ' ' || coalesce(x ->> 'email', '-') || ' ' || (x ->> 'phone') from jsonb_array_elements(public.get_team_contacts(current_setting('tests.d2')::uuid)) x
  where x ->> 'team_id' = current_setting('tests.a1')), 'account - 06 12 34 56 78', 'compte : téléphone, pas d''e-mail affiché');
reset role;
select tests.expect_equal(tests.val(format('select coalesce(contact_phone, ''-'') from public.teams where id = %L', current_setting('tests.a1'))), '-', 'compte : téléphone hors de teams');

-- ============ Rattachement à un compte au même e-mail vérifié ============
-- Compte créé, e-mail non confirmé : rien.
insert into auth.users (id, email, raw_user_meta_data) values (:'awa', 'AWA.DIOP@example.com', '{"display_name":"Awa Diop"}');
select tests.expect_equal(tests.val($$select count(*) from public.teams where registered_by = '00000000-0000-4000-8000-0000000000d1'$$), '0', 'e-mail non vérifié : pas de rattachement');
set role authenticated;
select tests.login(:'awa');
select tests.expect_equal(public.claim_guest_registrations()::text, '0', 'claim : e-mail non vérifié refusé');
reset role;
-- Confirmation de l'e-mail : rattachement (déclencheur).
update auth.users set email_confirmed_at = now() where id = :'awa';
select tests.expect_equal(tests.val($$select count(*) from public.teams where registered_by = '00000000-0000-4000-8000-0000000000d1'$$), '5', 'e-mail confirmé : équipes rattachées');
set role authenticated;
select tests.login(:'awa');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.my_registrations(null)) x where (x ->> 'linked')::boolean), '5', 'Mes inscriptions : équipes rattachées');
select tests.login(:'orga');
select tests.expect_equal((select x ->> 'origin' || ' ' || (x ->> 'email') from jsonb_array_elements(public.get_team_contacts(current_setting('tests.d')::uuid)) x
  where x ->> 'team_id' = current_setting('tests.g2')), 'linked awa.diop@example.com', 'organisateur : « sans compte → compte créé »');
-- Nouvelle demande sans compte après la création du compte : rattachée à la connexion suivante ou par claim.
set role anon;
select tests.login(null);
select tests.ip('41.82.5.5');
select set_config('tests.g5', tests.guest('tests.d', 'Awa Diop', 'Nouveau Partenaire', 'awa.diop@example.com', 'appareil-l-1', p_waitlist => true) ->> 'team_id', false);
set role authenticated;
select tests.login(:'awa');
select tests.expect_equal(public.claim_guest_registrations()::text, '1', 'claim : nouvelle demande rattachée');
select tests.expect_equal(public.claim_guest_registrations()::text, '0', 'claim : rien de plus');
-- Compte anonyme (équipe par lien) : jamais de rattachement.
select tests.login(:'anonyme', true);
select tests.expect_equal(public.claim_guest_registrations()::text, '0', 'compte anonyme : rien');
reset role;
-- Connexion d'un compte vérifié : rattachement (déclencheur sur last_sign_in_at).
set role anon;
select tests.login(null);
select set_config('tests.g6', tests.guest('tests.d2', 'Khady Ba', 'Ousmane Sy', 'khady@example.com', 'appareil-l-2') ->> 'team_id', false);
reset role;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values (:'khady', 'khady@example.com', '{"display_name":"Khady"}', now() - interval '1 day');
select tests.expect_equal(tests.val(format('select registered_by::text from public.teams where id = %L', current_setting('tests.g6'))), :'khady', 'compte déjà confirmé : rattaché à la création');
-- Changement d'adresse : la nouvelle adresse (confirmée) rattache ses équipes.
set role anon;
select set_config('tests.g7', tests.guest('tests.d2', 'Khady Ba', 'Awa Ndiaye', 'khady.nouvelle@example.com', 'appareil-l-3') ->> 'team_id', false);
reset role;
update auth.users set email = 'khady.nouvelle@example.com' where id = :'khady';
select tests.expect_equal(tests.val(format('select registered_by::text from public.teams where id = %L', current_setting('tests.g7'))), :'khady', 'nouvelle adresse : rattachée');
-- Une équipe déjà rattachée ne change jamais de compte.
update auth.users set last_sign_in_at = now() where id = :'awa';
select tests.expect_equal(tests.val(format('select registered_by::text from public.teams where id = %L', current_setting('tests.g6'))), :'khady', 'rattachement définitif');

-- ============ Annulation d'une équipe placée dans une poule : refusée ============
set role anon;
select tests.login(null);
select set_config('tests.r8', tests.guest('tests.d2', 'Poule Un', 'Poule Deux', 'poule@example.com', 'appareil-p-1')::text, false);
select set_config('tests.m8', public.take_guest_registration_email((current_setting('tests.r8')::jsonb ->> 'mail_token')::uuid)::text, false);
reset role;
insert into public.pools (draw_id, position, name) values (current_setting('tests.d2')::uuid, 1, 'Poule A');
update public.teams set status = 'confirmed' where id = (current_setting('tests.r8')::jsonb ->> 'team_id')::uuid;
insert into public.pool_teams (pool_id, team_id, position)
select p.id, (current_setting('tests.r8')::jsonb ->> 'team_id')::uuid, 1 from public.pools p where p.draw_id = current_setting('tests.d2')::uuid;
set role anon;
select tests.expect_equal(public.get_guest_registration(current_setting('tests.m8')::jsonb ->> 'cancel_token') ->> 'can_cancel', 'false', 'placée dans une poule : non annulable');
select tests.expect_equal(public.cancel_guest_registration(current_setting('tests.m8')::jsonb ->> 'cancel_token') ->> 'status', 'in_pool', 'placée dans une poule : refus');
reset role;
select tests.expect_equal(tests.val(format('select count(*) from public.teams where id = %L', current_setting('tests.r8')::jsonb ->> 'team_id')), '1', 'équipe gardée');

-- ============ Duplication : contacts jamais recopiés ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.copy', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open sans compte (copie)', current_date + 30, true)::text, false);
reset role;
select tests.expect_equal(tests.val(format('select (count(*) > 0)::text from public.teams x join public.draws d on d.id = x.draw_id where d.tournament_id = %L', current_setting('tests.copy'))),
  'true', 'duplication : équipes confirmées recopiées');
select tests.expect_equal(tests.val(format('select count(*) from public.team_contacts c join public.draws d on d.id = c.draw_id where d.tournament_id = %L', current_setting('tests.copy'))),
  '0', 'duplication : aucun contact recopié');
select tests.expect_equal(tests.val(format('select count(*) from public.teams x join public.draws d on d.id = x.draw_id where d.tournament_id = %L and (x.registered_by is not null or x.contact_phone is not null)', current_setting('tests.copy'))),
  '0', 'duplication : ni compte ni téléphone');

-- ============ Suppression du tournoi : contacts supprimés ============
delete from public.tournaments where id = current_setting('tests.t')::uuid;
select tests.expect_equal(tests.val('select count(*) from public.team_contacts'), '0', 'contacts supprimés avec le tournoi');
select tests.expect_equal(tests.val('select count(*) from public.registration_notifications'), '0', 'e-mails en attente supprimés avec le tournoi');

select 'SANS COMPTE : tous les tests passent' as resultat;
