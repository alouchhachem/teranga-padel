-- Tests de la connexion avec Google côté base : création du profil (nom et langue par défaut, complétés ensuite par le
-- site / l'app), rattachement des inscriptions sans compte à un compte Google (e-mail vérifié par Google), liaison d'un
-- compte e-mail / mot de passe existant, jamais de rattachement sans e-mail vérifié.
-- Les écritures de Supabase Auth (GoTrue) sur auth.users sont reproduites dans leur ordre réel :
--   nouveau compte : insert (métadonnées Google, raw_app_meta_data.provider = google) → update email_confirmed_at
--   (adresse vérifiée par Google) → update last_sign_in_at (session) ;
--   compte existant relié : update raw_user_meta_data (fusion des données Google) → update last_sign_in_at.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/connexion_google.sql
-- Chaque échec lève une erreur ; « GOOGLE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Europe/Paris';

-- Colonne de Supabase absente du stub : fournisseur du compte.
alter table auth.users add column if not exists raw_app_meta_data jsonb;

create schema tests;
grant usage on schema tests to anon, authenticated;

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

create function tests.ip(p_ip text) returns void
language plpgsql as $$
begin
  perform set_config('request.headers', jsonb_build_object('cf-connecting-ip', p_ip)::text, false);
end;
$$;

create function tests.val(p_sql text) returns text
language plpgsql security definer as $$
declare
  v text;
begin
  execute p_sql into v;
  return v;
end;
$$;

-- Demande sans compte (double) : renvoie l'identifiant de l'équipe.
create function tests.guest(p1 text, p2 text, p_email text, p_device text) returns text
language sql as $$
  select public.register_team_guest(current_setting('tests.d')::uuid, null, null,
    jsonb_build_array(jsonb_build_object('full_name', p1, 'seed', null), jsonb_build_object('full_name', p2, 'seed', null)),
    p_email, null, true, 'fr', p_device, null, false) ->> 'team_id';
$$;

-- Équipes rattachées à un compte.
create function tests.linked(p_user text) returns text
language sql security definer as $$
  select count(*)::text from public.teams where registered_by = p_user::uuid
$$;

grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set awa '00000000-0000-4000-8000-0000000000f1'
\set moussa '00000000-0000-4000-8000-0000000000f2'
\set fatou '00000000-0000-4000-8000-0000000000f3'
\set nonverifie '00000000-0000-4000-8000-0000000000f4'

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (:'orga', 'orga@test.fr', '{"display_name":"Olivia Orga"}', now());

-- Tournoi publié, tableau double ouvert (16 places).
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament('Open Google (test)', 'padel', null, current_date + 10, current_date + 11,
  'Club', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P250', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 16,
    'pool_count', 4, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'registration_link', true), '{}')::text, false);
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;

-- Inscriptions sans compte (adresses Gmail ; casse différente pour Awa).
set role anon;
select tests.login(null);
select tests.ip('41.82.9.1');
select set_config('tests.g1', tests.guest('Awa Diop', 'Moussa Sarr', 'Awa.Diop@gmail.com', 'appareil-g-0001'), false);
select set_config('tests.g2', tests.guest('Fatou Ba', 'Ina Sy', 'fatou.ba@gmail.com', 'appareil-g-0002'), false);
select set_config('tests.g3', tests.guest('Non Vérifié', 'Autre Joueur', 'nonverifie@exemple.sn', 'appareil-g-0003'), false);
reset role;

-- ============ Nouveau compte Google : insert, puis adresse confirmée, puis session ============
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values (:'awa', 'awa.diop@gmail.com',
  '{"iss":"https://accounts.google.com","sub":"108000000000000000001","name":"Awa Diop","full_name":"Awa Diop","email":"awa.diop@gmail.com","email_verified":true,"picture":"https://lh3.googleusercontent.com/a/exemple","avatar_url":"https://lh3.googleusercontent.com/a/exemple","provider_id":"108000000000000000001","phone_verified":false}',
  '{"provider":"google","providers":["google"]}', null);
select tests.expect_equal(tests.linked(:'awa'), '0', 'insert sans adresse confirmée : pas encore de rattachement');
-- Profil créé par handle_new_user : sans display_name, nom = début de l'e-mail, langue par défaut (complétés par le site / l'app).
select tests.expect_equal(tests.val(format('select display_name || '' '' || locale from public.profiles where id = %L', :'awa')),
  'awa.diop fr', 'profil Google : nom et langue par défaut');
