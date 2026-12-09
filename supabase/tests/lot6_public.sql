-- Tests du lot 6 (page publique) : réglages de la page, visibilité (publié / privé / brouillon), lecture
-- publique sans fuite de données privées, recherche, suivi des tournois.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot6_public.sql
-- Chaque échec lève une erreur ; « LOT 6 : tous les tests passent » à la fin.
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
  ('00000000-0000-4000-8000-00000000000b', 'joueur@test.fr', '{"display_name":"Joueur"}'),
  ('00000000-0000-4000-8000-00000000000c', 'autre@test.fr', '{"display_name":"Autre"}'),
  ('00000000-0000-4000-8000-00000000000d', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000f', 'coorga@test.fr', '{"display_name":"Co-orga"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set joueur '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000d'
\set coorga '00000000-0000-4000-8000-00000000000f'

-- ============ Trois tournois : public, privé, brouillon ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.pub', public.create_tournament(
  'Open d''Été du Lac', 'padel', 'Club du Lac', '2027-06-12', '2027-06-13', 'Padel Club du Lac', 'Annecy',
  'public', array['Court 1', 'Court 2'], '09:00', '20:00')::text, false);
select set_config('tests.priv', public.create_tournament(
  'Tournoi Privé', 'football', null, '2027-06-12', '2027-06-12', 'Stade', 'Lyon',
  'private', array['Terrain A'], '09:00', '18:00')::text, false);
