-- Tests de l'équipe d'organisation par lien (lot 8) : liens arbitre et co-organisateur (réglages réservés à
-- l'organisateur), arrivée sans compte (compte anonyme) ou avec son compte, droits de l'arbitre (scores, LIVE)
-- et du co-organisateur (tout sauf l'équipe d'organisation), code à 4 chiffres et limite des essais, lien coupé,
-- régénéré, expiré, retrait, « Quitter », comptes anonymes refusés partout ailleurs, auteur des scores, nettoyage.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot8_equipe.sql
-- Chaque échec lève une erreur ; « ÉQUIPE PAR LIEN : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
-- Dates du test = jours de Paris : l'accès par lien se compte en jours de Paris (`link_access_open`). Sans cela,
-- `current_date` (fuseau de la session, souvent UTC) peut être la veille ou le lendemain du jour de Paris selon
-- l'heure, et les tests « le lendemain de la fin » échouent autour de minuit.
set timezone to 'Europe/Paris';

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

-- Vrai compte (p_anon = false) ou compte anonyme ouvert par un lien (claim is_anonymous) ; IP facultative.
create function tests.login(p_user text, p_anon boolean default false, p_ip text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
  perform set_config('request.jwt.claims', case when p_user is null then '' else jsonb_build_object('sub', p_user, 'is_anonymous', p_anon)::text end, false);
  perform set_config('request.headers', case when p_ip is null then '' else jsonb_build_object('x-forwarded-for', p_ip || ', 10.0.0.1')::text end, false);
end;
$$;

create function tests.m(d text, n integer) returns uuid
language sql security definer as $$
  select id from public.matches where draw_id = current_setting(d)::uuid and number = n;
$$;
create function tests.team(d text, n integer) returns text
language sql security definer as $$
  select id::text from public.teams where draw_id = current_setting(d)::uuid and position = n;
$$;
-- Code / code à 4 chiffres d'un lien, tels que les voit l'organisateur.
create function tests.link(p jsonb, p_role text, p_key text default 'code') returns text
language sql as $$ select l ->> p_key from jsonb_array_elements(p -> 'links') l where l ->> 'role' = p_role $$;
create function tests.pt(id text, side text) returns jsonb
language sql as $$ select jsonb_build_array(jsonb_build_object('op', 'add', 'event', jsonb_build_object('id', id, 'at', 1000, 'type', 'point', 'side', side))) $$;
create function tests.visible_tournaments(p_id text) returns integer
language sql as $$ select count(*)::int from public.tournaments where id = p_id::uuid $$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}', false, now()),
  ('00000000-0000-4000-8000-00000000000c', 'coorga@test.fr', '{"display_name":"Co-orga compte"}', false, now()),
  ('00000000-0000-4000-8000-00000000000d', 'joueur@test.fr', '{"display_name":"Julie Compte"}', false, now()),
  ('00000000-0000-4000-8000-0000000000a1', null, '{}', true, now()),
  ('00000000-0000-4000-8000-0000000000a2', null, '{}', true, now()),
  ('00000000-0000-4000-8000-0000000000a3', null, '{}', true, now()),
  ('00000000-0000-4000-8000-0000000000a4', null, '{}', true, now()),
  ('00000000-0000-4000-8000-0000000000a5', null, '{}', true, now()),
  ('00000000-0000-4000-8000-0000000000a6', null, '{}', true, now() - interval '3 days'),
  ('00000000-0000-4000-8000-0000000000a7', null, '{}', true, now());

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set joueur '00000000-0000-4000-8000-00000000000d'
\set marc '00000000-0000-4000-8000-0000000000a1'
\set sofia '00000000-0000-4000-8000-0000000000a2'
\set brute '00000000-0000-4000-8000-0000000000a3'
\set julien '00000000-0000-4000-8000-0000000000a4'
\set autre '00000000-0000-4000-8000-0000000000a5'
\set vieux '00000000-0000-4000-8000-0000000000a6'
\set ancien '00000000-0000-4000-8000-0000000000a7'

-- ============ Tournoi privé de padel en cours (aujourd'hui et demain), 3 équipes, matchs ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open du Lac (test)', 'padel', null, current_date, current_date + 1, 'Club', 'Annecy',
  'private', array['T1', 'T2'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values (current_setting('tests.t')::uuid, :'coorga', 'co_organizer');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P100', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 3,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'golden_point', false),
  '{"poules":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},
    "r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select public.save_team(current_setting('tests.d')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Joueur ' || n || 'a', 'seed', null), jsonb_build_object('full_name', 'Joueur ' || n || 'b', 'seed', null)))
from generate_series(1, 3) n;
select public.save_draw_generation(current_setting('tests.d')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.d', 1), tests.team('tests.d', 2), tests.team('tests.d', 3))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.d', 2), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 2, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 3, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 2)),
    jsonb_build_object('number', 4, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)));

