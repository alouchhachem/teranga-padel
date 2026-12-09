-- Tests des pronostics : réglages, ouverture et clôture vérifiées en base, cohérence des choix (barrages
-- compris), points et classement, confidentialité des choix avant la clôture, aucune écriture directe.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/pronostics.sql
-- Chaque échec lève une erreur ; « PRONOSTICS : tous les tests passent » à la fin.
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

-- Match du tableau `d` : phase et numéro dans la phase.
create function tests.ko(d text, p text, s integer) returns uuid
language sql security definer as $$
  select id from public.matches where draw_id = current_setting(d)::uuid and phase::text = p and slot = s and pool_id is null and bracket = 'main';
$$;
create function tests.pool_match(d text, n integer) returns uuid
language sql security definer as $$
  select id from public.matches where draw_id = current_setting(d)::uuid and number = n;
$$;
create function tests.team(d text, n integer) returns text
language sql security definer as $$
  select id::text from public.teams where draw_id = current_setting(d)::uuid and name = 'FC ' || n;
$$;
-- Tableau `d` dans la lecture de l'onglet Pronostics (visiteur courant).
create function tests.pd(d text) returns jsonb
language sql as $$
  select x from jsonb_array_elements(public.get_predictions(current_setting('tests.slug')) -> 'draws') x where x ->> 'draw_id' = current_setting(d);
$$;
create function tests.goals(a integer, b integer) returns jsonb
language sql as $$ select jsonb_build_object('kind', 'goals', 'a', a, 'b', b) $$;

-- Choix complets du tableau A (d'après les équipes connues plus tard) : FC 1, FC 2, finale FC 1.
create function tests.picks_a(q1 text, q2 text, f text) returns jsonb
language sql security definer as $$
  select jsonb_build_object(tests.ko('tests.a', 'r4', 1)::text, q1, tests.ko('tests.a', 'r4', 2)::text, q2, tests.ko('tests.a', 'r2', 1)::text, f);
$$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga Nisateur"}'),
  ('00000000-0000-4000-8000-00000000000b', 'joueur@test.fr', '{"display_name":"Léa Martin"}'),
  ('00000000-0000-4000-8000-00000000000c', 'autre@test.fr', '{"display_name":"Karim Benali"}'),
  ('00000000-0000-4000-8000-00000000000d', 'tom@test.fr', '{"display_name":"Tom"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set joueur '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'
\set tom '00000000-0000-4000-8000-00000000000d'

-- ============ Tournoi : tableau A (2 poules, demis + finale), tableau B (barrage + finale) ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Coupe des Pronos', 'football', null, '2027-05-08', '2027-05-09', 'Stade', 'Annecy',
  'public', array['Terrain A', 'Terrain B'], '09:00', '18:00')::text, false);
