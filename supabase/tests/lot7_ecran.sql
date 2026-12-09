-- Tests du lot 7 (affichage sur écran) : réglages (forme, droits) et lecture publique de l'écran.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot7_ecran.sql
-- Chaque échec lève une erreur ; « LOT 7 : tous les tests passent » à la fin.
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

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000c', 'autre@test.fr', '{"display_name":"Autre"}'),
  ('00000000-0000-4000-8000-00000000000d', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000f', 'coorga@test.fr', '{"display_name":"Co-orga"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set autre '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000d'
\set coorga '00000000-0000-4000-8000-00000000000f'

-- ============ Tournoi de football, deux tableaux (équipes publiques ou non) ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Tournoi Écran', 'football', null, '2027-05-08', '2027-05-09', 'Stade', 'Annecy',
  'private', array['Terrain A', 'Terrain B', 'Terrain C'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'arbitre', 'referee'),
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select set_config('tests.hidden', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U13","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
update public.draws set teams_public = false where id = current_setting('tests.hidden')::uuid;
select public.save_team(current_setting('tests.d')::uuid, null, 'FC ' || n, n, ('[{"full_name":"Joueur ' || n || '"}]')::jsonb) from generate_series(1, 4) n;
select public.save_team(current_setting('tests.hidden')::uuid, null, 'Cachée ' || n, n, '[]') from generate_series(1, 2) n;

-- Poule unique et finale (1er contre 2e), un match planifié sur le terrain A.
select set_config('tests.teams', (select jsonb_agg(team_id order by ts)::text from public.draw_teams_ranked(current_setting('tests.d')::uuid)), false);
select public.save_draw_generation(current_setting('tests.d')::uuid,
  jsonb_build_array(current_setting('tests.teams')::jsonb),
  (select jsonb_agg(m) from (
    select jsonb_build_object('number', n, 'phase', 'poules', 'pool', 0, 'round', n, 'slot', n,
      'team_a', current_setting('tests.teams')::jsonb -> a, 'team_b', current_setting('tests.teams')::jsonb -> b) as m
    from (values (1, 0, 3), (2, 1, 2), (3, 0, 2), (4, 3, 1), (5, 0, 1), (6, 2, 3)) v(n, a, b)
    union all
    select jsonb_build_object('number', 7, 'phase', 'r2', 'bracket', 'main', 'slot', 1,
      'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)
  ) x));
select public.schedule_matches(current_setting('tests.t')::uuid, jsonb_build_array(jsonb_build_object(
  'match_id', (select id from public.matches where draw_id = current_setting('tests.d')::uuid and number = 1),
  'court_id', (select id from public.courts where tournament_id = current_setting('tests.t')::uuid order by position limit 1),
  'starts_at', '2027-05-08T07:00:00Z')));

-- ============ Réglages : valeurs par défaut et forme ============
select tests.expect_equal((select display_settings::text from public.tournaments where id = current_setting('tests.t')::uuid), '{}', 'réglages par défaut : objet vide');
update public.tournaments set display_settings =
  '{"screens":{"courts":true,"standings":true,"schedule":true,"results":false,"poster":true},"standingsDrawIds":null,
    "screenSeconds":15,"scrollSpeed":"fast","announcement":"Buvette ouverte","tickerResults":true,"theme":"petrole"}'
  where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select display_settings ->> 'theme' from public.tournaments where id = current_setting('tests.t')::uuid), 'petrole', 'organisateur : réglages enregistrés');
select tests.expect_error(format($$update public.tournaments set display_settings = '[]' where id = %L$$, current_setting('tests.t')), 'réglages : objet attendu', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = '{"screenSeconds":2}' where id = %L$$, current_setting('tests.t')), 'durée trop courte', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = '{"screenSeconds":"20"}' where id = %L$$, current_setting('tests.t')), 'durée : nombre', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = '{"theme":"rose"}' where id = %L$$, current_setting('tests.t')), 'thème inconnu', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = '{"scrollSpeed":"turbo"}' where id = %L$$, current_setting('tests.t')), 'vitesse inconnue', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = %L where id = %L$$,
  jsonb_build_object('announcement', repeat('x', 281)), current_setting('tests.t')), 'annonce trop longue', 'display_settings');
