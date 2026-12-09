-- Tests de l'appel des équipes par notification et des annonces : droits (organisateur, co-organisateur, arbitre
-- par lien ; joueur et inconnu refusés), destinataires et canaux (notification, e-mail de secours, aucun selon les
-- préférences et le réglage du tournoi), textes dans la langue du joueur, limite d'un appel par minute, rappel
-- (2e appel), réponses d'Expo (reçu, appareil désinscrit → e-mail de secours), jetons d'e-mail à usage unique,
-- e-mails non configurés, site injoignable, annonces (tableau, regroupement par compte, limites, page publique,
-- retrait), appareils des joueurs, tables illisibles directement, rappel automatique (une fois par heure prévue)
-- et nettoyage.
-- Sur un Postgres nu (pg_net simulé ci-dessous) :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/appels.sql
-- Chaque échec lève une erreur ; « APPELS : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Africa/Dakar';

-- pg_net simulé : les requêtes sont enregistrées, les réponses écrites à la main par le test.
create schema net;
create table net.requests (id bigserial primary key, url text, body jsonb);
create table net._http_response (
  id bigint primary key, status_code integer, content_type text, headers jsonb, content text,
  timed_out boolean, error_msg text, created timestamptz default now()
);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
returns bigint language sql as $$ insert into net.requests (url, body) values (url, body) returning id $$;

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

create function tests.team(d text, n integer) returns uuid
language sql security definer as $$ select id from public.teams where draw_id = current_setting(d)::uuid and position = n $$;
create function tests.m(d text, n integer) returns uuid
language sql security definer as $$ select id from public.matches where draw_id = current_setting(d)::uuid and number = n $$;
-- Détail d'un appel « équipe:canal:état[:raison][:erreur] », trié par équipe.
create function tests.detail(p jsonb) returns text
language sql as $$
  select string_agg(concat_ws(':', d ->> 'label', d ->> 'channel', d ->> 'status', d ->> 'reason', d ->> 'error'), ' | ' order by d ->> 'label')
  from jsonb_array_elements(p) d
$$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}', false),
  ('00000000-0000-4000-8000-00000000000c', 'coorga@test.fr', '{"display_name":"Co-orga"}', false),
  ('00000000-0000-4000-8000-0000000000a1', null, '{}', true),
  ('00000000-0000-4000-8000-0000000000b1', 'issa@test.fr', '{"display_name":"Issa Joueur","locale":"en"}', false),
  ('00000000-0000-4000-8000-0000000000b2', 'sagne@test.fr', '{"display_name":"Sagne Joueur"}', false),
  ('00000000-0000-4000-8000-0000000000b3', 'autre@test.fr', '{"display_name":"Autre"}', false);

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set marc '00000000-0000-4000-8000-0000000000a1'
\set issa '00000000-0000-4000-8000-0000000000b1'
\set sagne '00000000-0000-4000-8000-0000000000b2'
\set autre '00000000-0000-4000-8000-0000000000b3'

-- ============ Tournoi de padel publié, 4 équipes (2 avec compte), matchs, arbitre entré par lien ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open des appels (test)', 'padel', null, current_date, current_date + 1, 'Club', 'Annecy',
  'public', array['Court 4', 'Court 5'], '09:00', '22:00')::text, false);
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P500 Hommes', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'golden_point', false),
  '{"poules":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},
    "r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select public.save_team(current_setting('tests.d')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', p[1], 'seed', null), jsonb_build_object('full_name', p[2], 'seed', null)))