update auth.users set email_confirmed_at = now() where id = :'awa';
select tests.expect_equal(tests.linked(:'awa'), '1', 'adresse vérifiée par Google : équipe rattachée (même e-mail, casse ignorée)');
update auth.users set last_sign_in_at = now() where id = :'awa';
select tests.expect_equal(tests.linked(:'awa'), '1', 'session : rien de plus');
select tests.expect_equal(tests.val(format('select (registered_by = %L and linked_at is not null)::text from public.teams x join public.team_contacts c on c.team_id = x.id where x.id = %L',
  :'awa', current_setting('tests.g1'))), 'true', 'contact marqué rattaché');

-- Après la connexion, le site / l'app complètent le profil (completeOAuthProfile) : règles d'accès du compte lui-même.
set role authenticated;
select tests.login(:'awa');
update public.profiles set display_name = 'Awa Diop', locale = 'de' where id = :'awa';
select tests.expect_equal(tests.val(format('select display_name || '' '' || locale from public.profiles where id = %L', :'awa')),
  'Awa Diop de', 'profil complété : nom Google, langue de la page');
select tests.expect_equal(tests.val(format('select raw_user_meta_data ->> ''locale'' from auth.users where id = %L', :'awa')),
  'de', 'langue recopiée dans les métadonnées (e-mails)');
-- Nouvelle demande sans compte au même e-mail après la création du compte : rattachée par claim (« Mes demandes »).
set role anon;
select tests.login(null);
select set_config('tests.g4', tests.guest('Awa Diop', 'Khady Ndiaye', 'awa.diop@gmail.com', 'appareil-g-0004'), false);
set role authenticated;
select tests.login(:'awa');
select tests.expect_equal(public.claim_guest_registrations()::text, '1', 'claim d''un compte Google : nouvelle demande rattachée');
reset role;

-- ============ Compte Google créé déjà vérifié (insert avec email_confirmed_at) ============
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at, last_sign_in_at) values (:'fatou', 'fatou.ba@gmail.com',
  '{"name":"Fatou Ba","full_name":"Fatou Ba","email_verified":true}', '{"provider":"google","providers":["google"]}', now(), now());
select tests.expect_equal(tests.linked(:'fatou'), '1', 'insert vérifié : équipe rattachée à la création');

-- ============ Compte e-mail / mot de passe existant relié à Google (même adresse vérifiée) ============
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values (:'moussa', 'moussa.sarr@gmail.com',
  '{"display_name":"Moussa","locale":"en"}', '{"provider":"email","providers":["email"]}', now() - interval '30 days');
set role anon;
select tests.login(null);
select set_config('tests.g5', tests.guest('Moussa Sarr', 'Awa Diop', 'moussa.sarr@gmail.com', 'appareil-g-0005'), false);
reset role;
-- GoTrue : identité Google ajoutée au même compte, métadonnées fusionnées, fournisseurs mis à jour, puis session.
update auth.users set raw_user_meta_data = raw_user_meta_data || '{"name":"Moussa Sarr","full_name":"Moussa Sarr","email_verified":true}',
  raw_app_meta_data = '{"provider":"email","providers":["email","google"]}' where id = :'moussa';
update auth.users set last_sign_in_at = now() where id = :'moussa';
select tests.expect_equal(tests.linked(:'moussa'), '1', 'compte existant relié : équipe rattachée à la connexion Google');
select tests.expect_equal(tests.val(format('select display_name || '' '' || locale from public.profiles where id = %L', :'moussa')),
  'Moussa en', 'compte existant : nom et langue choisis gardés');
select tests.expect_equal(tests.val($$select count(*) from auth.users where email = 'moussa.sarr@gmail.com'$$), '1', 'un seul compte');

-- ============ Adresse non vérifiée : jamais de rattachement ============
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values (:'nonverifie', 'nonverifie@exemple.sn',
  '{"name":"Non Vérifié","email_verified":false}', '{"provider":"google","providers":["google"]}', null);
update auth.users set last_sign_in_at = now() where id = :'nonverifie';
select tests.expect_equal(tests.linked(:'nonverifie'), '0', 'adresse non vérifiée : pas de rattachement');
set role authenticated;
select tests.login(:'nonverifie');
select tests.expect_equal(public.claim_guest_registrations()::text, '0', 'claim : adresse non vérifiée refusée');
reset role;
select tests.expect_equal(tests.val(format('select (registered_by is null)::text from public.teams where id = %L', current_setting('tests.g3'))),
  'true', 'équipe restée sans compte');

-- ============ Une équipe rattachée ne change jamais de compte ============
update auth.users set last_sign_in_at = now() where id = :'fatou';
select tests.expect_equal(tests.val(format('select registered_by::text from public.teams where id = %L', current_setting('tests.g2'))),
  :'fatou', 'rattachement définitif');

\echo 'GOOGLE : tous les tests passent'