select set_config('tests.draft', public.create_tournament(
  'Tournoi Brouillon', 'football', null, '2027-06-20', '2027-06-20', 'Stade', 'Lille',
  'public', array['Terrain A'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.pub')::uuid, :'arbitre', 'referee'),
  (current_setting('tests.pub')::uuid, :'coorga', 'co_organizer'),
  (current_setting('tests.draft')::uuid, :'arbitre', 'referee');

-- Tableau public (équipes visibles) et tableau aux équipes cachées, dans le tournoi public.
select set_config('tests.d', public.save_draw(current_setting('tests.pub')::uuid, null,
  '{"name":"P100 Hommes","kind":"double","starts_on":"2027-06-12","ends_on":"2027-06-13","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":10,"golden_point":false}',
  '{"poules":{"type":"sets_games","sets":1,"games":9,"tiebreakAt":8,"decidingSet":"full"},
    "r2":{"type":"sets_games","sets":3,"games":6,"tiebreakAt":6,"decidingSet":"super_tiebreak","superTiebreakPoints":10}}')::text, false);
select set_config('tests.hidden', public.save_draw(current_setting('tests.pub')::uuid, null,
  '{"name":"P100 Dames","kind":"double","starts_on":"2027-06-12","ends_on":"2027-06-13","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":10,"golden_point":false}',
  '{"poules":{"type":"sets_games","sets":1,"games":9,"tiebreakAt":8,"decidingSet":"full"}}')::text, false);
update public.draws set teams_public = false where id = current_setting('tests.hidden')::uuid;
select public.save_team(current_setting('tests.d')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Martin ' || n, 'seed', n), jsonb_build_object('full_name', 'Roux ' || n, 'seed', n + 10)))
  from generate_series(1, 4) n;
select public.save_team(current_setting('tests.hidden')::uuid, null, null, null,
  '[{"full_name":"Secrète Une"},{"full_name":"Secrète Deux"}]');
select set_config('tests.f', public.save_draw(current_setting('tests.priv')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-06-12","ends_on":"2027-06-12","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"}}')::text, false);
select public.save_team(current_setting('tests.f')::uuid, null, 'FC ' || n, n, '[]') from generate_series(1, 2) n;

-- Le joueur a inscrit la première équipe (téléphone de contact : donnée privée).
reset role;
update public.teams set registered_by = :'joueur', contact_phone = '0601020304'
  where id = (select id from public.teams where draw_id = current_setting('tests.d')::uuid order by position limit 1);
update public.teams set registered_by = :'joueur', contact_phone = '0605060708'
  where draw_id = current_setting('tests.hidden')::uuid;
select set_config('tests.mine', (select id::text from public.teams where draw_id = current_setting('tests.d')::uuid order by position limit 1), false);
set role authenticated;
select tests.login(:'orga');

-- Poule unique (6 matchs) et finale ; un match planifié, un en cours, un terminé.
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
select public.schedule_matches(current_setting('tests.pub')::uuid, jsonb_build_array(
  jsonb_build_object('match_id', (select id from public.matches where draw_id = current_setting('tests.d')::uuid and number = 1),
    'court_id', (select id from public.courts where tournament_id = current_setting('tests.pub')::uuid order by position limit 1),
    'starts_at', '2027-06-12T07:00:00Z'),
  jsonb_build_object('match_id', (select id from public.matches where draw_id = current_setting('tests.d')::uuid and number = 2),
    'court_id', (select id from public.courts where tournament_id = current_setting('tests.pub')::uuid order by position desc limit 1),
    'starts_at', '2027-06-12T07:00:00Z')));
select public.set_match_live((select id from public.matches where draw_id = current_setting('tests.d')::uuid and number = 2), true);

-- ============ Réglages de la page : valeurs par défaut, forme et droits ============
select tests.expect_equal((select public_page::text from public.tournaments where id = current_setting('tests.pub')::uuid), '{}', 'réglages par défaut : objet vide');
update public.tournaments set public_page =
  '{"description":"Deux jours de padel au bord du lac.","theme":"petrole","sections":{"programme":true,"results":true,"draws":true,"teams":false,"infos":true},
    "address":"12 chemin des Rives, 74000 Annecy","contact":"contact@club-du-lac.fr"}'
  where id = current_setting('tests.pub')::uuid;
select tests.expect_equal((select public_page ->> 'theme' from public.tournaments where id = current_setting('tests.pub')::uuid), 'petrole', 'organisateur : réglages enregistrés');
select tests.expect_error(format($$update public.tournaments set public_page = '[]' where id = %L$$, current_setting('tests.pub')), 'réglages : objet attendu', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_page = '{"theme":"rose"}' where id = %L$$, current_setting('tests.pub')), 'thème inconnu', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_page = '{"sections":{"photos":true}}' where id = %L$$, current_setting('tests.pub')), 'section inconnue', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_page = '{"sections":{"teams":"oui"}}' where id = %L$$, current_setting('tests.pub')), 'section : booléen', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_page = %L where id = %L$$,
  jsonb_build_object('description', repeat('x', 1001)), current_setting('tests.pub')), 'présentation trop longue', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_page = %L where id = %L$$,
  jsonb_build_object('contact', repeat('x', 161)), current_setting('tests.pub')), 'contact trop long', 'public_page');
select tests.expect_error(format($$update public.tournaments set public_slug = 'Open Lac' where id = %L$$, current_setting('tests.pub')), 'adresse : format', 'public_slug');
update public.tournaments set public_slug = 'open-du-lac' where id = current_setting('tests.pub')::uuid;
select tests.expect_error(format($$update public.tournaments set public_slug = 'open-du-lac' where id = %L$$, current_setting('tests.priv')), 'adresse déjà prise', 'tournaments_public_slug_key');
-- Co-organisateur : permis ; arbitre et inconnu : sans effet (RLS).
select tests.login(:'coorga');
update public.tournaments set public_page = public_page || '{"description":"Deux jours de padel au bord du lac !"}' where id = current_setting('tests.pub')::uuid;
select tests.expect_equal((select public_page ->> 'description' from public.tournaments where id = current_setting('tests.pub')::uuid), 'Deux jours de padel au bord du lac !', 'co-organisateur : réglages enregistrés');
select tests.login(:'arbitre');
update public.tournaments set public_page = '{"theme":"craie"}' where id = current_setting('tests.pub')::uuid;
select tests.login(:'autre');
update public.tournaments set public_page = '{"theme":"craie"}' where id = current_setting('tests.pub')::uuid;
select tests.login(:'orga');
select tests.expect_equal((select public_page ->> 'theme' from public.tournaments where id = current_setting('tests.pub')::uuid), 'petrole', 'arbitre et inconnu : réglages inchangés');

reset role;
select set_config('tests.priv_slug', (select public_slug from public.tournaments where id = current_setting('tests.priv')::uuid), false);
select set_config('tests.draft_slug', (select public_slug from public.tournaments where id = current_setting('tests.draft')::uuid), false);

-- ============ Brouillons : fermés au public, aperçu pour les membres ============
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_public_tournament('open-du-lac')::text, '{"published": false}', 'brouillon : page fermée au public');
select tests.expect_equal(public.get_public_tournament('lien-inconnu')::text, null, 'lien inconnu : null');
set role authenticated;
select tests.login(:'autre');
select tests.expect_equal(public.get_public_tournament(current_setting('tests.draft_slug'))::text, '{"published": false}', 'brouillon : fermé à un compte extérieur');
select tests.expect_error(format($$select public.follow_tournament(%L, true)$$, current_setting('tests.draft_slug')), 'brouillon : impossible à suivre', 'Tournoi introuvable');
select tests.login(:'arbitre');
select tests.expect_equal((public.get_public_tournament(current_setting('tests.draft_slug')) -> 'tournament' ->> 'name'), 'Tournoi Brouillon', 'brouillon : aperçu pour les membres');
select tests.expect_equal((public.get_public_tournament(current_setting('tests.draft_slug')) ->> 'published'), 'false', 'aperçu : marqué non publié');
select tests.expect_equal((public.get_public_tournament(current_setting('tests.draft_slug')) ->> 'my_role'), 'referee', 'aperçu : rôle du membre');

