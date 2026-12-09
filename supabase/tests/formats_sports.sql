-- Tests des formats et barèmes par sport : barème FIVB, bonus du rugby, forfait, départage personnalisé,
-- remplissage de la phase finale selon le barème, rétrocompatibilité des tableaux sans `standing_rules`.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/formats_sports.sql
-- Chaque échec lève une erreur ; « FORMATS : tous les tests passent » à la fin.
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

-- Tableau d'une poule de `n` équipes (« E1 »… dans l'ordre des TS), toutes les rencontres, finale 1er contre 2e.
-- `p_rules` : standing_rules (null : règles d'origine). Renvoie l'identifiant du tableau.
create function tests.make_draw(p_tournament uuid, p_name text, n integer, p_points jsonb, p_rules jsonb, p_format jsonb) returns uuid
language plpgsql as $$
declare
  v_draw uuid;
  v_teams jsonb;
  v_matches jsonb := '[]'::jsonb;
  v_number integer := 0;
  i integer;
  j integer;
begin
  v_draw := public.save_draw(p_tournament, null,
    jsonb_build_object('name', p_name, 'kind', 'team', 'starts_on', '2027-05-08', 'ends_on', '2027-05-08',
      'team_count', greatest(n, 4), 'pool_count', 1, 'qualified_count', 2, 'match_minutes', 30, 'match_margin_minutes', 5,
      'golden_point', false) || p_points || case when p_rules is null then '{}'::jsonb else jsonb_build_object('standing_rules', p_rules) end,
    jsonb_build_object('poules', p_format, 'r2', p_format));
  if p_points ->> 'kind' = 'double' then
    perform public.save_team(v_draw, null, 'E' || k, null, jsonb_build_array(jsonb_build_object('full_name', 'Joueur ' || k || 'a', 'seed', null),
      jsonb_build_object('full_name', 'Joueur ' || k || 'b', 'seed', null))) from generate_series(1, n) k;
  else
    perform public.save_team(v_draw, null, 'E' || k, k, '[]') from generate_series(1, n) k;
  end if;
  select jsonb_agg(team_id order by ts) into v_teams from public.draw_teams_ranked(v_draw);
  for i in 0 .. n - 2 loop
    for j in i + 1 .. n - 1 loop
      v_number := v_number + 1;
      v_matches := v_matches || jsonb_build_array(jsonb_build_object('number', v_number, 'phase', 'poules', 'pool', 0,
        'round', v_number, 'slot', v_number, 'team_a', v_teams ->> i, 'team_b', v_teams ->> j));
    end loop;
  end loop;
  v_matches := v_matches || jsonb_build_array(jsonb_build_object('number', v_number + 1, 'phase', 'r2', 'bracket', 'main', 'slot', 1,
    'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb));
  perform public.save_draw_generation(v_draw, jsonb_build_array(v_teams), v_matches);
  return v_draw;
end;
$$;

-- Équipe « E<k> » d'un tableau.
create function tests.team(p_draw uuid, k integer) returns uuid
language sql security definer as $$
  select id from public.teams where draw_id = p_draw and name = 'E' || k;
$$;

-- Match de poule entre deux équipes (dans l'ordre du match).
create function tests.match_between(p_draw uuid, x integer, y integer) returns uuid
language sql security definer as $$
  select id from public.matches
  where draw_id = p_draw and pool_id is not null
    and team_a in (tests.team(p_draw, x), tests.team(p_draw, y)) and team_b in (tests.team(p_draw, x), tests.team(p_draw, y));
$$;

-- Enregistre le score d'un match vu du côté de E<x> (le score est retourné si le match est E<y> contre E<x>).
create function tests.play(p_draw uuid, x integer, y integer, p_score jsonb) returns void
language plpgsql as $$
declare
  v_match uuid := tests.match_between(p_draw, x, y);
  v_flip boolean := (select team_a = tests.team(p_draw, y) from public.matches where id = v_match);
  v_score jsonb := p_score;
begin
  if v_flip then
    if p_score ->> 'kind' = 'goals' then
      v_score := jsonb_build_object('kind', 'goals', 'a', p_score -> 'b', 'b', p_score -> 'a');
      if p_score ? 'tries' then
        v_score := v_score || jsonb_build_object('tries', jsonb_build_array(p_score -> 'tries' -> 1, p_score -> 'tries' -> 0));
      end if;
    else
      v_score := jsonb_build_object('kind', 'sets', 'sets', (
        select jsonb_agg(jsonb_build_array(s -> 1, s -> 0) order by o) from jsonb_array_elements(p_score -> 'sets') with ordinality e (s, o)));
    end if;
  end if;
  perform public.save_match_result(v_match, v_score, 'played', null);
end;
$$;

-- Classement : « E2:7,E3:6,… » (équipe:points dans l'ordre).
create function tests.ranking(p_draw uuid) returns text
language sql security definer as $$
  select string_agg(t.name || ':' || s.points, ',' order by s.rank)
  from public.pool_standings(p_draw) s join public.teams t on t.id = s.team_id;
$$;

-- Points par équipe, dans l'ordre des noms.
create function tests.ranking_by_name(p_draw uuid) returns text
language sql security definer as $$
  select string_agg(t.name || ':' || s.points, ',' order by t.name)
  from public.pool_standings(p_draw) s join public.teams t on t.id = s.team_id;
$$;

-- Finale : « E2-E3 ».
create function tests.final(p_draw uuid) returns text
language sql security definer as $$
  select coalesce(a.name, '?') || '-' || coalesce(b.name, '?')
  from public.matches m left join public.teams a on a.id = m.team_a left join public.teams b on b.id = m.team_b
  where m.draw_id = p_draw and m.phase = 'r2';
$$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}');
\set orga '00000000-0000-4000-8000-00000000000a'

set role authenticated;
select tests.login(:'orga');

-- ============ Réglages valides ============
select tests.expect_equal(public.is_standing_rules(null)::text, 'true', 'null : règles d''origine');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"tightWin":2,"tightLoss":1,"offensiveBonus":null,"defensiveBonus":null,"order":["wins","points"]}')::text, 'true', 'FIVB valide');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"tightWin":null,"tightLoss":null,"offensiveBonus":{"kind":"try_margin","value":3},"defensiveBonus":{"margin":5},"order":["points","tries"]}')::text, 'true', 'FFR valide');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"order":[]}')::text, 'false', 'au moins un critère');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"order":["points","points"]}')::text, 'false', 'critère en double');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"order":["inconnu"]}')::text, 'false', 'critère inconnu');
select tests.expect_equal(public.is_standing_rules('{"forfeit":-9,"order":["points"]}')::text, 'false', 'forfait hors bornes');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0,"offensiveBonus":{"kind":"x","value":3},"order":["points"]}')::text, 'false', 'bonus inconnu');
select tests.expect_equal(public.is_standing_rules('{"forfeit":0.5,"order":["points"]}')::text, 'false', 'forfait entier');