select set_config('tests.a', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U13","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":4,"pool_count":2,"qualified_count":4,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r4":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select set_config('tests.b', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":3,"pool_count":1,"qualified_count":3,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "barrages":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select public.save_team(current_setting('tests.a')::uuid, null, 'FC ' || n, n, '[]') from generate_series(1, 4) n;
select public.save_team(current_setting('tests.b')::uuid, null, 'FC ' || n, n, '[]') from generate_series(1, 3) n;

select public.save_draw_generation(current_setting('tests.a')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.a', 1), tests.team('tests.a', 4)), jsonb_build_array(tests.team('tests.a', 2), tests.team('tests.a', 3))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.a', 1), 'team_b', tests.team('tests.a', 4)),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 1, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.a', 2), 'team_b', tests.team('tests.a', 3)),
    jsonb_build_object('number', 3, 'phase', 'r4', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":2,"rank":2}'::jsonb),
    jsonb_build_object('number', 4, 'phase', 'r4', 'bracket', 'main', 'slot', 2, 'source_a', '{"type":"pool_rank","pool":2,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb),
    jsonb_build_object('number', 5, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"winner","phase":"r4","slot":1}'::jsonb, 'source_b', '{"type":"winner","phase":"r4","slot":2}'::jsonb)));
select public.save_draw_generation(current_setting('tests.b')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.b', 1), tests.team('tests.b', 2), tests.team('tests.b', 3))),
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.b', 2), 'team_b', tests.team('tests.b', 3)),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 2, 'team_a', tests.team('tests.b', 1), 'team_b', tests.team('tests.b', 3)),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 3, 'team_a', tests.team('tests.b', 1), 'team_b', tests.team('tests.b', 2)),
    jsonb_build_object('number', 4, 'phase', 'barrages', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":3}'::jsonb),
    jsonb_build_object('number', 5, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"winner","phase":"barrages","slot":1}'::jsonb)));
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;


-- ============ Option désactivée par défaut ============
select tests.login(:'joueur');
select tests.expect_equal((public.get_predictions('placeholder') is null)::text, 'true', 'lien inconnu : null');
select tests.expect_equal((select public.get_predictions(public_slug) ->> 'enabled' from public.tournaments where id = current_setting('tests.t')::uuid), 'false', 'désactivé par défaut');
select tests.expect_error(format($$select public.save_prediction(%L, '{}')$$, current_setting('tests.a')), 'désactivé : refusé', 'ne sont pas ouverts');

-- ============ Réglages (organisateur ; forme vérifiée) ============
select tests.login(:'orga');
select tests.expect_error(format($$update public.tournaments set predictions = '{"enabled":"oui"}' where id = %L$$, current_setting('tests.t')), 'réglages invalides', 'tournaments_predictions_check');
select tests.expect_error(format($$update public.tournaments set predictions = jsonb_build_object('prize', repeat('x', 161)) where id = %L$$, current_setting('tests.t')), 'lot trop long', 'tournaments_predictions_check');
update public.tournaments set predictions = jsonb_build_object('enabled', true, 'drawIds', jsonb_build_array(current_setting('tests.a'), current_setting('tests.b')), 'prize', 'Un ballon')
  where id = current_setting('tests.t')::uuid;
select tests.login(:'joueur');
update public.tournaments set predictions = '{}' where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select predictions ->> 'prize' from public.tournaments where id = current_setting('tests.t')::uuid), 'Un ballon', 'un joueur ne change pas les réglages');
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);

-- ============ En attente : places de la phase finale inconnues ============
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'waiting', 'en attente des poules');
select tests.expect_error(format($$select public.save_prediction(%L, '{}')$$, current_setting('tests.a')), 'en attente : refusé', 'ouvriront');
select tests.expect_equal(jsonb_array_length(public.get_predictions(current_setting('tests.slug')) -> 'draws')::text, '2', 'deux tableaux ouverts aux pronostics');
select tests.expect_equal(public.get_predictions(current_setting('tests.slug')) ->> 'prize', 'Un ballon', 'lot lu');

-- Une poule terminée sur deux : toujours en attente.
select tests.login(:'orga');
select public.save_match_result(tests.pool_match('tests.a', 1), tests.goals(2, 0), 'played', null);
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'waiting', 'une place encore inconnue');
select public.save_match_result(tests.pool_match('tests.a', 2), tests.goals(3, 1), 'played', null);
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'open', 'ouvert : toutes les places connues');

-- ============ Choix : compte requis, complets, cohérents ============
set role anon;
select tests.login(null);
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'), tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 2), tests.team('tests.a', 1))), 'sans compte : refusé');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'),
  jsonb_build_object(tests.ko('tests.a', 'r4', 1)::text, tests.team('tests.a', 1))), 'incomplet', 'Pronostic incomplet');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'),
  tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 2), tests.team('tests.a', 3))), 'finale incohérente', 'Pronostic incomplet');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'),
  tests.picks_a(tests.team('tests.a', 2), tests.team('tests.a', 2), tests.team('tests.a', 2))), 'équipe absente du match', 'Pronostic incomplet');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'),
  tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 2), tests.team('tests.a', 1)) || '{"x":"y"}'), 'choix en trop', 'Pronostic incomplet');
-- Le joueur choisit FC 1, FC 2 puis FC 1 ; il modifie ensuite sa finale (modifiable jusqu'à la clôture).
select public.save_prediction(current_setting('tests.a')::uuid, tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 2), tests.team('tests.a', 2)));
select public.save_prediction(current_setting('tests.a')::uuid, tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 2), tests.team('tests.a', 1)));
select tests.expect_equal((select count(*)::text from public.predictions), '1', 'une seule ligne par compte et par tableau');
select tests.expect_equal((select picks ->> tests.ko('tests.a', 'r2', 1)::text from public.predictions), tests.team('tests.a', 1), 'modification enregistrée');

-- Aucune écriture directe.
select tests.expect_error(format($$insert into public.predictions (draw_id, user_id, picks) values (%L, %L, '{}')$$, current_setting('tests.a'), :'joueur'), 'insertion directe refusée');
select tests.expect_error($$update public.predictions set submitted_at = '2000-01-01'$$, 'modification directe refusée');
select tests.expect_error($$delete from public.predictions$$, 'suppression directe refusée');