select tests.expect_error(format($$update public.tournaments set display_settings = '{"tickerResults":"oui"}' where id = %L$$, current_setting('tests.t')), 'option du bandeau : booléen', 'display_settings');

-- Co-organisateur : permis.
select tests.login(:'coorga');
update public.tournaments set display_settings = display_settings || '{"screenSeconds":25}' where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select display_settings ->> 'screenSeconds' from public.tournaments where id = current_setting('tests.t')::uuid), '25', 'co-organisateur : réglages enregistrés');
-- Arbitre et inconnu : mise à jour sans effet (RLS).
select tests.login(:'arbitre');
update public.tournaments set display_settings = '{"theme":"craie"}' where id = current_setting('tests.t')::uuid;
select tests.login(:'autre');
update public.tournaments set display_settings = '{"theme":"craie"}' where id = current_setting('tests.t')::uuid;
select tests.login(:'orga');
select tests.expect_equal((select display_settings ->> 'theme' from public.tournaments where id = current_setting('tests.t')::uuid), 'petrole', 'arbitre et inconnu : réglages inchangés');

reset role;
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);

-- ============ Tournoi non publié ============
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_display_board(current_setting('tests.slug'))::text, '{"published": false}', 'non publié : écran fermé au public');
select tests.expect_equal(public.get_display_board('lien-inconnu')::text, null, 'lien inconnu : null');
set role authenticated;
select tests.login(:'autre');
select tests.expect_equal(public.get_display_board(current_setting('tests.slug'))::text, '{"published": false}', 'non publié : fermé à un compte extérieur');
select tests.login(:'arbitre');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) -> 'tournament' ->> 'name'), 'Tournoi Écran', 'non publié : aperçu pour les membres');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) ->> 'published'), 'false', 'aperçu : marqué non publié');

-- ============ Tournoi publié (privé : ouvert par son lien) ============
select tests.login(:'orga');
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) ->> 'published'), 'true', 'publié : écran ouvert sans compte');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'display_settings' ->> 'theme'), 'petrole', 'réglages lus par l''écran');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'courts')::text, '3', 'trois terrains');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'courts' -> 0 ->> 'name'), 'Terrain A', 'terrains dans l''ordre');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'tournament_days')::text, '2', 'jours du tournoi');
select tests.expect_equal((select string_agg(d ->> 'name', ',') from jsonb_array_elements(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'draws') d), 'U11', 'tableau aux équipes non publiques caché');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'teams')::text, '4', 'équipes du tableau public seulement');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) -> 'teams' -> 0 ? 'registered_by')::text, 'false', 'pas de compte d''inscription');
select tests.expect_equal(((public.get_display_board(current_setting('tests.slug')) -> 'teams' -> 0 -> 'team_players' -> 0 ->> 'full_name') like 'Joueur %')::text, 'true', 'joueurs des équipes');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'pools')::text, '1', 'poule du tableau');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'pools' -> 0 -> 'pool_teams')::text, '4', 'composition de la poule');
select tests.expect_equal(jsonb_array_length(public.get_display_board(current_setting('tests.slug')) -> 'matches')::text, '7', 'matchs du tableau');
select tests.expect_equal(((public.get_display_board(current_setting('tests.slug')) -> 'matches' -> 0 ->> 'starts_at') is not null)::text, 'true', 'match planifié avec son heure');
select tests.expect_equal((public.get_display_board(current_setting('tests.slug')) -> 'matches' -> 0 ->> 'status'), 'scheduled', 'statut du match');
-- Lecture directe de la table : le tournoi privé reste caché (seul l'écran l'ouvre par son lien).
select tests.expect_equal((select count(*)::text from public.tournaments where id = current_setting('tests.t')::uuid), '0', 'tournoi privé : pas listé');

reset role;
select 'LOT 7 : tous les tests passent' as resultat;