-- ============ Réglages des liens : organisateur seulement ============
select set_config('tests.links', public.get_team_links(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select string_agg(l ->> 'role', ',') from jsonb_array_elements(current_setting('tests.links')::jsonb -> 'links') l),
  'referee,co_organizer', 'deux liens : arbitre puis co-organisateur');
select tests.expect_equal(tests.link(current_setting('tests.links')::jsonb, 'referee') ~ '^[A-HJ-NP-Z2-9]{8}$' ||
  '/' || (tests.link(current_setting('tests.links')::jsonb, 'co_organizer', 'pin') ~ '^[0-9]{4}$')::text, 'true/true', 'code à 8 caractères, code à 4 chiffres');
select tests.expect_equal(tests.link(current_setting('tests.links')::jsonb, 'co_organizer', 'pin_required') || '/' ||
  tests.link(current_setting('tests.links')::jsonb, 'referee', 'pin_required') || '/' ||
  coalesce(tests.link(current_setting('tests.links')::jsonb, 'referee', 'pin'), 'aucun'), 'true/false/aucun', 'code demandé par défaut au co-organisateur seulement');
select tests.expect_equal(current_setting('tests.links')::jsonb ->> 'valid_until', (current_date + 2)::text, 'valable jusqu''au lendemain de la fin');
select tests.expect_equal(public.get_team_links(current_setting('tests.t')::uuid)::text, current_setting('tests.links'), 'relecture : mêmes codes (recalculés)');
select set_config('tests.ref', tests.link(current_setting('tests.links')::jsonb, 'referee'), false);
select set_config('tests.co', tests.link(current_setting('tests.links')::jsonb, 'co_organizer'), false);
select set_config('tests.pin', tests.link(current_setting('tests.links')::jsonb, 'co_organizer', 'pin'), false);
select set_config('tests.badpin', lpad(((current_setting('tests.pin')::int + 1) % 10000)::text, 4, '0'), false);

select tests.login(:'coorga');
select tests.expect_error(format('select public.get_team_links(%L)', current_setting('tests.t')), 'co-organisateur : pas les liens', 'Seul l''organisateur');
select tests.expect_error(format($$select public.set_team_link(%L, 'referee', false, null)$$, current_setting('tests.t')), 'co-organisateur : ne coupe pas les liens', 'Seul l''organisateur');
select tests.expect_error(format($$select public.regenerate_team_link(%L, 'referee', 'link')$$, current_setting('tests.t')), 'co-organisateur : ne régénère pas', 'Seul l''organisateur');
select tests.expect_error('select * from public.tournament_links', 'liens illisibles directement', 'permission denied');
select tests.expect_error('select * from public.team_link_attempts', 'essais illisibles directement', 'permission denied');
select tests.expect_error('select * from private.link_secret', 'clé secrète inaccessible', 'permission denied');
reset role;
-- Le code n'est stocké nulle part en clair (seulement son empreinte).
select tests.expect_equal((select count(*)::text from public.tournament_links l
  where l.token_hash = current_setting('tests.ref') or l.token_hash = current_setting('tests.co') or l::text like '%' || current_setting('tests.ref') || '%'), '0', 'code non stocké');
set role authenticated;

-- ============ Page d'arrivée (sans session) ============
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_team_link_info(lower(substr(current_setting('tests.ref'), 1, 4)) || '-' || substr(current_setting('tests.ref'), 5)) ->> 'status',
  'ok', 'lien trouvé (minuscules, tiret)');
select tests.expect_equal((select x ->> 'role' || '/' || (x ->> 'tournament_name') || '/' || (x ->> 'pin_required') from public.get_team_link_info(current_setting('tests.co')) x),
  'co_organizer/Open du Lac (test)/true', 'rôle, nom du tournoi, code demandé');