from (values (array['Issa', 'Zein']), (array['Sagne', 'Diene']), (array['Alpha', 'Beta']), (array['Gamma', 'Delta'])) v (p);
select public.save_draw_generation(current_setting('tests.d')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.d', 1), tests.team('tests.d', 2), tests.team('tests.d', 3), tests.team('tests.d', 4))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 2)),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 2, 'team_a', tests.team('tests.d', 3), 'team_b', tests.team('tests.d', 4)),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 3, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 4, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 4, 'team_a', tests.team('tests.d', 2), 'team_b', tests.team('tests.d', 4)),
    jsonb_build_object('number', 5, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 5, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 4)),
    jsonb_build_object('number', 6, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 6, 'team_a', tests.team('tests.d', 2), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 7, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)));
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
-- Équipes 1 et 2 inscrites par leur compte ; 3 et 4 saisies à la main (sans compte).
update public.teams set registered_by = :'issa' where id = tests.team('tests.d', 1);
update public.teams set registered_by = :'sagne' where id = tests.team('tests.d', 2);
update public.profiles set locale = 'en' where id = :'issa';
-- Match 1 au Court 4 à 13:50 (dans 30 minutes), match 2 sans terrain ni heure.
update public.matches set court_id = (select id from public.courts where tournament_id = current_setting('tests.t')::uuid and name = 'Court 4'),
  starts_at = date_trunc('minute', now()) + interval '30 minutes' where id = tests.m('tests.d', 1);
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at)
values (current_setting('tests.t')::uuid, :'marc', 'referee', 'Marc', true, now()),
       (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', null, false, now());
-- Appareil d'Issa (jeton Expo).
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[issa-telephone-1]', :'issa', 'ios');

-- ============ Tables illisibles directement ============
set role authenticated;
select tests.login(:'orga');
select tests.expect_error('select * from public.push_tokens', 'jetons illisibles', 'permission denied');
select tests.expect_error('select * from public.notification_deliveries', 'envois illisibles', 'permission denied');
select tests.expect_error('select * from public.match_calls', 'appels illisibles', 'permission denied');
select tests.expect_error('select * from public.announcements', 'annonces illisibles', 'permission denied');
select tests.expect_error('select * from private.notification_texts', 'textes privés', 'permission denied');
select tests.expect_error('select public.process_notifications()', 'traitement réservé', 'permission denied');
select tests.expect_error('select public.run_call_reminders()', 'rappels réservés', 'permission denied');
select tests.expect_error('select public.purge_notifications()', 'nettoyage réservé', 'permission denied');

-- ============ Droits d'appel ============
select tests.login(:'issa');
select tests.expect_error(format('select public.call_match(%L)', tests.m('tests.d', 1)), 'joueur : pas d''appel', 'Seule l''équipe d''organisation');
select tests.expect_error(format('select public.get_match_calls(%L)', tests.m('tests.d', 1)), 'joueur : pas de détail', 'Seule l''équipe d''organisation');
select tests.login(:'autre');
select tests.expect_error(format('select public.call_match(%L)', tests.m('tests.d', 1)), 'inconnu : pas d''appel', 'Seule l''équipe d''organisation');
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.call_match(%L)', tests.m('tests.d', 1)), 'visiteur : pas d''appel', 'permission denied');
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format('select public.call_match(%L)', tests.m('tests.d', 7)), 'équipes inconnues', 'pas encore connues');

-- Prévision avant l'appel : Issa notification, Sagne e-mail (pas d'appareil).
select tests.expect_equal((select string_agg(p ->> 'label' || ':' || (p ->> 'channel') || ':' || coalesce(p ->> 'reason', '-'), ' | ')
  from jsonb_array_elements(public.get_match_calls(tests.m('tests.d', 1)) -> 'preview') p),
  'Issa / Zein:push:- | Sagne / Diene:email:no_device', 'prévision : notification, e-mail de secours');

-- ============ Appel par l'arbitre entré par lien (session anonyme) ============
select tests.login(:'marc', true);
select set_config('tests.call', public.call_match(tests.m('tests.d', 1))::text, false);
select tests.expect_equal(current_setting('tests.call')::jsonb ->> 'status', 'ok', 'arbitre par lien : appel envoyé');
select tests.expect_equal((select x -> 'call' ->> 'kind' || '/' || (x -> 'call' ->> 'number') || '/' || (x -> 'call' ->> 'created_by_name') from (select current_setting('tests.call')::jsonb x) q),
  'call/1/Marc', 'appel n°1, par Marc');