-- ============ Volley : barème FIVB (3-0 / 3-1 : 3, 3-2 : 2, 2-3 : 1) ============
select set_config('tests.tv', public.create_tournament('Volley', 'volleyball', null, '2027-05-08', '2027-05-08', 'Salle', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.dv', tests.make_draw(current_setting('tests.tv')::uuid, 'FIVB', 4,
  '{"points_per_win":3,"points_per_draw":0,"points_per_loss":0}',
  '{"forfeit":0,"tightWin":2,"tightLoss":1,"offensiveBonus":null,"defensiveBonus":null,"order":["wins","points","main_ratio","second_ratio","head_to_head"]}',
  '{"type":"sets_points","setsToWin":3,"pointsPerSet":25,"decidingSetPoints":15}')::text, false);
-- Même scénario que formats-sports.test.ts : a = E1, b = E2, c = E3, d = E4.
select tests.play(current_setting('tests.dv')::uuid, 1, 2, '{"kind":"sets","sets":[[25,20],[20,25],[25,20],[20,25],[15,13]]}');
select tests.play(current_setting('tests.dv')::uuid, 3, 4, '{"kind":"sets","sets":[[25,20],[25,20],[25,20]]}');
select tests.play(current_setting('tests.dv')::uuid, 1, 3, '{"kind":"sets","sets":[[20,25],[20,25],[20,25]]}');
select tests.play(current_setting('tests.dv')::uuid, 2, 4, '{"kind":"sets","sets":[[25,10],[25,10],[25,10]]}');
select tests.play(current_setting('tests.dv')::uuid, 1, 4, '{"kind":"sets","sets":[[25,10],[25,10],[25,10]]}');
select tests.expect_equal(tests.final(current_setting('tests.dv')::uuid), '?-?', 'poule pas terminée');
select tests.play(current_setting('tests.dv')::uuid, 2, 3, '{"kind":"sets","sets":[[25,20],[25,20],[20,25],[25,20]]}');
select tests.expect_equal(tests.ranking(current_setting('tests.dv')::uuid), 'E2:7,E3:6,E1:5,E4:0', 'FIVB : victoires puis points');
select tests.expect_equal(tests.final(current_setting('tests.dv')::uuid), 'E2-E3', 'FIVB : finale remplie');

