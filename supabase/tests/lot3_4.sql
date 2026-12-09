-- Tests des lots 3 et 4 (planning, scores, phase finale, consolante, scores saisis par les joueurs) :
-- droits, saisie, remplissage automatique, blocage des corrections.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot3_4.sql
-- Chaque échec lève une erreur ; « LOTS 3-4 : tous les tests passent » à la fin.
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

create function tests.expect_count(sql text, expected bigint, label text) returns void
language plpgsql as $$
declare
  n bigint;
begin
  execute 'select count(*) from (' || sql || ') x' into n;
  if n <> expected then
    raise exception 'ÉCHEC % : % ligne(s) au lieu de %', label, n, expected;
  end if;
end;
$$;

create function tests.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
end;
$$;

-- Match n° `n` du tableau courant.
create function tests.m(n integer) returns uuid
language sql security definer as $$
  select id from public.matches where draw_id = current_setting('tests.d')::uuid and number = n;
$$;

-- Score en buts.
create function tests.goals(a integer, b integer) returns jsonb
language sql as $$ select jsonb_build_object('kind', 'goals', 'a', a, 'b', b) $$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000b', 'joueur1@test.fr', '{"display_name":"Joueur 1"}'),
  ('00000000-0000-4000-8000-00000000000c', 'autre@test.fr', '{"display_name":"Autre"}'),
  ('00000000-0000-4000-8000-00000000000d', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000e', 'joueur2@test.fr', '{"display_name":"Joueur 2"}'),
  ('00000000-0000-4000-8000-00000000000f', 'coorga@test.fr', '{"display_name":"Co-orga"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set joueur1 '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000d'
\set joueur2 '00000000-0000-4000-8000-00000000000e'
\set coorga '00000000-0000-4000-8000-00000000000f'

-- ============ Tournoi de football, U11 : 6 équipes, 2 poules, 4 qualifiés, consolante des non-qualifiés ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Tournoi Test', 'football', null, '2027-05-08', '2027-05-09', 'Stade', 'Annecy',
  'public', array['Terrain A', 'Terrain B'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'arbitre', 'referee'),
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":6,"pool_count":2,"qualified_count":4,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false,
    "consolation":"non_qualified","consolation_formats":{"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r4":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select tests.expect_equal((select consolation from public.draws where id = current_setting('tests.d')::uuid), 'non_qualified', 'consolante enregistrée');
select tests.expect_count(format($$select * from public.draw_phase_formats where draw_id = %L and bracket = 'consolation'$$, current_setting('tests.d')), 1, 'formats de la consolante');
select public.save_team(current_setting('tests.d')::uuid, null, 'FC ' || n, n, '[]') from generate_series(1, 6) n;

select set_config('tests.teams', (select jsonb_agg(team_id order by ts)::text from public.draw_teams_ranked(current_setting('tests.d')::uuid)), false);
create temp table g as
select t ->> 0 as t1, t ->> 1 as t2, t ->> 2 as t3, t ->> 3 as t4, t ->> 4 as t5, t ->> 5 as t6
from (select current_setting('tests.teams')::jsonb as t) x;
create temp table payload as
select jsonb_build_array(jsonb_build_array(t1, t4, t5), jsonb_build_array(t2, t3, t6)) as pools,
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', t4, 'team_b', t5),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 1, 'round', 1, 'slot', 1, 'team_a', t3, 'team_b', t6),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 2, 'team_a', t1, 'team_b', t5),
    jsonb_build_object('number', 4, 'phase', 'poules', 'pool', 1, 'round', 2, 'slot', 2, 'team_a', t2, 'team_b', t6),
    jsonb_build_object('number', 5, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 3, 'team_a', t1, 'team_b', t4),
    jsonb_build_object('number', 6, 'phase', 'poules', 'pool', 1, 'round', 3, 'slot', 3, 'team_a', t2, 'team_b', t3),
    jsonb_build_object('number', 7, 'phase', 'r4', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":2,"rank":2}'::jsonb),
    jsonb_build_object('number', 8, 'phase', 'r4', 'bracket', 'main', 'slot', 2, 'source_a', '{"type":"pool_rank","pool":2,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb),
    jsonb_build_object('number', 9, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"winner","phase":"r4","slot":1}'::jsonb, 'source_b', '{"type":"winner","phase":"r4","slot":2}'::jsonb),
    jsonb_build_object('number', 10, 'phase', 'r2', 'bracket', 'consolation', 'slot', 1, 'source_a', '{"type":"rest","index":1}'::jsonb, 'source_b', '{"type":"rest","index":2}'::jsonb)
  ) as matches
from g;
grant select on g, payload to authenticated, anon;

select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'), (select pools from payload), (select matches - 9 from payload)),
  'consolante manquante', 'consolante incomplète');
select public.save_draw_generation(current_setting('tests.d')::uuid, (select pools from payload), (select matches from payload));
select tests.expect_count(format($$select * from public.matches where draw_id = %L$$, current_setting('tests.d')), 10, '10 matchs générés');
select tests.expect_error(format($$update public.draws set consolation = 'none' where id = %L$$, current_setting('tests.d')),
  'consolante figée après génération', 'consolante');

-- ============ Planning ============
select set_config('tests.court', (select id::text from public.courts where tournament_id = current_setting('tests.t')::uuid order by position limit 1), false);
select public.schedule_matches(current_setting('tests.t')::uuid, jsonb_build_array(
  jsonb_build_object('match_id', tests.m(1), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-08T07:00:00Z', 'duration_minutes', 30),
  jsonb_build_object('match_id', tests.m(2), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-08T07:30:00Z')));
select tests.expect_equal((select duration_minutes::text from public.matches where id = tests.m(1)), '30', 'durée personnalisée');
select tests.expect_equal((select duration_minutes::text from public.matches where id = tests.m(2)), null, 'durée standard (null)');
-- Retard : sans la clé duration_minutes, la durée est conservée.
select public.schedule_matches(current_setting('tests.t')::uuid, jsonb_build_array(
  jsonb_build_object('match_id', tests.m(1), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-08T07:15:00Z')));
select tests.expect_equal((select duration_minutes::text || '/' || to_char(starts_at at time zone 'UTC', 'HH24:MI') from public.matches where id = tests.m(1)), '30/07:15', 'retard : durée conservée');
select tests.expect_error(format($$select public.schedule_matches(%L, %L)$$, current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('match_id', tests.m(3), 'court_id', current_setting('tests.court'), 'starts_at', null))),
  'terrain sans heure', 'terrain et une heure');
select tests.expect_error(format($$select public.schedule_matches(%L, %L)$$, current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('match_id', tests.m(3), 'court_id', gen_random_uuid(), 'starts_at', '2027-05-08T08:00:00Z'))),
  'terrain d''un autre tournoi', 'Terrain introuvable');
-- Phase finale placée avant que les équipes soient connues.
select public.schedule_matches(current_setting('tests.t')::uuid, jsonb_build_array(
  jsonb_build_object('match_id', tests.m(9), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-09T14:00:00Z')));
-- Co-organisateur : planning permis.
select tests.login(:'coorga');
select public.schedule_matches(current_setting('tests.t')::uuid, jsonb_build_array(
  jsonb_build_object('match_id', tests.m(3), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-08T08:00:00Z')));
-- Arbitre : pas de planning (fonction refusée, mise à jour directe sans effet).
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.schedule_matches(%L, %L)$$, current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('match_id', tests.m(4), 'court_id', current_setting('tests.court'), 'starts_at', '2027-05-08T09:00:00Z'))),
  'arbitre : pas de planning', 'planning');
update public.matches set starts_at = '2027-05-08T12:00:00Z' where id = tests.m(1);
select tests.expect_equal((select to_char(starts_at at time zone 'UTC', 'HH24:MI') from public.matches where id = tests.m(1)), '07:15', 'arbitre : mise à jour directe sans effet');
select tests.login(:'autre');
select tests.expect_error(format($$select public.schedule_matches(%L, '[]')$$, current_setting('tests.t')), 'inconnu : pas de planning', 'planning');

-- ============ Scores : droits ============
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(1), tests.goals(1, 0)),
  'inconnu : pas de score', 'saisir le score');
select tests.login(:'joueur1');
select tests.expect_error(format($$select public.report_match_score(%L, %L, 'played', null)$$, tests.m(1), tests.goals(1, 0)),
  'option joueurs désactivée', 'pas activée');
select tests.login(:'arbitre');
-- LIVE : en cours.
select public.set_match_live(tests.m(1), true);
select tests.expect_equal((select status::text || '/' || (started_at is not null)::text from public.matches where id = tests.m(1)), 'in_progress/true', 'match en cours');
select tests.expect_error(format($$select public.set_match_live(%L, true)$$, tests.m(7)), 'LIVE sans équipes', 'pas encore connues');
-- Pool A (poule 1) : t4-t5 2-1, t1-t5 3-0, t1-t4 1-1 → t1 7 pts... t1 : 4 pts, t4 : 4 pts, t5 : 0.
select public.save_match_result(tests.m(1), tests.goals(2, 1), 'played', null);
select tests.expect_equal((select status::text || '/' || finish || '/' || (winner = (select t4 from g)::uuid)::text from public.matches where id = tests.m(1)),
  'finished/played/true', 'score de l''arbitre enregistré');
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(3), '{"kind":"sets","sets":[[6,4]]}'),
  'score dans le mauvais format', 'Score invalide');
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', %L)$$, tests.m(3), tests.goals(3, 0), (select t5 from g)),
  'vainqueur incohérent', 'ne correspond pas');
select public.save_match_result(tests.m(3), tests.goals(3, 0), 'played', null);
select tests.expect_equal((select team_a::text from public.matches where id = tests.m(7)), null, 'poule A pas terminée : place vide');
-- Match nul permis en poule de football.
select public.save_match_result(tests.m(5), tests.goals(1, 1), 'played', null);
select tests.expect_equal((select winner::text from public.matches where id = tests.m(5)), null, 'nul en poule');
-- Poule A terminée : 1er (t1 : 4 pts, +3) en demie 1, 2e (t4 : 4 pts, +1) en demie 2.
select tests.expect_equal((select (team_a = (select t1 from g)::uuid)::text from public.matches where id = tests.m(7)), 'true', '1er poule A placé');
select tests.expect_equal((select (team_b = (select t4 from g)::uuid)::text from public.matches where id = tests.m(8)), 'true', '2e poule A placé');
select tests.expect_equal((select team_b::text from public.matches where id = tests.m(7)), null, 'poule B pas terminée');
select tests.expect_equal((select team_a::text from public.matches where id = tests.m(10)), null, 'consolante : attend toutes les poules');

-- Poule B : t3-t6 forfait de t6, t2-t6 4-0, t2-t3 0-2 → t3 6 pts (1er), t2 3 pts (2e), t6 0.
select tests.login(:'orga');
select tests.expect_error(format($$select public.save_match_result(%L, null, 'walkover', null)$$, tests.m(2)), 'forfait sans équipe', 'vainqueur');
select public.save_match_result(tests.m(2), null, 'walkover', (select t3 from g)::uuid);
select tests.expect_equal((select coalesce(score::text, 'null') || '/' || finish from public.matches where id = tests.m(2)), 'null/walkover', 'forfait sans score');
select public.save_match_result(tests.m(4), tests.goals(4, 0), 'played', null);
select public.save_match_result(tests.m(6), tests.goals(0, 2), 'played', null);
select tests.expect_equal((select (team_a = (select t3 from g)::uuid)::text from public.matches where id = tests.m(8)), 'true', '1er poule B placé');
select tests.expect_equal((select (team_b = (select t2 from g)::uuid)::text from public.matches where id = tests.m(7)), 'true', '2e poule B placé');
-- Consolante : les 3es (t5 : 0 pt -4 ; t6 : 0 pt, forfait -4) → t5 devant t6 (mêmes points, même différence, t5 TS5 < TS6).
select tests.expect_equal((select (team_a = (select t5 from g)::uuid)::text || '/' || (team_b = (select t6 from g)::uuid)::text from public.matches where id = tests.m(10)),
  'true/true', 'consolante remplie');

-- ============ Phase finale ============
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(7), tests.goals(1, 1)),
  'égalité sans tirs au but', 'vainqueur');
select public.save_match_result(tests.m(7), '{"kind":"goals","a":1,"b":1,"shootout":[3,4]}', 'played', null);
select tests.expect_equal((select (winner = (select t2 from g)::uuid)::text from public.matches where id = tests.m(7)), 'true', 'tirs au but');
select tests.expect_equal((select (team_a = (select t2 from g)::uuid)::text from public.matches where id = tests.m(9)), 'true', 'vainqueur en finale');
-- Correction d'un score de poule : la demie 1 a commencé → blocage.
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(6), tests.goals(5, 0)),
  'correction bloquée', 'Correction impossible');
select tests.expect_equal((select score::text from public.matches where id = tests.m(6)), '{"a": 0, "b": 2, "kind": "goals"}', 'score inchangé');
-- Correction sans effet sur les places : permise.
select public.save_match_result(tests.m(6), tests.goals(0, 3), 'played', null);
-- Effacer le score de la demie : la finale se vide, puis la correction de poule passe.
select public.clear_match_result(tests.m(7));
select tests.expect_equal((select team_a::text from public.matches where id = tests.m(9)), null, 'finale vidée');
select public.save_match_result(tests.m(6), tests.goals(5, 0), 'played', null);
select tests.expect_equal((select (team_a = (select t2 from g)::uuid)::text from public.matches where id = tests.m(8)), 'true', 'poule B recalculée : t2 1er');
select public.save_match_result(tests.m(7), tests.goals(2, 0), 'played', null);
select public.save_match_result(tests.m(8), tests.goals(0, 1), 'played', null);
select public.save_match_result(tests.m(9), tests.goals(3, 2), 'played', null);
select tests.expect_equal((select (winner = (select t1 from g)::uuid)::text from public.matches where id = tests.m(9)), 'true', 'vainqueur du tableau');

-- ============ Scores saisis par les joueurs (option) ============
reset role;
update public.teams set registered_by = :'joueur1' where id = (select t5 from g)::uuid;
update public.teams set registered_by = :'joueur2' where id = (select t6 from g)::uuid;
set role authenticated;
select tests.login(:'orga');
update public.tournaments set player_score_entry = true, status = 'published' where id = current_setting('tests.t')::uuid;

select tests.login(:'autre');
select tests.expect_error(format($$select public.report_match_score(%L, %L, 'played', null)$$, tests.m(10), tests.goals(1, 0)),
  'joueur d''un autre match', 'ne jouez pas');
select tests.login(:'joueur1');
select tests.expect_error(format($$select public.report_match_score(%L, %L, 'played', null)$$, tests.m(1), tests.goals(1, 0)),
  'match déjà joué', 'déjà un score');
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(10), tests.goals(1, 0)),
  'joueur : pas de saisie directe', 'saisir le score');