select tests.expect_equal(public.get_team_link_info('ZZZZ-ZZZZ') ->> 'status', 'unknown', 'code inconnu');
select tests.expect_equal(public.get_team_link_info(left(current_setting('tests.ref'), 7)) ->> 'status', 'unknown', 'code incomplet');
select tests.expect_error(format($$select public.join_tournament_by_link(%L, 'Marc')$$, current_setting('tests.ref')), 'sans session : pas d''entrée', 'permission denied');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '0', 'tournoi privé invisible');

-- ============ Arbitre sans compte (session anonyme) ============
set role authenticated;
select tests.login(:'marc', true);
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '0', 'anonyme sans lien : rien');
select tests.expect_error(format($$select public.set_match_live(%L, true)$$, tests.m('tests.d', 1)), 'anonyme sans lien : pas de score', 'saisir le score');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref'), '   ') ->> 'status', 'name', 'prénom obligatoire');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref'), repeat('x', 41)) ->> 'status', 'name', 'prénom trop long');
select tests.expect_equal((select x ->> 'status' || '/' || (x ->> 'role') || '/' || (x ->> 'anonymous') from public.join_tournament_by_link(current_setting('tests.ref'), '  Marc ', null, 'phone') x),
  'ok/referee/true', 'arbitre entré');
select tests.expect_equal((select display_name || '/' || role || '/' || joined_via_link || '/' || device from public.tournament_members
  where user_id = :'marc'), 'Marc/referee/true/phone', 'membre : prénom, rôle, par lien, appareil');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '1', 'arbitre : voit le tournoi privé');
select tests.expect_equal(public.get_team_link_info(current_setting('tests.ref')) ->> 'my_role', 'referee', 'arrivée : déjà arbitre');
-- Ce que l'arbitre peut faire : démarrer, LIVE, score.
select public.set_match_live(tests.m('tests.d', 1), true);
select public.live_push(tests.m('tests.d', 1), 'appareil-marc', tests.pt('p1', 'a'));
select public.save_match_result(tests.m('tests.d', 2), '{"kind":"sets","sets":[[6,3],[6,4]]}', 'played', null);
select tests.expect_equal((select live_by from public.match_authors where match_id = tests.m('tests.d', 1)), 'Marc', 'point LIVE saisi par Marc');
select tests.expect_equal((select score_by from public.match_authors where match_id = tests.m('tests.d', 2)), 'Marc', 'score saisi par Marc');
-- Ce qu'il ne peut pas faire : planning, tableaux, réglages, équipe d'organisation.
select tests.expect_error(format($$select public.schedule_matches(%L, %L)$$, current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('match_id', tests.m('tests.d', 3), 'court_id', null, 'starts_at', null))), 'arbitre : pas de planning', 'planning');
update public.tournaments set name = 'Piraté' where id = current_setting('tests.t')::uuid;
select tests.expect_error(format($$select public.save_draw(%L, %L, '{"name":"X"}', '{}')$$, current_setting('tests.t'), current_setting('tests.d')), 'arbitre : pas les tableaux');
select tests.expect_error(format($$select public.save_team(%L, null, null, null, '[{"full_name":"Intrus"}]')$$, current_setting('tests.d')), 'arbitre : pas les équipes');
select tests.expect_error(format('select public.get_team_links(%L)', current_setting('tests.t')), 'arbitre : pas les liens', 'Seul l''organisateur');
update public.tournament_members set role = 'organizer' where user_id = :'marc';
delete from public.tournament_members where user_id = :'orga';
reset role;
select tests.expect_equal((select name from public.tournaments where id = current_setting('tests.t')::uuid), 'Open du Lac (test)', 'réglages inchangés');
select tests.expect_equal((select string_agg(role::text, ',' order by role) from public.tournament_members where tournament_id = current_setting('tests.t')::uuid),
  'organizer,co_organizer,referee', 'équipe inchangée');
set role authenticated;