-- Forfait : l'équipe forfait reçoit les points de forfait (2 ici), le vainqueur une victoire nette.
select public.clear_match_result(tests.match_between(current_setting('tests.dv')::uuid, 1, 4));
select tests.expect_equal(tests.final(current_setting('tests.dv')::uuid), '?-?', 'finale vidée');
update public.draws set standing_rules = jsonb_set(standing_rules, '{forfeit}', '2') where id = current_setting('tests.dv')::uuid;
select public.save_match_result(tests.match_between(current_setting('tests.dv')::uuid, 1, 4), null, 'walkover', tests.team(current_setting('tests.dv')::uuid, 1));
select tests.expect_equal(tests.ranking(current_setting('tests.dv')::uuid), 'E2:7,E3:6,E1:5,E4:2', 'forfait : points du forfait');

-- ============ Rugby : bonus offensif (3 essais d'écart) et défensif (≤ 5 points), FFR ============
select set_config('tests.tr', public.create_tournament('Rugby', 'rugby', null, '2027-05-08', '2027-05-08', 'Stade', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.dr', tests.make_draw(current_setting('tests.tr')::uuid, 'XV', 3,
  '{"points_per_win":4,"points_per_draw":2,"points_per_loss":0}',
  '{"forfeit":0,"tightWin":null,"tightLoss":null,"offensiveBonus":{"kind":"try_margin","value":3},"defensiveBonus":{"margin":5},"order":["points","head_to_head","main_diff","tries"]}',
  '{"type":"timed","periods":2,"minutes":40,"tiebreak":"none"}')::text, false);
select tests.play(current_setting('tests.dr')::uuid, 1, 2, '{"kind":"goals","a":30,"b":25,"tries":[4,1]}');
select tests.play(current_setting('tests.dr')::uuid, 2, 3, '{"kind":"goals","a":20,"b":10,"tries":[2,1]}');
select tests.play(current_setting('tests.dr')::uuid, 3, 1, '{"kind":"goals","a":15,"b":12,"tries":[1,0]}');
select tests.expect_equal(tests.ranking(current_setting('tests.dr')::uuid), 'E1:6,E2:5,E3:4', 'FFR : bonus offensif et défensif');
select tests.expect_equal(tests.final(current_setting('tests.dr')::uuid), 'E1-E2', 'rugby : finale');
-- Essais impossibles refusés ? (validation côté app) ; essais absents : pas de bonus offensif.
select public.clear_match_result(tests.match_between(current_setting('tests.dr')::uuid, 1, 2));
select tests.play(current_setting('tests.dr')::uuid, 1, 2, '{"kind":"goals","a":30,"b":25}');
select tests.expect_equal(tests.ranking(current_setting('tests.dr')::uuid), 'E1:5,E2:5,E3:4', 'sans essais : bonus défensif seulement');
-- World Rugby : 4 essais (même dans la défaite), défaite de 7 points ou moins.
update public.draws set standing_rules = '{"forfeit":0,"tightWin":null,"tightLoss":null,"offensiveBonus":{"kind":"tries","value":4},"defensiveBonus":{"margin":7},"order":["points","head_to_head","main_diff","tries"]}'
where id = current_setting('tests.dr')::uuid;
select public.clear_match_result(tests.match_between(current_setting('tests.dr')::uuid, 1, 2));
select tests.play(current_setting('tests.dr')::uuid, 1, 2, '{"kind":"goals","a":35,"b":28,"tries":[5,4]}');
-- E1 : 5 + 1 (défaite 12-15 : bonus défensif) = 6 ; E2 : 2 (bonus offensif + défensif) + 4 = 6 ; E3 : 4 + 0.
select tests.expect_equal(tests.ranking_by_name(current_setting('tests.dr')::uuid), 'E1:6,E2:6,E3:4', 'World Rugby');

-- ============ Football : forfait FFF −1, départage personnalisé ============
select set_config('tests.tf', public.create_tournament('Foot', 'football', null, '2027-05-08', '2027-05-08', 'Stade', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.df', tests.make_draw(current_setting('tests.tf')::uuid, 'FFF', 3,
  '{"points_per_win":3,"points_per_draw":1,"points_per_loss":0}',
  '{"forfeit":-1,"tightWin":null,"tightLoss":null,"offensiveBonus":null,"defensiveBonus":null,"order":["points","head_to_head","main_diff","scored"]}',
  '{"type":"timed","periods":2,"minutes":45,"tiebreak":"none"}')::text, false);
select tests.play(current_setting('tests.df')::uuid, 1, 2, '{"kind":"goals","a":1,"b":0}');
select tests.play(current_setting('tests.df')::uuid, 2, 3, '{"kind":"goals","a":5,"b":0}');
select tests.play(current_setting('tests.df')::uuid, 3, 1, '{"kind":"goals","a":1,"b":0}');
select tests.expect_equal(tests.ranking(current_setting('tests.df')::uuid), 'E2:3,E1:3,E3:3', 'FFF : confrontation directe puis différence de buts');
-- Victoires d'abord, puis tête de série (tout le monde à 1 victoire) : TS.
update public.draws set standing_rules = jsonb_set(standing_rules, '{order}', '["wins"]') where id = current_setting('tests.df')::uuid;
select tests.expect_equal(tests.ranking(current_setting('tests.df')::uuid), 'E1:3,E2:3,E3:3', 'départage personnalisé : victoires puis TS');
-- Critères d'un autre sport ignorés (essais, ratio) : mêmes résultats.
update public.draws set standing_rules = jsonb_set(standing_rules, '{order}', '["tries","main_ratio","scored"]') where id = current_setting('tests.df')::uuid;
select tests.expect_equal(tests.ranking(current_setting('tests.df')::uuid), 'E2:3,E1:3,E3:3', 'critères hors sport ignorés : buts marqués (E2 5, E1 1, E3 1 → TS)');
-- Forfait −1.
update public.draws set standing_rules = jsonb_set(standing_rules, '{order}', '["points","head_to_head","main_diff","scored"]') where id = current_setting('tests.df')::uuid;
select public.clear_match_result(tests.match_between(current_setting('tests.df')::uuid, 2, 3));
select public.save_match_result(tests.match_between(current_setting('tests.df')::uuid, 2, 3), null, 'walkover', tests.team(current_setting('tests.df')::uuid, 2));
select tests.expect_equal(tests.ranking(current_setting('tests.df')::uuid), 'E1:3,E2:3,E3:2', 'forfait FFF : −1 point');
-- Réglages invalides refusés par la base.
select tests.expect_error(format($$update public.draws set standing_rules = '{"forfeit":0,"order":[]}' where id = %L$$, current_setting('tests.df')),
  'réglages invalides', 'draws_standing_rules_check');

-- ============ Rétrocompatibilité : tableau sans standing_rules = règles d'origine ============
-- Tableau d'origine et tableau aux règles explicites équivalentes : mêmes classements.
select set_config('tests.dl', tests.make_draw(current_setting('tests.tf')::uuid, 'Ancien', 4,
  '{"points_per_win":3,"points_per_draw":1,"points_per_loss":0}', null,
  '{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"}')::text, false);
select set_config('tests.de', tests.make_draw(current_setting('tests.tf')::uuid, 'Explicite', 4,
  '{"points_per_win":3,"points_per_draw":1,"points_per_loss":0}',
  '{"forfeit":0,"tightWin":null,"tightLoss":null,"offensiveBonus":null,"defensiveBonus":null,"order":["points","head_to_head","main_diff","scored"]}',
  '{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"}')::text, false);
select tests.expect_equal((select coalesce(standing_rules::text, 'null') from public.draws where id = current_setting('tests.dl')::uuid), 'null', 'ancien tableau : pas de réglages');
select tests.play(d::uuid, 1, 2, '{"kind":"goals","a":1,"b":0}'), tests.play(d::uuid, 1, 3, '{"kind":"goals","a":0,"b":3}'),
  tests.play(d::uuid, 1, 4, '{"kind":"goals","a":2,"b":2}'), tests.play(d::uuid, 2, 3, '{"kind":"goals","a":2,"b":0}'),
  tests.play(d::uuid, 2, 4, '{"kind":"goals","a":1,"b":1}'), tests.play(d::uuid, 3, 4, '{"kind":"goals","a":0,"b":0}')
from (values (current_setting('tests.dl')), (current_setting('tests.de'))) v (d);
-- Même scénario que standings.test.ts : E1, E2, E3 à 4 points, confrontation à 3 → différence puis buts marqués puis TS.
select tests.expect_equal(tests.ranking(current_setting('tests.dl')::uuid), 'E2:4,E3:4,E1:4,E4:3', 'règles d''origine');
select tests.expect_equal(tests.ranking(current_setting('tests.de')::uuid), tests.ranking(current_setting('tests.dl')::uuid), 'règles explicites équivalentes');
reset role;
select tests.expect_equal(
  (select string_agg(concat_ws('/', rank, played, points, main_diff, second_key, cross_index, pool_complete), ',' order by rank) from public.pool_standings(current_setting('tests.dl')::uuid)),
  (select string_agg(concat_ws('/', rank, played, points, main_diff, second_key, cross_index, pool_complete), ',' order by rank) from public.pool_standings(current_setting('tests.de')::uuid)),
  'mêmes colonnes');
set role authenticated;
-- Ancien tableau en sets (padel) : différence de jeux.
select set_config('tests.tp', public.create_tournament('Padel', 'padel', null, '2027-05-08', '2027-05-08', 'Club', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.dp', tests.make_draw(current_setting('tests.tp')::uuid, 'P100', 3,
  '{"kind":"double","points_per_win":3,"points_per_draw":0,"points_per_loss":0}', null,
  '{"type":"sets_games","setsToWin":1,"gamesPerSet":9,"decidingSet":"full"}')::text, false);
select tests.play(current_setting('tests.dp')::uuid, 1, 2, '{"kind":"sets","sets":[[9,7]]}');
select tests.play(current_setting('tests.dp')::uuid, 2, 3, '{"kind":"sets","sets":[[9,2]]}');
select tests.play(current_setting('tests.dp')::uuid, 3, 1, '{"kind":"sets","sets":[[9,8]]}');
-- Tous à 3 points ; sets : 0 ; jeux : E2 +5, E1 +1, E3 -6.
select tests.expect_equal(tests.ranking(current_setting('tests.dp')::uuid), 'E2:3,E1:3,E3:3', 'ancien tableau padel : différence de jeux');

-- ============ Enregistrement du tableau ============
-- Sans la clé standing_rules (ancien client) : réglages gardés ; avec null : règles d'origine.
select public.save_draw(current_setting('tests.tf')::uuid, current_setting('tests.de')::uuid,
  '{"name":"Explicite","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-08","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":30,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"}}');
select tests.expect_equal((select standing_rules ->> 'forfeit' from public.draws where id = current_setting('tests.de')::uuid), '0', 'clé absente : réglages gardés');
select public.save_draw(current_setting('tests.tf')::uuid, current_setting('tests.de')::uuid,
  '{"name":"Explicite","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-08","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":30,"match_margin_minutes":5,"golden_point":false,"standing_rules":null}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"}}');
select tests.expect_equal((select coalesce(standing_rules::text, 'null') from public.draws where id = current_setting('tests.de')::uuid), 'null', 'null : règles d''origine');
select tests.expect_error(format($$select public.save_draw(%L, null, %L, '{}')$$, current_setting('tests.tf'),
  '{"name":"X","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-08","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":30,"match_margin_minutes":5,"standing_rules":{"forfeit":0,"order":["x"]}}'),
  'save_draw : réglages invalides', 'draws_standing_rules_check');

-- ============ Page publique et écran : barème du tableau ============
update public.tournaments set status = 'published' where id = current_setting('tests.tv')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal(
  (select d -> 'standing_rules' ->> 'tightWin' from jsonb_array_elements(public.get_public_tournament((select public_slug from public.tournaments where id = current_setting('tests.tv')::uuid)) -> 'tournament' -> 'draws') d),
  '2', 'page publique : barème');
select tests.expect_equal(
  (select d -> 'standing_rules' ->> 'tightLoss' from jsonb_array_elements(public.get_display_board((select public_slug from public.tournaments where id = current_setting('tests.tv')::uuid)) -> 'tournament' -> 'draws') d),
  '1', 'écran : barème');
reset role;

select 'FORMATS : tous les tests passent' as resultat;