-- Autre compte (choisit FC 3 et FC 4, finale FC 3), puis Tom (FC 1, FC 4, finale FC 4).
select tests.login(:'autre');
select tests.expect_equal((select count(*)::text from public.predictions), '0', 'choix des autres invisibles avant la clôture');
select tests.expect_equal((tests.pd('tests.a') -> 'mine')::text, 'null', 'pas encore de pronostic');
select public.save_prediction(current_setting('tests.a')::uuid, tests.picks_a(tests.team('tests.a', 3), tests.team('tests.a', 4), tests.team('tests.a', 3)));
select tests.login(:'tom');
select public.save_prediction(current_setting('tests.a')::uuid, tests.picks_a(tests.team('tests.a', 1), tests.team('tests.a', 4), tests.team('tests.a', 4)));

-- Classement lisible par tous (même sans compte) : prénom + initiale, jamais d'e-mail ; égalité → validé le plus tôt.
set role anon;
select tests.login(null);
select tests.expect_equal((select string_agg(x ->> 'name' || ':' || (x ->> 'points'), ',' order by (x ->> 'rank')::int)
  from jsonb_array_elements(tests.pd('tests.a') -> 'leaderboard') x), 'Léa M.:0,Karim B.:0,Tom:0', 'classement sans compte');
select tests.expect_equal((public.get_predictions(current_setting('tests.slug'))::text like '%@test.fr%')::text, 'false', 'aucun e-mail');
select tests.expect_equal((tests.pd('tests.a') ->> 'participants'), '3', '3 pronostiqueurs');
select tests.expect_error($$select count(*) from public.predictions$$, 'table illisible sans compte');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal((select x ->> 'me' from jsonb_array_elements(tests.pd('tests.a') -> 'leaderboard') x where x ->> 'rank' = '1'), 'true', 'sa ligne marquée');
select tests.expect_equal((tests.pd('tests.a') -> 'mine' -> 'picks' ->> tests.ko('tests.a', 'r2', 1)::text), tests.team('tests.a', 1), 'ses choix relus');

-- ============ Clôture : démarrage du premier match de la phase finale ============
select tests.login(:'orga');
select public.set_match_live(tests.ko('tests.a', 'r4', 1), true);
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'closed', 'clos au démarrage');
select tests.login(:'joueur');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.a'),
  tests.picks_a(tests.team('tests.a', 3), tests.team('tests.a', 2), tests.team('tests.a', 3))), 'clos : modification refusée', 'clos');
select tests.login(:'autre');
select tests.expect_equal((select count(*)::text from public.predictions), '3', 'choix des autres visibles après la clôture');

-- Annuler le direct ne rouvre pas si l'heure prévue est passée.
select tests.login(:'orga');
select public.set_match_live(tests.ko('tests.a', 'r4', 1), false);
reset role;
update public.matches set starts_at = now() - interval '1 minute' where id = tests.ko('tests.a', 'r4', 2);
set role authenticated;
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'closed', 'clos à l''heure prévue');
reset role;
update public.matches set starts_at = now() + interval '1 day' where id = tests.ko('tests.a', 'r4', 2);
set role authenticated;
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'open', 'heure future : encore ouvert');

-- ============ Points : demis puis finale ============
-- Demi 1 : FC 1 bat FC 3 (Léa +2, Tom +2) ; demi 2 : FC 4 bat FC 2 (Karim +2, Tom +2) ; finale : FC 1 bat FC 4 (Léa +4).
select tests.login(:'orga');
select public.save_match_result(tests.ko('tests.a', 'r4', 1), tests.goals(1, 0), 'played', null);
select tests.expect_equal(public.prediction_state(current_setting('tests.a')::uuid), 'closed', 'clos au score');
select public.save_match_result(tests.ko('tests.a', 'r4', 2), tests.goals(0, 2), 'played', null);
select tests.login(:'joueur');
select tests.expect_equal((select string_agg(x ->> 'name' || ':' || (x ->> 'points'), ',' order by (x ->> 'rank')::int)
  from jsonb_array_elements(tests.pd('tests.a') -> 'leaderboard') x), 'Tom:4,Léa M.:2,Karim B.:2', 'points des demis (2 pts) ; égalité : validé le plus tôt');
