-- Tests du LIVE scoring (lot 5) : droits d'écriture (organisation et arbitres seulement), démarrage du
-- match à l'ouverture du LIVE, opérations idempotentes et annulation, match terminé, lecture publique
-- (tableaux aux équipes publiques, tournoi publié), réactions avec et sans compte et leurs limites,
-- publication du temps réel.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot5_live.sql
-- Chaque échec lève une erreur ; « LIVE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1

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

create function tests.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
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
-- Opérations : ajout d'un point, annulation.
create function tests.pt(id text, side text) returns jsonb
language sql as $$ select jsonb_build_object('op', 'add', 'event', jsonb_build_object('id', id, 'at', 1000, 'type', 'point', 'side', side)) $$;
create function tests.rm(id text) returns jsonb
language sql as $$ select jsonb_build_object('op', 'remove', 'id', id) $$;
create function tests.ids(p jsonb) returns text
language sql as $$ select coalesce(string_agg(e ->> 'id', ',' order by n), '') from jsonb_array_elements(p -> 'events') with ordinality x (e, n) $$;
-- Ligne du direct (lecture directe, RLS) : nombre de lignes visibles.
create function tests.visible_live() returns integer
language sql as $$ select count(*)::int from public.match_live $$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000b', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000c', 'coorga@test.fr', '{"display_name":"Co-orga"}'),
  ('00000000-0000-4000-8000-00000000000d', 'joueur@test.fr', '{"display_name":"Joueur"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set arbitre '00000000-0000-4000-8000-00000000000b'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set joueur '00000000-0000-4000-8000-00000000000d'

-- ============ Tournoi de padel : tableau public (3 équipes, 1 poule) et tableau aux équipes cachées ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open LIVE', 'padel', null, '2027-05-08', '2027-05-09', 'Club', 'Annecy',
  'public', array['T1', 'T2'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'arbitre', 'referee'),
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"P100","kind":"double","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":3,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":5,"golden_point":true}',
  '{"poules":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},
    "r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select set_config('tests.h', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"Caché","kind":"double","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":2,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},
    "r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select public.save_team(current_setting('tests.d')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Joueur ' || n || 'a', 'seed', null), jsonb_build_object('full_name', 'Joueur ' || n || 'b', 'seed', null)))
from generate_series(1, 3) n;
select public.save_team(current_setting('tests.h')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Caché ' || n || 'a', 'seed', null), jsonb_build_object('full_name', 'Caché ' || n || 'b', 'seed', null)))
from generate_series(1, 2) n;
select public.save_draw_generation(current_setting('tests.d')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.d', 1), tests.team('tests.d', 2), tests.team('tests.d', 3))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.d', 2), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 2, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 3)),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 3, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 2)),
    jsonb_build_object('number', 4, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)));
select public.save_draw_generation(current_setting('tests.h')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.h', 1), tests.team('tests.h', 2))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.h', 1), 'team_b', tests.team('tests.h', 2)),
    jsonb_build_object('number', 2, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)));
reset role;
update public.draws set teams_public = (id = current_setting('tests.d')::uuid) where tournament_id = current_setting('tests.t')::uuid;
set role authenticated;

-- ============ Publication du temps réel ============
select tests.expect_equal((select string_agg(tablename, ',' order by tablename) from pg_publication_tables where pubname = 'supabase_realtime' and tablename like 'match%'),
  'match_live,match_reaction_counts', 'tables publiées pour Realtime');