select tests.expect_count('select * from public.my_player_matches() x, jsonb_array_elements(x) e', 3, 'mes matchs : 2 de poule + consolante');
select public.report_match_score(tests.m(10), tests.goals(2, 1), 'played', null);
select tests.expect_equal((select status from public.match_score_reports where match_id = tests.m(10)), 'pending', 'score proposé');
select tests.expect_equal((select status::text from public.matches where id = tests.m(10)), 'scheduled', 'pas encore officiel');
select tests.expect_error(format($$select public.respond_match_score(%L, true)$$, tests.m(10)), 'pas d''auto-confirmation', 'équipe adverse');
select tests.login(:'joueur2');
select tests.expect_count(format($$select * from public.match_score_reports where match_id = %L$$, tests.m(10)), 1, 'adversaire voit le score proposé');
select tests.expect_error(format($$select public.report_match_score(%L, %L, 'played', null)$$, tests.m(10), tests.goals(0, 3)),
  'adversaire : confirmer ou contester', 'confirmez-le');
select public.respond_match_score(tests.m(10), false);
select tests.expect_equal((select status from public.match_score_reports where match_id = tests.m(10)), 'disputed', 'score contesté');
select tests.login(:'autre');
select tests.expect_count(format($$select * from public.match_score_reports where match_id = %L$$, tests.m(10)), 0, 'autres : scores proposés invisibles');
select tests.login(:'joueur1');
select tests.expect_error(format($$select public.report_match_score(%L, %L, 'played', null)$$, tests.m(10), tests.goals(2, 2)),
  'nul refusé en phase finale', 'vainqueur');