-- ============ Compte anonyme : aucun autre droit ============
select tests.expect_error($$select public.create_tournament('Tournoi anonyme', 'padel', null, current_date, current_date, 'Club', 'Ville', 'public', array['T1'], '09:00', '18:00')$$,
  'anonyme : pas de création de tournoi', 'Créez un compte');
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', current_date)$$, current_setting('tests.t')), 'anonyme : pas de duplication');
reset role;
select set_config('request.jwt.claims', '{"is_anonymous":true}', false);
select tests.expect_error(format($$insert into public.tournament_follows (user_id, tournament_id) values (%L, %L)$$, :'marc', current_setting('tests.t')),
  'anonyme : pas de suivi', 'Créez un compte');
select tests.expect_error(format($$insert into public.predictions (user_id, draw_id, picks) values (%L, %L, '{}')$$, :'marc', current_setting('tests.d')),
  'anonyme : pas de pronostic', 'Créez un compte');
select tests.expect_error(format($$insert into public.feedback (user_id, kind, message) values (%L, 'idea', 'Bonjour à tous')$$, :'marc'),
  'anonyme : pas de suggestion', 'Créez un compte');
select tests.expect_error(format($$insert into public.teams (draw_id, position, status, registered_by) values (%L, 99, 'pending', %L)$$, current_setting('tests.d'), :'marc'),
  'anonyme : pas d''inscription', 'Créez un compte');
select tests.expect_error(format($$insert into public.match_score_reports (match_id, team_id, reported_by, finish) values (%L, %L, %L, 'played')$$,
  tests.m('tests.d', 3), tests.team('tests.d', 1), :'marc'), 'anonyme : pas de proposition de score', 'Créez un compte');
select set_config('request.jwt.claims', '', false);
set role authenticated;

-- ============ Co-organisateur : code à 4 chiffres et limite des essais ============
select tests.login(:'sofia', true, '203.0.113.7');
select tests.expect_equal((select x ->> 'status' || '/' || (x ->> 'remaining') from public.join_tournament_by_link(current_setting('tests.co'), 'Sofia') x), 'pin/4', 'code manquant');
select tests.expect_equal((select x ->> 'status' || '/' || (x ->> 'remaining') from public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', current_setting('tests.badpin')) x), 'pin/3', 'mauvais code');
select public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', 'abcd');
select public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', '12345');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', current_setting('tests.badpin')) ->> 'remaining', '0', 'dernier essai');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', current_setting('tests.pin')) ->> 'status', 'locked', '5 essais : bloqué, même avec le bon code');
select tests.expect_equal(((public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', current_setting('tests.pin')) ->> 'retry_at')::timestamptz
  between now() + interval '14 minutes' and now() + interval '15 minutes')::text, 'true', 'débloqué dans 15 minutes');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '0', 'bloqué : pas entré');
-- Autre appareil (autre compte anonyme) sur la même adresse IP : bloqué aussi.
select tests.login(:'brute', true, '203.0.113.7');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Brute', current_setting('tests.pin')) ->> 'status', 'locked', 'même IP : bloqué');
-- Le lien arbitre n'est pas concerné (pas de code).
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref'), 'Brute') ->> 'status', 'ok', 'lien arbitre : pas de code');
select public.leave_team_link(current_setting('tests.t')::uuid);
-- Les essais anciens (plus de 15 minutes) ne comptent plus.
reset role;
update public.team_link_attempts set created_at = created_at - interval '16 minutes';
set role authenticated;
select tests.login(:'sofia', true, '203.0.113.7');
select tests.expect_equal((select x ->> 'status' || '/' || (x ->> 'role') from public.join_tournament_by_link(current_setting('tests.co'), 'Sofia', current_setting('tests.pin'), 'computer') x),
  'ok/co_organizer', 'après 15 minutes : bon code accepté');