-- ============ Droits d'écriture ============
select tests.login(:'joueur');
select tests.expect_error(format($$select public.live_push(%L, 'appareil-joueur', '[]')$$, tests.m('tests.d', 1)), 'joueur : pas de LIVE', 'saisir le score');
select tests.login(null);
set role anon;
select tests.expect_error(format($$select public.live_push(%L, 'appareil-anonyme', '[]')$$, tests.m('tests.d', 1)), 'visiteur : pas de LIVE');
set role authenticated;
-- Écriture directe refusée (aucune règle d'écriture).
select tests.login(:'orga');
select tests.expect_error(format($$insert into public.match_live (match_id, tournament_id, draw_id) values (%L, %L, %L)$$,
  tests.m('tests.d', 1), current_setting('tests.t'), current_setting('tests.d')), 'insertion directe refusée');

-- ============ Ouverture du LIVE : le match « à venir » passe « en cours » ============
select tests.login(:'arbitre');
select tests.expect_equal((select status::text from public.matches where id = tests.m('tests.d', 1)), 'scheduled', 'match à venir');
select tests.expect_error(format($$select public.live_push(%L, 'x', '[]')$$, tests.m('tests.d', 1)), 'appareil invalide', 'Appareil invalide');
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-arbitre', '[]')::text, false);
select tests.expect_equal((select status::text || '/' || (started_at is not null)::text from public.matches where id = tests.m('tests.d', 1)),
  'in_progress/true', 'LIVE ouvert : match en cours');
select tests.expect_equal(current_setting('tests.r')::jsonb ->> 'revision', '0', 'journal vide, révision 0');

-- ============ Opérations idempotentes, annulation ============
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-arbitre',
  jsonb_build_array(tests.pt('p1', 'a'), tests.pt('p2', 'b'), tests.pt('p3', 'a')))::text, false);
select tests.expect_equal(tests.ids(current_setting('tests.r')::jsonb), 'p1,p2,p3', '3 points');
select tests.expect_equal(current_setting('tests.r')::jsonb ->> 'revision', '1', 'révision 1');
-- Renvoi du même lot (réponse perdue) : aucun doublon, révision inchangée.
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-arbitre',
  jsonb_build_array(tests.pt('p1', 'a'), tests.pt('p2', 'b'), tests.pt('p3', 'a')))::text, false);
select tests.expect_equal(tests.ids(current_setting('tests.r')::jsonb) || '/' || (current_setting('tests.r')::jsonb ->> 'revision'), 'p1,p2,p3/1', 'renvoi idempotent');
-- Annulation du dernier point, puis rejeu de son ajout : il reste annulé.
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-arbitre', jsonb_build_array(tests.rm('p3')))::text, false);
select tests.expect_equal(tests.ids(current_setting('tests.r')::jsonb), 'p1,p2', 'point annulé');
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-arbitre', jsonb_build_array(tests.pt('p3', 'a'), tests.rm('inconnu')))::text, false);
select tests.expect_equal(tests.ids(current_setting('tests.r')::jsonb) || '/' || (current_setting('tests.r')::jsonb ->> 'revision'), 'p1,p2/2', 'ajout annulé non rejoué');
-- Événement mal formé : tout le lot est refusé.
select tests.expect_error(format($$select public.live_push(%L, 'appareil-arbitre', %L)$$, tests.m('tests.d', 1),
  jsonb_build_array(tests.pt('p4', 'a'), '{"op":"add","event":{"id":"p5","at":1,"type":"point","side":"c"}}'::jsonb)), 'événement invalide', 'invalides');
select tests.expect_equal((select tests.ids(jsonb_build_object('events', events)) from public.match_live where match_id = tests.m('tests.d', 1)), 'p1,p2', 'lot refusé en entier');
select tests.expect_error(format($$select public.live_push(%L, 'appareil-arbitre', %L)$$, tests.m('tests.d', 1),
  '[{"op":"add","event":{"id":"c1","at":1,"type":"clock"}}]'), 'chrono sans run', 'invalides');