select tests.expect_equal(tests.detail(current_setting('tests.call')::jsonb -> 'call' -> 'deliveries'),
  'Issa / Zein:push:pending | Sagne / Diene:email:pending:no_device', 'détail : notification en cours, e-mail en cours');
reset role;
-- Notification d'Issa (anglais) vers Expo ; e-mail de Sagne : jeton envoyé au site.
select tests.expect_equal((select url from net.requests where id = 1), 'https://exp.host/--/api/v2/push/send', 'notification vers Expo');
select tests.expect_equal((select body -> 0 ->> 'to' from net.requests where id = 1), 'ExponentPushToken[issa-telephone-1]', 'jeton de l''appareil');
select tests.expect_equal((select body -> 0 ->> 'title' from net.requests where id = 1), '📣 You''re up! Court 4', 'titre en anglais avec le terrain');
select tests.expect_equal((select body -> 0 ->> 'body' from net.requests where id = 1),
  'Issa / Zein – Sagne / Diene · P500 Hommes. Your match starts at ' || to_char((select starts_at from public.matches where id = tests.m('tests.d', 1)) at time zone 'Africa/Dakar', 'HH24:MI') || ', please head to the court.',
  'texte : équipes, tableau, heure de Paris');
select tests.expect_equal((select (body -> 0 -> 'data' ->> 'type') || '/' || (body -> 0 -> 'data' ->> 'matchId') from net.requests where id = 1),
  'call/' || tests.m('tests.d', 1), 'données : ouvrir le match');
select tests.expect_equal((select url from net.requests where id = 2), 'https://tournaone.com/api/appels/emails', 'e-mail : requête au site');
select tests.expect_equal((select (body -> 'secrets' ->> 0) = (select email_secret::text from public.notification_deliveries where user_id = :'sagne') from net.requests where id = 2)::text,
  'true', 'e-mail : jeton à usage unique, sans adresse');
select tests.expect_equal((select count(*)::text from net.requests where body::text like '%@test.fr%'), '0', 'aucune adresse envoyée par la base');
select tests.expect_equal((select title from public.notification_deliveries where user_id = :'sagne'), '📣 C''est à vous ! Court 4', 'texte de l''e-mail en français');

-- Deuxième appel dans la minute : refusé avec le délai.
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.call_match(tests.m('tests.d', 1)) ->> 'status', 'too_soon', 'un appel par minute');
select tests.expect_equal(((public.get_match_calls(tests.m('tests.d', 1)) ->> 'retry_in')::int between 1 and 60)::text, 'true', 'délai restant');

-- ============ Réponses d'Expo et du site ============
reset role;
insert into net._http_response (id, status_code, content) values (1, 200, '{"data":[{"status":"ok","id":"ticket-1"}]}');
set role authenticated;
select tests.login(:'orga');
select set_config('tests.calls', public.get_match_calls(tests.m('tests.d', 1))::text, false);
select tests.expect_equal(tests.detail(current_setting('tests.calls')::jsonb -> 'calls' -> 0 -> 'deliveries'),
  'Issa / Zein:push:ok | Sagne / Diene:email:pending:no_device', 'notification reçue par Expo');

-- Le site échange le jeton (une seule fois), puis rend compte : e-mails pas encore configurés.
reset role;
select set_config('tests.secret', (select body -> 'secrets' ->> 0 from net.requests where id = 2), false);
set role anon;
select tests.login(null);
select tests.expect_equal(public.take_notification_emails(array[gen_random_uuid()])::text, '[]', 'jeton inconnu : rien');
select set_config('tests.mail', public.take_notification_emails(array[current_setting('tests.secret')::uuid])::text, false);
select tests.expect_equal((select x -> 0 ->> 'email' || '/' || (x -> 0 ->> 'locale') || '/' || (x -> 0 ->> 'kind') || '/' || (x -> 0 ->> 'match_id') from (select current_setting('tests.mail')::jsonb x) q),
  'sagne@test.fr/fr/call/' || tests.m('tests.d', 1), 'site : adresse, langue, match');