-- Plafond par lien : 20 essais manqués en 15 minutes (tous appareils) bloquent le lien.
reset role;
insert into public.team_link_attempts (link_id, actor)
select l.id, 'u:' || gen_random_uuid() from public.tournament_links l, generate_series(1, 20)
where l.tournament_id = current_setting('tests.t')::uuid and l.role = 'co_organizer';
set role authenticated;
select tests.login(:'julien', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Julien', current_setting('tests.pin')) ->> 'status', 'locked', '20 essais sur le lien : bloqué');
-- Le code régénéré par l'organisateur efface les essais ; l'ancien code ne marche plus.
select tests.login(:'orga');
select public.regenerate_team_link(current_setting('tests.t')::uuid, 'co_organizer', 'pin');
select set_config('tests.pin2', tests.link(public.get_team_links(current_setting('tests.t')::uuid), 'co_organizer', 'pin'), false);
-- Code tiré au hasard : 1 chance sur 10 000 de retomber sur l'ancien ; on régénère alors (test déterministe).
do $$
begin
  for i in 1..20 loop
    exit when current_setting('tests.pin2') <> current_setting('tests.pin');
    perform public.regenerate_team_link(current_setting('tests.t')::uuid, 'co_organizer', 'pin');
    perform set_config('tests.pin2', tests.link(public.get_team_links(current_setting('tests.t')::uuid), 'co_organizer', 'pin'), false);
  end loop;
end;
$$;
select tests.expect_equal((current_setting('tests.pin2') <> current_setting('tests.pin'))::text, 'true', 'nouveau code à 4 chiffres');
select tests.expect_equal(tests.link(public.get_team_links(current_setting('tests.t')::uuid), 'co_organizer'), current_setting('tests.co'), 'le lien ne change pas');
select tests.login(:'julien', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Julien', current_setting('tests.pin')) ->> 'status', 'pin', 'ancien code refusé');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Julien D.', current_setting('tests.pin2')) ->> 'status', 'ok', 'nouveau code accepté');
-- Code désactivé par l'organisateur : plus demandé.
select tests.login(:'orga');
select public.set_team_link(current_setting('tests.t')::uuid, 'co_organizer', null, false);
select tests.expect_error(format($$select public.set_team_link(%L, 'referee', null, true)$$, current_setting('tests.t')), 'pas de code pour l''arbitre', '4 chiffres');
select tests.login(:'autre', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Autre') ->> 'status', 'ok', 'sans code demandé : entré');
select public.leave_team_link(current_setting('tests.t')::uuid);
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '0', 'Quitter : plus d''accès');
select tests.login(:'orga');
select public.set_team_link(current_setting('tests.t')::uuid, 'co_organizer', null, true);

-- Droits du co-organisateur par lien : tout gérer, sauf l'équipe d'organisation.
select tests.login(:'sofia', true);
select public.schedule_matches(current_setting('tests.t')::uuid,
  jsonb_build_array(jsonb_build_object('match_id', tests.m('tests.d', 3), 'court_id', (select id from public.courts where tournament_id = current_setting('tests.t')::uuid and name = 'T1'),
    'starts_at', (current_date::text || ' 10:00:00+01')::timestamptz)));
update public.tournaments set organizer_name = 'Club du Lac' where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select organizer_name from public.tournaments where id = current_setting('tests.t')::uuid), 'Club du Lac', 'co-organisateur : réglages');
select public.save_team(current_setting('tests.d')::uuid, tests.team('tests.d', 1)::uuid, null, null,
  '[{"full_name":"Joueur 1a","seed":null},{"full_name":"Joueur 1b bis","seed":null}]');
select tests.expect_error(format('select public.get_team_links(%L)', current_setting('tests.t')), 'co-organisateur par lien : pas les liens', 'Seul l''organisateur');
select tests.expect_error(format('select public.remove_link_members(%L, array[%L]::uuid[])', current_setting('tests.t'), :'marc'), 'co-organisateur : ne retire personne', 'Seul l''organisateur');
delete from public.tournament_members where user_id = :'marc';
select tests.expect_error(format($$insert into public.tournament_members (tournament_id, user_id, role) values (%L, %L, 'co_organizer')$$, current_setting('tests.t'), :'ancien'),
  'co-organisateur : n''ajoute personne');
delete from public.tournaments where id = current_setting('tests.t')::uuid;
reset role;
select tests.expect_equal((select count(*)::text from public.tournaments where id = current_setting('tests.t')::uuid), '1', 'tournoi non supprimé');
select tests.expect_equal((select count(*)::text from public.tournament_members where user_id = :'marc'), '1', 'arbitre toujours là');
set role authenticated;