select tests.expect_error(format($$select public.live_push(%L, 'appareil-arbitre', %L)$$, tests.m('tests.d', 1), '{"op":"add"}'), 'opérations pas en tableau', 'invalides');
-- Autre appareil (co-organisateur) : ses opérations s'ajoutent, il devient la dernière source.
select tests.login(:'coorga');
select set_config('tests.r', public.live_push(tests.m('tests.d', 1), 'appareil-coorga', jsonb_build_array(tests.pt('q1', 'b')))::text, false);
select tests.expect_equal(tests.ids(current_setting('tests.r')::jsonb) || '/' || (current_setting('tests.r')::jsonb ->> 'device'), 'p1,p2,q1/appareil-coorga', 'deux appareils');
-- Tous les types d'événements valides.
select public.live_push(tests.m('tests.d', 1), 'appareil-coorga', '[
  {"op":"add","event":{"id":"s1","at":5,"type":"serve","side":"a"}},
  {"op":"add","event":{"id":"g1","at":5,"type":"goal","side":"b"}},
  {"op":"add","event":{"id":"c1","at":5,"type":"clock","run":true}},
  {"op":"add","event":{"id":"e1","at":5,"type":"period","end":0}},
  {"op":"add","event":{"id":"k1","at":5,"type":"kick","side":"a","scored":false}}]');
select public.live_push(tests.m('tests.d', 1), 'appareil-coorga', jsonb_build_array(tests.rm('s1'), tests.rm('g1'), tests.rm('c1'), tests.rm('e1'), tests.rm('k1')));

-- ============ Match terminé : plus d'événement ; équipes inconnues ============
select tests.login(:'arbitre');
select public.save_match_result(tests.m('tests.d', 1), '{"kind":"sets","sets":[[7,6],[6,4]],"tiebreaks":[[7,4],null]}', 'played', null);
select tests.expect_equal((select score ->> 'tiebreaks' from public.matches where id = tests.m('tests.d', 1)), '[[7, 4], null]', 'points du tie-break gardés dans le score');
select tests.expect_equal((select status::text from public.matches where id = tests.m('tests.d', 1)), 'finished', 'résultat validé');
select tests.expect_error(format($$select public.live_push(%L, 'appareil-arbitre', %L)$$, tests.m('tests.d', 1), jsonb_build_array(tests.pt('p9', 'a'))),
  'match terminé', 'terminé');
-- Relire le journal d'un match terminé reste possible (sans opération).
select tests.expect_equal(public.live_push(tests.m('tests.d', 1), 'appareil-arbitre', '[]') ->> 'status', 'finished', 'relecture d''un match terminé');
-- Match en cours du tableau caché (pour la lecture).
select public.live_push(tests.m('tests.h', 1), 'appareil-arbitre', jsonb_build_array(tests.pt('h1', 'a')));
select public.live_push(tests.m('tests.d', 2), 'appareil-arbitre', jsonb_build_array(tests.pt('m2', 'b')));

-- ============ Lecture : brouillon, publié, tableaux aux équipes publiques ============
select tests.login(null);
set role anon;
select tests.expect_equal(public.get_live_scores(current_setting('tests.t')::uuid)::text, null, 'brouillon : rien pour les visiteurs');
select tests.expect_equal(tests.visible_live()::text, '0', 'brouillon : RLS');
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
set role anon;
select set_config('tests.live', public.get_live_scores(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select string_agg(x ->> 'match_id', ',') from jsonb_array_elements(current_setting('tests.live')::jsonb -> 'live') x),
  tests.m('tests.d', 2)::text, 'visiteur : seulement les matchs en cours des tableaux publics');
select tests.expect_equal((select string_agg((x ->> 'golden_point'), ',') from jsonb_array_elements(current_setting('tests.live')::jsonb -> 'draws') x),
  'true', 'point en or du tableau public');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.get_live_scores(current_setting('tests.t')::uuid, tests.m('tests.d', 1)) -> 'live')),
  '2', 'match terminé demandé : son journal (historique)');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.get_live_scores(current_setting('tests.t')::uuid, tests.m('tests.h', 1)) -> 'live')),
  '1', 'match d''un tableau caché : pas de journal');