select tests.expect_equal(public.take_notification_emails(array[current_setting('tests.secret')::uuid])::text, '[]', 'jeton à usage unique');
select tests.expect_equal(public.finish_notification_emails(jsonb_build_array(jsonb_build_object('secret', current_setting('tests.secret'), 'sent', false, 'reason', 'disabled')))::text, '1', 'compte rendu');
select tests.expect_equal(public.finish_notification_emails(jsonb_build_array(jsonb_build_object('secret', current_setting('tests.secret'), 'sent', true)))::text, '0', 'compte rendu une seule fois');
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.detail(public.get_match_calls(tests.m('tests.d', 1)) -> 'calls' -> 0 -> 'deliveries'),
  'Issa / Zein:push:ok | Sagne / Diene:email:failed:no_device:email_disabled', 'e-mail non envoyé : envoi pas configuré');

-- ============ Rappel (2e appel) : appareil désinscrit → e-mail de secours ; site injoignable ============
reset role;
update public.match_calls set created_at = created_at - interval '2 minutes' where match_id = tests.m('tests.d', 1);
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.call2', public.call_match(tests.m('tests.d', 1))::text, false);
select tests.expect_equal((current_setting('tests.call2')::jsonb -> 'call' ->> 'number'), '2', 'rappel : 2e appel');
reset role;
select tests.expect_equal((select body -> 0 ->> 'title' from net.requests where url like '%exp.host%' order by id desc limit 1), '📣 Calling again! Court 4', 'titre du rappel');
select set_config('tests.req', (select max(id)::text from net.requests where url like '%exp.host%'), false);
insert into net._http_response (id, status_code, content)
values (current_setting('tests.req')::bigint, 200, '{"data":[{"status":"error","message":"not registered","details":{"error":"DeviceNotRegistered"}}]}');
set role authenticated;
select tests.login(:'coorga');
select tests.expect_equal(tests.detail(public.get_match_calls(tests.m('tests.d', 1)) -> 'calls' -> 0 -> 'deliveries'),
  'Issa / Zein:email:pending:push_failed | Sagne / Diene:email:pending:no_device', 'appareil désinscrit : e-mail de secours');
reset role;
select tests.expect_equal((select count(*)::text from public.push_tokens where user_id = :'issa'), '0', 'jeton désinscrit retiré');
-- Le site ne répond pas : au bout de 3 minutes, « e-mail indisponible ».
update public.notification_deliveries set updated_at = now() - interval '4 minutes' where status = 'pending';
set role authenticated;
select tests.login(:'coorga');
select tests.expect_equal(tests.detail(public.get_match_calls(tests.m('tests.d', 1)) -> 'calls' -> 0 -> 'deliveries'),
  'Issa / Zein:email:failed:push_failed:email_unavailable | Sagne / Diene:email:failed:no_device:email_unavailable', 'site injoignable');
select tests.expect_equal(jsonb_array_length(public.get_match_calls(tests.m('tests.d', 1)) -> 'calls')::text, '2', 'deux appels dans le détail');

-- ============ Préférences et réglage du tournoi ============
select tests.login(:'issa');
select public.register_push_token('ExponentPushToken[issa-telephone-2]', 'android', 'Pixel');
select tests.expect_equal(public.my_push_devices()::text, '1', 'appareil enregistré');
select tests.expect_error($$select public.register_push_token('pas-un-jeton', 'ios')$$, 'jeton invalide', 'Valeur invalide');
update public.profiles set notify_push = false where id = :'issa';
select tests.login(:'sagne');
update public.profiles set notify_email = false where id = :'sagne';
select tests.expect_equal((select count(*)::text from public.profiles where id = :'issa' and notify_push), '0', 'préférence d''un autre compte lue');
select tests.login(:'orga');
select tests.expect_equal((select string_agg(p ->> 'channel' || ':' || coalesce(p ->> 'reason', '-'), ' | ')
  from jsonb_array_elements(public.get_match_calls(tests.m('tests.d', 1)) -> 'preview') p),
  'email:push_off | none:unreachable', 'notifications coupées → e-mail ; e-mails refusés → aucun');