-- ============ Lien coupé, lien régénéré ============
select tests.login(:'orga');
select public.set_team_link(current_setting('tests.t')::uuid, 'referee', false, null);
select tests.expect_equal(tests.link(public.get_team_links(current_setting('tests.t')::uuid), 'referee', 'enabled'), 'false', 'lien arbitre coupé');
select tests.login(:'autre', true);
select tests.expect_equal(public.get_team_link_info(current_setting('tests.ref')) ->> 'status', 'disabled', 'arrivée : lien coupé');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref'), 'Autre') ->> 'status', 'disabled', 'lien coupé : refusé');
select tests.login(:'marc', true);
select public.set_match_live(tests.m('tests.d', 3), true);
select public.set_match_live(tests.m('tests.d', 3), false);
select tests.login(:'orga');
select public.set_team_link(current_setting('tests.t')::uuid, 'referee', true, null);
select public.regenerate_team_link(current_setting('tests.t')::uuid, 'referee', 'link');
select set_config('tests.ref2', tests.link(public.get_team_links(current_setting('tests.t')::uuid), 'referee'), false);
select tests.expect_equal((current_setting('tests.ref2') <> current_setting('tests.ref'))::text, 'true', 'nouveau lien');
select tests.login(:'autre', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref'), 'Autre') ->> 'status', 'unknown', 'ancien lien refusé');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref2'), 'Paul') ->> 'status', 'ok', 'nouveau lien accepté');
select tests.login(:'marc', true);
select public.live_push(tests.m('tests.d', 1), 'appareil-marc', tests.pt('p2', 'b'));
select tests.expect_equal((select revision::text from public.match_live where match_id = tests.m('tests.d', 1)), '2', 'déjà entré : garde l''accès après régénération');

-- ============ Personnes entrées par lien, retrait ============
select tests.login(:'orga');
select tests.expect_equal((select string_agg((x ->> 'display_name') || ':' || (x ->> 'role') || ':' || coalesce(x ->> 'device', '-') || ':' || (x ->> 'anonymous'), ',' order by x ->> 'joined_at')
  from jsonb_array_elements(public.get_team_links(current_setting('tests.t')::uuid) -> 'members') x),
  'Marc:referee:phone:true,Sofia:co_organizer:computer:true,Julien D.:co_organizer:-:true,Paul:referee:-:true', 'liste des personnes entrées par lien');
select tests.expect_equal(public.remove_link_members(current_setting('tests.t')::uuid, array[:'marc', :'orga', :'coorga']::uuid[])::text, '1', 'retrait : seulement les personnes par lien');
select tests.login(:'marc', true);
select tests.expect_error(format($$select public.live_push(%L, 'appareil-marc', %L)$$, tests.m('tests.d', 1), tests.pt('p3', 'a')), 'retiré : plus de LIVE', 'saisir le score');
select tests.expect_error(format($$select public.save_match_result(%L, '{"kind":"sets","sets":[[6,3],[6,4]]}', 'played', null)$$, tests.m('tests.d', 1)), 'retiré : plus de score', 'saisir le score');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t'))::text, '0', 'retiré : tournoi invisible');
select tests.expect_equal(public.my_link_access()::text, '[]', 'retiré : plus d''accès par lien');
select tests.expect_equal((select score_by from public.match_authors where match_id = tests.m('tests.d', 2)), null, 'retiré : historique illisible');
select tests.login(:'orga');
select tests.expect_equal((select score_by from public.match_authors where match_id = tests.m('tests.d', 2)), 'Marc', 'historique gardé après le retrait');
select tests.login(:'coorga');
select tests.expect_equal((select live_by from public.match_authors where match_id = tests.m('tests.d', 1)), 'Marc', 'co-organisateur : voit l''auteur');
set role anon;
select tests.login(null);
select tests.expect_error('select * from public.match_authors', 'visiteur : auteurs illisibles', 'permission denied');
set role authenticated;