-- Karim avait validé avant Léa : il passe devant à égalité de points.
reset role;
update public.predictions set submitted_at = submitted_at - interval '1 day' where user_id = :'autre';
set role authenticated;
select tests.expect_equal((select string_agg(x ->> 'name', ',' order by (x ->> 'rank')::int)
  from jsonb_array_elements(tests.pd('tests.a') -> 'leaderboard') x), 'Tom,Karim B.,Léa M.', 'égalité : le plus tôt devant');
select tests.login(:'orga');
select public.save_match_result(tests.ko('tests.a', 'r2', 1), tests.goals(3, 0), 'played', null);
-- Léa : 2 + 4 = 6 ; Tom : 4 (finale FC 4 perdue) ; Karim : 2.
select tests.expect_equal((select string_agg(x ->> 'name' || ':' || (x ->> 'points') || ':' || (x ->> 'champion_ok'), ',' order by (x ->> 'rank')::int)
  from jsonb_array_elements(tests.pd('tests.a') -> 'leaderboard') x),
  'Léa M.:6:true,Tom:4:false,Karim B.:2:false', 'points de la finale (4) et bon vainqueur');

-- (Égalité « bon vainqueur final » : testée dans @tournois/core, impossible à 4 équipes : la finale vaut 4 pts.)

-- ============ Barrages : premier tour ============
select tests.login(:'orga');
select public.save_match_result(tests.pool_match('tests.b', 1), tests.goals(1, 0), 'played', null);
select public.save_match_result(tests.pool_match('tests.b', 2), tests.goals(1, 0), 'played', null);
select tests.expect_equal(public.prediction_state(current_setting('tests.b')::uuid), 'waiting', 'barrages : en attente');
select public.save_match_result(tests.pool_match('tests.b', 3), tests.goals(1, 0), 'played', null);
-- Classement : FC 1, FC 2, FC 3 → barrage FC 2 - FC 3, finale FC 1 - vainqueur du barrage.
select tests.expect_equal(public.prediction_state(current_setting('tests.b')::uuid), 'open', 'barrages : ouvert');
select tests.login(:'joueur');
select tests.expect_error(format($$select public.save_prediction(%L, %L)$$, current_setting('tests.b'),
  jsonb_build_object(tests.ko('tests.b', 'barrages', 1)::text, tests.team('tests.b', 3), tests.ko('tests.b', 'r2', 1)::text, tests.team('tests.b', 2))),
  'finale contre une équipe non choisie au barrage', 'Pronostic incomplet');
select public.save_prediction(current_setting('tests.b')::uuid,
  jsonb_build_object(tests.ko('tests.b', 'barrages', 1)::text, tests.team('tests.b', 3), tests.ko('tests.b', 'r2', 1)::text, tests.team('tests.b', 3)));
select tests.login(:'orga');
select public.save_match_result(tests.ko('tests.b', 'barrages', 1), tests.goals(0, 1), 'played', null);
select tests.expect_equal((select x ->> 'points' from jsonb_array_elements(tests.pd('tests.b') -> 'leaderboard') x), '1', 'barrage gagné : 1 point');

-- ============ Option retirée : plus rien à lire ni à écrire ============
update public.tournaments set predictions = jsonb_build_object('enabled', true, 'drawIds', jsonb_build_array(current_setting('tests.b'))) where id = current_setting('tests.t')::uuid;
select tests.expect_equal(jsonb_array_length(public.get_predictions(current_setting('tests.slug')) -> 'draws')::text, '1', 'un seul tableau choisi');
update public.tournaments set predictions = '{}' where id = current_setting('tests.t')::uuid;
select tests.expect_equal(public.get_predictions(current_setting('tests.slug')) ->> 'enabled', 'false', 'option désactivée');

-- Tournoi dépublié : désactivé pour les visiteurs.
update public.tournaments set predictions = jsonb_build_object('enabled', true, 'drawIds', jsonb_build_array(current_setting('tests.a'))), status = 'draft' where id = current_setting('tests.t')::uuid;
select tests.login(:'joueur');
select tests.expect_equal(public.get_predictions(current_setting('tests.slug')) ->> 'enabled', 'false', 'brouillon : rien pour les visiteurs');
select tests.login(:'orga');
select tests.expect_equal(public.get_predictions(current_setting('tests.slug')) ->> 'enabled', 'true', 'brouillon : aperçu des membres');

reset role;
select 'PRONOSTICS : tous les tests passent' as resultat;