update public.tournaments set call_email_fallback = false where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select string_agg(p ->> 'channel' || ':' || coalesce(p ->> 'reason', '-'), ' | ')
  from jsonb_array_elements(public.get_match_calls(tests.m('tests.d', 1)) -> 'preview') p),
  'none:unreachable | none:unreachable', 'e-mail de secours désactivé');
update public.tournaments set call_email_fallback = true where id = current_setting('tests.t')::uuid;
select tests.login(:'issa');
update public.profiles set notify_push = true where id = :'issa';
select tests.login(:'sagne');
update public.profiles set notify_email = true where id = :'sagne';
-- Match sans compte : « sans compte » pour les deux équipes, titre sans terrain.
select tests.login(:'orga');
select tests.expect_equal(tests.detail(public.call_match(tests.m('tests.d', 2)) -> 'call' -> 'deliveries'),
  'Alpha / Beta:none:skipped:no_account | Gamma / Delta:none:skipped:no_account', 'équipes sans compte : à appeler au micro');
select tests.expect_equal(public.get_call_marks(current_setting('tests.t')::uuid) -> tests.m('tests.d', 2)::text ->> 'count', '1', 'pastille du match appelé');
select tests.login(:'autre');
select tests.expect_equal(public.get_call_marks(current_setting('tests.t')::uuid)::text, '{}', 'pastilles : équipe d''organisation seulement');

-- Appareil : un autre compte se connecte sur le même téléphone ; retrait ; compte anonyme refusé.
select tests.login(:'sagne');
select public.register_push_token('ExponentPushToken[issa-telephone-2]', 'android', 'Pixel');
select tests.expect_equal(public.my_push_devices()::text, '1', 'appareil repris par le nouveau compte');
select tests.login(:'issa');
select tests.expect_equal(public.my_push_devices()::text, '0', 'plus chez l''ancien compte');
select public.unregister_push_token('ExponentPushToken[issa-telephone-2]');
select tests.login(:'sagne');
select tests.expect_equal(public.my_push_devices()::text, '1', 'un autre compte ne retire pas l''appareil');
select public.unregister_push_token('ExponentPushToken[issa-telephone-2]');
select tests.expect_equal(public.my_push_devices()::text, '0', 'appareil retiré');
select tests.login(:'marc', true);
select tests.expect_error($$select public.register_push_token('ExponentPushToken[anonyme-0001]', 'ios')$$, 'compte anonyme : pas d''appareil', 'Créez un compte');

-- ============ Annonces ============
select tests.login(:'marc', true);
select tests.expect_error(format($$select public.send_announcement(%L, null, 'Coucou')$$, current_setting('tests.t')), 'arbitre : pas d''annonce', 'Seuls l''organisateur');
select tests.expect_error(format($$select public.get_call_overview(%L)$$, current_setting('tests.t')), 'arbitre : pas de réglages', 'Seuls l''organisateur');
select tests.login(:'coorga');
select tests.expect_error(format($$select public.send_announcement(%L, null, '   ')$$, current_setting('tests.t')), 'annonce vide', 'entre 1 et 280');
select tests.expect_error(format($$select public.send_announcement(%L, null, %L)$$, current_setting('tests.t'), repeat('x', 281)), 'annonce trop longue', 'entre 1 et 280');
select tests.expect_error(format($$select public.send_announcement(%L, %L, 'x')$$, current_setting('tests.t'), gen_random_uuid()), 'tableau d''un autre tournoi', 'Tableau introuvable');
reset role;
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[issa-telephone-3]', :'issa', 'ios');
-- Sagne inscrit aussi l'équipe 4 : une seule annonce pour son compte.
update public.teams set registered_by = :'sagne' where id = tests.team('tests.d', 4);
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.ann', public.send_announcement(current_setting('tests.t')::uuid, null,
  '  Remise des prix du P500 Hommes à 21:00 sur le Central.  ')::text, false);