-- ============ Publication ============
select tests.login(:'orga');
update public.tournaments set status = 'published' where id in (current_setting('tests.pub')::uuid, current_setting('tests.priv')::uuid);

-- Visiteur sans compte : tournoi public.
set role anon;
select tests.login(null);
select set_config('tests.page', public.get_public_tournament('OPEN-du-lac ')::text, false);
select tests.expect_equal((current_setting('tests.page')::jsonb ->> 'published'), 'true', 'publié : page ouverte sans compte (adresse sans casse ni espaces)');
select tests.expect_equal((current_setting('tests.page')::jsonb ->> 'visibility'), 'public', 'visibilité lue');
select tests.expect_equal((current_setting('tests.page')::jsonb ->> 'following'), 'false', 'visiteur : ne suit pas');
select tests.expect_equal((current_setting('tests.page')::jsonb ->> 'my_role'), null, 'visiteur : sans rôle');
select tests.expect_equal((current_setting('tests.page')::jsonb -> 'tournament' -> 'public_page' ->> 'contact'), 'contact@club-du-lac.fr', 'réglages de la page lus');
select tests.expect_equal((current_setting('tests.page')::jsonb -> 'tournament' ->> 'organizer_name'), 'Club du Lac', 'organisateur');
select tests.expect_equal((select string_agg(d ->> 'name', ',') from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'tournament' -> 'draws') d), 'P100 Hommes', 'tableau aux équipes cachées : pas de détail');
select tests.expect_equal((select string_agg((d ->> 'name') || ':' || (d ->> 'teams_public') || ':' || (d ->> 'confirmed_teams'), ',' order by d ->> 'name')
  from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'draw_list') d), 'P100 Dames:false:1,P100 Hommes:true:4', 'liste des tableaux : nombres seulement');
select tests.expect_equal((select (d ->> 'matches_total') || '/' || (d ->> 'matches_done') from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'draw_list') d where d ->> 'name' = 'P100 Hommes'), '7/0', 'avancement du tableau');
select tests.expect_equal(jsonb_array_length(current_setting('tests.page')::jsonb -> 'teams')::text, '4', 'équipes du tableau public seulement');
select tests.expect_equal((position('Secrète' in current_setting('tests.page')) > 0)::text, 'false', 'aucun nom du tableau caché');
select tests.expect_equal((position('0601020304' in current_setting('tests.page')) > 0 or position('0605060708' in current_setting('tests.page')) > 0)::text, 'false', 'aucun téléphone');
select tests.expect_equal((position('@test.fr' in current_setting('tests.page')) > 0)::text, 'false', 'aucun e-mail');
select tests.expect_equal((position(:'joueur' in current_setting('tests.page')) > 0)::text, 'false', 'aucun compte d''inscription');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'teams') x where (x ->> 'mine')::boolean), '0', 'visiteur : aucune équipe à lui');
select tests.expect_equal(jsonb_array_length(current_setting('tests.page')::jsonb -> 'matches')::text, '7', 'matchs du tableau public');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'matches') m where m ->> 'status' = 'in_progress'), '1', 'match en direct');
select tests.expect_equal(public.get_public_tournament(current_setting('tests.priv_slug')) -> 'tournament' ->> 'name', 'Tournoi Privé', 'privé : ouvert par son lien');
select tests.expect_equal((select count(*)::text from public.tournaments where id = current_setting('tests.priv')::uuid), '0', 'privé : table illisible sans le lien');
select tests.expect_error($$select public.follow_tournament('open-du-lac', true)$$, 'sans compte : suivi refusé');
select tests.expect_error($$select public.my_followed_tournaments()$$, 'sans compte : pas de tournois suivis');