select tests.expect_equal(tests.visible_live()::text, '3', 'RLS : lecture comme les matchs (tournoi public)');
reset role;
update public.tournaments set visibility = 'private' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.expect_equal(tests.visible_live()::text, '0', 'privé : pas de lecture directe');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.get_live_scores(current_setting('tests.t')::uuid) -> 'live')), '1', 'privé : lu par son lien (fonction)');
reset role;
update public.tournaments set visibility = 'public' where id = current_setting('tests.t')::uuid;
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.get_live_scores(current_setting('tests.t')::uuid) -> 'live')), '2', 'arbitre : tous les tableaux');

-- ============ Réactions ============
select tests.login(null);
set role anon;
select tests.expect_error(format($$select public.react_to_match(%L, 'X', 'appareil-visiteur')$$, tests.m('tests.d', 2)), 'émoji inconnu', 'Réaction invalide');
select tests.expect_error(format($$select public.react_to_match(%L, '👏', 'x')$$, tests.m('tests.d', 2)), 'sans appareil', 'Appareil invalide');
select tests.expect_error(format($$select public.react_to_match(%L, '👏', 'appareil-visiteur')$$, tests.m('tests.d', 3)), 'match à venir', 'pas en cours');
select tests.expect_error(format($$select public.react_to_match(%L, '👏', 'appareil-visiteur')$$, tests.m('tests.h', 1)), 'tableau caché', 'introuvable');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '👏', 'appareil-visiteur') ->> 'ok', 'true', 'réaction sans compte');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '👏', 'appareil-visiteur') ->> 'reason', 'cooldown', 'même émoji dans les 10 s : refusé');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '🔥', 'appareil-visiteur') ->> 'ok', 'true', 'autre émoji : permis');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '👏', 'autre-appareil') -> 'counts' ->> '👏', '2', 'autre appareil : compté');
select tests.expect_error($$insert into public.match_reaction_counts (match_id, tournament_id, draw_id, emoji, count) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '👏', 99)$$, 'écriture directe refusée');
select tests.expect_error($$select * from public.match_reaction_marks$$, 'marques illisibles');
select tests.expect_equal((select sum(count)::text from public.match_reaction_counts), '3', 'compteurs lisibles par tous');
select tests.expect_equal((select string_agg((x ->> 'emoji') || (x ->> 'count'), ',' order by x ->> 'count' desc) from jsonb_array_elements(public.get_live_scores(current_setting('tests.t')::uuid) -> 'reactions') x),
  '👏2,🔥1', 'compteurs dans le direct');
-- Délai écoulé : la même réaction repasse.
reset role;
update public.match_reaction_marks set last_at = now() - interval '11 seconds';
set role anon;
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '👏', 'appareil-visiteur') ->> 'ok', 'true', 'après 10 s : permis');
-- Avec compte : même limite par utilisateur, quel que soit l'appareil.
set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '❤️', 'appareil-1') ->> 'ok', 'true', 'réaction avec compte');
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '❤️', 'appareil-2') ->> 'reason', 'cooldown', 'avec compte : limite par utilisateur');
-- Plafond par appareil et par match.
reset role;
update public.match_reaction_marks set total = 500 where emoji = '❤️';
set role authenticated;
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '😮', 'appareil-1') ->> 'reason', 'limit', 'plafond par compte et par match');
-- Plafond par match.
reset role;
update public.match_reaction_counts set count = 20000 where emoji = '🔥';
set role anon;
select tests.login(null);
select tests.expect_equal(public.react_to_match(tests.m('tests.d', 2), '😂', 'nouvel-appareil') ->> 'reason', 'limit', 'plafond par match');
reset role;

-- Suppression des matchs (nouvelle génération) : journal et réactions supprimés avec eux.
delete from public.matches where id = tests.m('tests.d', 2);
select tests.expect_equal((select count(*)::text from public.match_live where match_id not in (select id from public.matches)), '0', 'journal supprimé avec le match');
select tests.expect_equal((select count(*)::text from public.match_reaction_counts where match_id not in (select id from public.matches)), '0', 'réactions supprimées avec le match');

select 'LIVE : tous les tests passent' as resultat;