select tests.expect_equal(current_setting('tests.ann')::jsonb -> 'announcement' ->> 'message', 'Remise des prix du P500 Hommes à 21:00 sur le Central.', 'annonce enregistrée');
select tests.expect_equal(tests.detail(current_setting('tests.ann')::jsonb -> 'announcement' -> 'deliveries'),
  'Alpha / Beta:none:skipped:no_account | Gamma / Delta · Sagne / Diene:email:pending:no_device | Issa / Zein:push:pending', 'un envoi par compte, équipes sans compte comptées');
reset role;
select tests.expect_equal((select body -> 0 ->> 'title' || ' / ' || (body -> 0 ->> 'body') from net.requests where url like '%exp.host%' order by id desc limit 1),
  'Announcement from the organiser / Remise des prix du P500 Hommes à 21:00 sur le Central.', 'notification de l''annonce (langue du joueur, message tel quel)');
-- Le site répond 404 (route absente) : e-mail indisponible tout de suite, sans attendre 3 minutes.
insert into net._http_response (id, status_code, content)
select max(id), 404, 'introuvable' from net.requests where url like '%/api/appels/emails';
set role authenticated;
select tests.login(:'coorga');
select tests.expect_equal((select tests.detail(a -> 'deliveries') from jsonb_array_elements(public.get_call_overview(current_setting('tests.t')::uuid) -> 'announcements') a limit 1),
  'Alpha / Beta:none:skipped:no_account | Gamma / Delta · Sagne / Diene:email:failed:no_device:email_unavailable | Issa / Zein:push:pending', 'site en erreur : e-mail indisponible aussitôt');
reset role;
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.send_announcement(current_setting('tests.t')::uuid, current_setting('tests.d')::uuid, 'Encore') ->> 'status', 'too_soon', 'une annonce par minute');
reset role;
update public.announcements set created_at = created_at - interval '2 minutes';
set role authenticated;
select tests.login(:'orga');
select set_config('tests.ann2', public.send_announcement(current_setting('tests.t')::uuid, current_setting('tests.d')::uuid, 'Poules du P500 : terrains 4 et 5.')::text, false);
select tests.expect_equal(current_setting('tests.ann2')::jsonb ->> 'status', 'ok', 'annonce à un tableau');
select set_config('tests.overview', public.get_call_overview(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select x -> 'reach' ->> 'teams' || '/' || (x -> 'reach' ->> 'push') || '/' || (x -> 'reach' ->> 'email') || '/' || (x -> 'reach' ->> 'no_account')
  from (select current_setting('tests.overview')::jsonb x) q), '4/1/2/1', 'équipes joignables : 1 notification, 2 e-mails, 1 sans compte');
select tests.expect_equal(jsonb_array_length(current_setting('tests.overview')::jsonb -> 'announcements')::text, '2', 'annonces de l''écran de réglages');

-- Page publique et écran TV : sans compte, tournoi publié.
set role anon;
select tests.login(null);
select tests.expect_equal((select string_agg(a ->> 'message' || ':' || coalesce(a ->> 'draw_name', 'tous'), ' | ')
  from jsonb_array_elements(public.get_public_announcements((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid))) a),
  'Poules du P500 : terrains 4 et 5.:P500 Hommes | Remise des prix du P500 Hommes à 21:00 sur le Central.:tous', 'annonces publiques, la plus récente d''abord');
set role authenticated;
select tests.login(:'orga');
select public.hide_announcement((current_setting('tests.ann2')::jsonb -> 'announcement' ->> 'id')::uuid);
select tests.login(:'marc', true);
select tests.expect_error(format('select public.hide_announcement(%L)', current_setting('tests.ann')::jsonb -> 'announcement' ->> 'id'), 'arbitre : ne retire pas', 'Seuls l''organisateur');
set role anon;
select tests.login(null);
select tests.expect_equal(jsonb_array_length(public.get_public_announcements((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid)))::text, '1', 'annonce retirée');
reset role;
update public.tournaments set status = 'draft' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.expect_equal(jsonb_array_length(public.get_public_announcements((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid)))::text, '0', 'tournoi non publié : rien');
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
update public.announcements set created_at = now() - interval '3 days';
set role anon;
select tests.expect_equal(jsonb_array_length(public.get_public_announcements((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid)))::text, '0', 'annonces de plus de deux jours : plus affichées');