-- ============ Avec son compte (« J'ai un compte : me connecter ») ============
select tests.login(:'joueur');
select tests.expect_equal((select x ->> 'status' || '/' || (x ->> 'role') || '/' || (x ->> 'anonymous') from public.join_tournament_by_link(current_setting('tests.ref2'), 'Julie') x),
  'ok/referee/false', 'vrai compte : arbitre par lien');
select tests.expect_equal((select x ->> 'role' || '/' || (x ->> 'display_name') || '/' || (x ->> 'open') from jsonb_array_elements(public.my_link_access()) x), 'referee/Julie/true', 'mon accès par lien');
select public.set_match_live(tests.m('tests.d', 3), true);
select public.save_match_result(tests.m('tests.d', 3), '{"kind":"sets","sets":[[6,1],[6,2]]}', 'played', null);
select tests.expect_equal((select score_by from public.match_authors where match_id = tests.m('tests.d', 3)), 'Julie', 'score saisi par Julie');
-- Le co-organisateur qui ouvre le lien arbitre garde son rôle ; l'organisateur aussi.
select tests.login(:'sofia', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref2'), 'Sofia') ->> 'role', 'co_organizer', 'co-organisateur garde son rôle');
select tests.login(:'orga');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref2'), 'Orga') ->> 'role', 'organizer', 'organisateur garde son rôle');
select tests.expect_equal((select role::text || '/' || joined_via_link from public.tournament_members where user_id = :'orga'), 'organizer/false', 'organisateur inchangé');
-- Un arbitre qui ouvre le lien co-organisateur le devient.
select tests.login(:'joueur');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.co'), 'Julie', current_setting('tests.pin2')) ->> 'role', 'co_organizer', 'arbitre → co-organisateur');

-- ============ Fin du tournoi : accès coupé le lendemain ============
select tests.login(:'orga');
select set_config('tests.t2', public.create_tournament(
  'Ancien tournoi', 'padel', null, current_date - 1, current_date, 'Club', 'Annecy', 'private', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.ref3', tests.link(public.get_team_links(current_setting('tests.t2')::uuid), 'referee'), false);
select tests.login(:'ancien', true);
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref3'), 'Léa') ->> 'status', 'ok', 'tournoi fini aujourd''hui : lien valable');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t2'))::text, '1', 'accès le dernier jour');
reset role;
update public.tournaments set starts_on = current_date - 3, ends_on = current_date - 1 where id = current_setting('tests.t2')::uuid;
set role authenticated;
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t2'))::text, '1', 'accès le lendemain de la fin');
reset role;
update public.tournaments set starts_on = current_date - 4, ends_on = current_date - 2 where id = current_setting('tests.t2')::uuid;
set role authenticated;
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t2'))::text, '0', 'expiré : tournoi invisible');
select tests.expect_equal((select count(*)::text from public.tournament_members where tournament_id = current_setting('tests.t2')::uuid), '0', 'expiré : sa ligne aussi');
select tests.expect_equal((select x ->> 'open' from jsonb_array_elements(public.my_link_access()) x), 'false', 'expiré : accès fermé');
select tests.expect_equal(public.join_tournament_by_link(current_setting('tests.ref3'), 'Léa') ->> 'status', 'expired', 'lien expiré');
select tests.expect_equal(public.get_team_link_info(current_setting('tests.ref3')) ->> 'status', 'expired', 'arrivée : lien expiré');
select tests.login(:'orga');
select tests.expect_equal(tests.visible_tournaments(current_setting('tests.t2'))::text, '1', 'l''organisateur garde l''accès');

-- ============ Nettoyage des comptes anonymes ============
set role authenticated;
select tests.expect_error('select public.cleanup_anonymous_users()', 'nettoyage interdit aux apps', 'permission denied');
reset role;
update auth.users set created_at = now() - interval '2 days' where is_anonymous;
select tests.expect_equal(public.cleanup_anonymous_users()::text, '3', 'comptes anonymes sans accès supprimés');
select tests.expect_equal((select count(*)::text from auth.users where is_anonymous and id in (:'marc', :'brute', :'vieux')), '0', 'sans accès : supprimés');
select tests.expect_equal((select count(*)::text from auth.users where is_anonymous and id in (:'sofia', :'julien', :'ancien', :'autre')), '4', 'avec accès (même expiré depuis peu) : gardés');
update public.tournaments set starts_on = current_date - 12, ends_on = current_date - 10 where id = current_setting('tests.t2')::uuid;
select tests.expect_equal(public.cleanup_anonymous_users(7)::text, '1', 'accès expiré depuis plus de 7 jours : supprimé');
select tests.expect_equal((select count(*)::text from auth.users where id = :'ancien'), '0', 'compte expiré supprimé');
select tests.expect_equal((select score_by from public.match_authors where match_id = tests.m('tests.d', 2)), 'Marc', 'prénom gardé après suppression du compte');

select 'ÉQUIPE PAR LIEN : tous les tests passent' as resultat;