-- Recherche : tournois publiés et publics seulement, sans casse ni accents.
select tests.expect_equal((select string_agg(name, ',') from public.search_public_tournaments(null, null, 30)), 'Open d''Été du Lac', 'recherche : public seulement (ni privé ni brouillon)');
select tests.expect_equal((select string_agg(name, ',') from public.search_public_tournaments('ete du lac', null, 30)), 'Open d''Été du Lac', 'recherche sans accents');
select tests.expect_equal((select string_agg(name, ',') from public.search_public_tournaments('ANNECY', null, 30)), 'Open d''Été du Lac', 'recherche par ville');
select tests.expect_equal((select string_agg(name, ',') from public.search_public_tournaments('club du lac', 'padel', 30)), 'Open d''Été du Lac', 'recherche par club et sport');
select tests.expect_equal((select count(*)::text from public.search_public_tournaments('lac', 'football', 30)), '0', 'filtre du sport');
select tests.expect_equal((select count(*)::text from public.search_public_tournaments('privé', null, 30)), '0', 'privé : jamais listé');
select tests.expect_equal((select count(*)::text from public.search_public_tournaments('brouillon', null, 30)), '0', 'brouillon : jamais listé');
select tests.expect_equal((select live_count::text from public.search_public_tournaments('lac', null, 30)), '1', 'recherche : direct');

-- ============ Joueur connecté : ses équipes, suivi ============
set role authenticated;
select tests.login(:'joueur');
select set_config('tests.page', public.get_public_tournament('open-du-lac')::text, false);
select tests.expect_equal((select string_agg(x ->> 'id', ',') from jsonb_array_elements(current_setting('tests.page')::jsonb -> 'teams') x where (x ->> 'mine')::boolean), current_setting('tests.mine'), 'joueur : son équipe repérée');
select tests.expect_equal((position('Secrète' in current_setting('tests.page')) > 0)::text, 'false', 'joueur : tableau caché toujours caché');
select tests.expect_equal((position('0601020304' in current_setting('tests.page')) > 0)::text, 'false', 'joueur : pas même son téléphone');
select tests.expect_equal(public.follow_tournament('open-du-lac', true)::text, 'true', 'suivre un tournoi public');
select tests.expect_equal(public.follow_tournament('open-du-lac', true)::text, 'true', 'suivre deux fois : sans erreur');
select tests.expect_equal(public.follow_tournament(current_setting('tests.priv_slug'), true)::text, 'true', 'suivre un tournoi privé par son lien');
select tests.expect_equal((public.get_public_tournament('open-du-lac') ->> 'following'), 'true', 'page : suivi');
select tests.expect_equal((select count(*)::text from public.tournament_follows), '2', 'ses suivis visibles');
select tests.expect_equal((select string_agg(x ->> 'name', ',' order by x ->> 'name') from jsonb_array_elements(public.my_followed_tournaments()) x), 'Open d''Été du Lac,Tournoi Privé', 'tournois suivis');
select tests.expect_equal((select x ->> 'live_count' from jsonb_array_elements(public.my_followed_tournaments()) x where x ->> 'name' like 'Open%'), '1', 'tournoi suivi : direct');
select tests.expect_equal((select x ->> 'team_count' from jsonb_array_elements(public.my_followed_tournaments()) x where x ->> 'name' like 'Open%'), '5', 'tournoi suivi : équipes (tous tableaux)');
select tests.expect_equal((select following::text from public.search_public_tournaments('lac', null, 30)), 'true', 'recherche : suivi repéré');
select tests.expect_error($$insert into public.tournament_follows (user_id, tournament_id) select '00000000-0000-4000-8000-00000000000b', id from public.tournaments limit 1$$, 'pas d''insertion directe');

-- Un autre compte ne voit pas les suivis du joueur.
select tests.login(:'autre');
select tests.expect_equal((select count(*)::text from public.tournament_follows), '0', 'suivis des autres invisibles');
select tests.expect_equal(jsonb_array_length(public.my_followed_tournaments())::text, '0', 'autre compte : aucun suivi');
select tests.expect_equal((public.get_public_tournament('open-du-lac') ->> 'following'), 'false', 'autre compte : ne suit pas');
delete from public.tournament_follows;

-- Tournoi dépublié : il disparaît des tournois suivis (le suivi est gardé).
select tests.login(:'orga');
update public.tournaments set status = 'draft' where id = current_setting('tests.priv')::uuid;
select tests.login(:'joueur');
select tests.expect_equal((select string_agg(x ->> 'name', ',') from jsonb_array_elements(public.my_followed_tournaments()) x), 'Open d''Été du Lac', 'dépublié : retiré des suivis');
select tests.expect_equal(public.follow_tournament('open-du-lac', false)::text, 'false', 'ne plus suivre');
select tests.expect_equal((select count(*)::text from public.tournament_follows where tournament_id = current_setting('tests.pub')::uuid), '0', 'suivi retiré');

-- Organisateur : son rôle est lu par la page.
select tests.login(:'orga');
select tests.expect_equal((public.get_public_tournament('open-du-lac') ->> 'my_role'), 'organizer', 'organisateur : rôle lu');

reset role;
select 'LOT 6 : tous les tests passent' as resultat;