-- ============ Rappel automatique (pg_cron) ============
reset role;
-- Match 3 dans 8 minutes, match 5 dans 40 minutes ; réglage 10 minutes.
update public.matches set starts_at = date_trunc('minute', now()) + interval '8 minutes' where id = tests.m('tests.d', 3);
update public.matches set starts_at = date_trunc('minute', now()) + interval '40 minutes' where id = tests.m('tests.d', 5);
select tests.expect_equal(public.run_call_reminders()::text, '0', 'rappel désactivé par défaut');
set role authenticated;
select tests.login(:'orga');
update public.tournaments set call_reminder_minutes = 10 where id = current_setting('tests.t')::uuid;
select tests.expect_error(format('update public.tournaments set call_reminder_minutes = 7 where id = %L', current_setting('tests.t')), 'délai invalide', 'check');
select tests.login(:'marc', true);
update public.tournaments set call_reminder_minutes = 30 where id = current_setting('tests.t')::uuid;
reset role;
select tests.expect_equal((select call_reminder_minutes::text from public.tournaments where id = current_setting('tests.t')::uuid), '10', 'arbitre : ne change pas le réglage');
select tests.expect_equal(public.run_call_reminders()::text, '1', 'rappel du match 3 (dans 8 minutes)');
select tests.expect_equal((select kind || '/' || coalesce(created_by::text, 'auto') from public.match_calls where match_id = tests.m('tests.d', 3)), 'reminder/auto', 'rappel automatique');
select tests.expect_equal((select body -> 0 ->> 'title' from net.requests where url like '%exp.host%' order by id desc limit 1), 'Reminder: match in 8 min', 'texte du rappel');
select tests.expect_equal(public.run_call_reminders()::text, '0', 'pas de second rappel pour la même heure');
-- Match décalé d'une minute : nouveau rappel (après 10 minutes sans appel).
update public.matches set starts_at = starts_at + interval '1 minute' where id = tests.m('tests.d', 3);
select tests.expect_equal(public.run_call_reminders()::text, '0', 'pas de rappel juste après un appel');
update public.match_calls set created_at = created_at - interval '11 minutes' where match_id = tests.m('tests.d', 3);
select tests.expect_equal(public.run_call_reminders()::text, '1', 'match décalé : nouveau rappel');
-- Match terminé ou commencé : pas de rappel.
update public.matches set starts_at = date_trunc('minute', now()) + interval '5 minutes', status = 'in_progress' where id = tests.m('tests.d', 6);
select tests.expect_equal(public.run_call_reminders()::text, '0', 'match commencé : pas de rappel');

-- ============ Nettoyage ============
update public.notification_deliveries set created_at = now() - interval '2 days';
insert into public.push_tokens (token, user_id, platform, updated_at) values ('ExponentPushToken[vieux-telephone]', :'sagne', 'ios', now() - interval '200 days');
select public.purge_notifications();
select tests.expect_equal((select count(*)::text from public.push_tokens where token = 'ExponentPushToken[vieux-telephone]'), '0', 'appareil inactif depuis 6 mois retiré');
select tests.expect_equal((select count(*)::text from public.notification_deliveries where push_tokens is not null or email_secret is not null or title is not null), '0', 'jetons et textes effacés après un jour');
select tests.expect_equal((select count(*)::text from public.notification_deliveries where status in ('pending', 'sending')), '0', 'plus rien en attente');
select tests.expect_equal((select (count(*) > 0)::text from public.match_calls), 'true', 'appels gardés tant que le tournoi n''est pas fini depuis 30 jours');

select 'APPELS : tous les tests passent' as resultat;