select public.report_match_score(tests.m(10), '{"kind":"goals","a":2,"b":2,"shootout":[5,4]}', 'played', null);
select tests.login(:'joueur2');
select public.respond_match_score(tests.m(10), true);
select tests.expect_equal((select status::text || '/' || (winner = (select t5 from g)::uuid)::text from public.matches where id = tests.m(10)),
  'finished/true', 'score confirmé : officiel');
select tests.expect_count(format($$select * from public.match_score_reports where match_id = %L$$, tests.m(10)), 0, 'proposition supprimée');

-- Désactivée : plus de saisie par les joueurs ; l'organisateur peut toujours corriger.
select tests.login(:'orga');
update public.tournaments set player_score_entry = false where id = current_setting('tests.t')::uuid;
select public.save_match_result(tests.m(10), tests.goals(0, 1), 'played', null);
select tests.expect_equal((select (winner = (select t6 from g)::uuid)::text from public.matches where id = tests.m(10)), 'true', 'organisateur corrige');

-- ============ Public ============
set role anon;
select tests.login(null);
select tests.expect_count(format($$select * from public.matches where draw_id = %L and status = 'finished'$$, current_setting('tests.d')), 10, 'public : résultats visibles');
select tests.expect_error('select * from public.match_score_reports', 'anonyme : propositions interdites', 'permission denied');
select tests.expect_error(format($$select public.save_match_result(%L, %L, 'played', null)$$, tests.m(1), tests.goals(1, 0)), 'anonyme : pas de score', 'permission denied');
reset role;

-- Suppression du tableau : cascade sur les propositions.
delete from public.draws where id = current_setting('tests.d')::uuid;
select tests.expect_count('select * from public.match_score_reports', 0, 'cascade : propositions supprimées');

select 'LOTS 3-4 : tous les tests passent' as resultat;
