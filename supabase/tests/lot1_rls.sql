-- Tests du lot 1 (tournois, tableaux, équipes) : contraintes, fonctions et RLS.
-- À lancer sur une base où toutes les migrations sont appliquées (voir stub_supabase.sql
-- pour un Postgres nu). Chaque échec lève une erreur ; « LOT1 : tous les tests passent » à la fin.
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot1_rls.sql
\set ON_ERROR_STOP 1

create schema tests;
grant usage on schema tests to anon, authenticated;

-- Exécute `sql` et vérifie qu'il échoue (message contenant `expected`, si donné).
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

-- Vérifie un nombre de lignes.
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

-- Vérifie une égalité.
create function tests.expect_equal(actual text, expected text, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'ÉCHEC % : « % » au lieu de « % »', label, actual, expected;
  end if;
end;
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- Utilisateurs : orga (organisateur), autre (sans lien), arbitre (referee), coorga (co_organizer).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000b', 'autre@test.fr', '{"display_name":"Autre"}'),
  ('00000000-0000-4000-8000-00000000000c', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000d', 'coorga@test.fr', '{"display_name":"Coorga"}');

-- ============ Organisateur : création ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);

select set_config('tests.padel', public.create_tournament(
  'Open de padel du Lac', 'padel', 'Padel Club du Lac', '2026-11-09', '2026-11-22', 'Padel Club du Lac', 'Annecy',
  'public', array['Court 1', 'Court 2', 'Court 3', 'Court 4', 'Court 5', 'Central'], '08:30', '21:00')::text, false);
select set_config('tests.prive', public.create_tournament(
  'Tournoi privé', 'football', null, '2027-05-08', '2027-05-09', 'Stade', 'Lyon',
  'private', array['Terrain A'], '09:00', '18:00')::text, false);

select tests.expect_count($$select * from public.tournaments$$, 2, 'orga voit ses 2 tournois');
select tests.expect_count(format($$select * from public.courts where tournament_id = %L$$, current_setting('tests.padel')), 6, '6 terrains');
select tests.expect_count(format($$select * from public.tournament_days where tournament_id = %L$$, current_setting('tests.padel')), 14, '14 jours');
select tests.expect_equal(
  (select role::text from public.tournament_members where tournament_id = current_setting('tests.padel')::uuid
     and user_id = '00000000-0000-4000-8000-00000000000a'), 'organizer', 'créateur organisateur');
select tests.expect_error($$select public.create_tournament('Sans terrain', 'padel', null, '2026-11-09', '2026-11-10', 'Lieu', 'Ville', 'public', array[]::text[], '08:00', '20:00')$$,
  'au moins un terrain', 'au moins un terrain');
select tests.expect_error($$select public.create_tournament('Dates', 'padel', null, '2026-11-10', '2026-11-09', 'Lieu', 'Ville', 'public', array['C1'], '08:00', '20:00')$$,
  'dates cohérentes', 'tournaments_dates_check');
select tests.expect_error($$insert into public.tournaments (owner_id, name, sport, starts_on, ends_on, venue, city) values ('00000000-0000-4000-8000-00000000000b', 'Usurpation', 'padel', '2026-11-09', '2026-11-10', 'Lieu', 'Ville')$$,
  'pas de tournoi au nom d''un autre');

-- Tableaux
select set_config('tests.p500', public.save_draw(current_setting('tests.padel')::uuid, null,
  '{"name":"P500 Hommes","kind":"double","starts_on":"2026-11-16","ends_on":"2026-11-22","team_count":16,"pool_count":4,"qualified_count":8,"points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":10,"golden_point":true}',
  '{"poules":{"type":"sets_games","setsToWin":1,"gamesPerSet":9,"decidingSet":"full"},"r8":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},"r4":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},"r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}'
)::text, false);
select set_config('tests.simple', public.save_draw(current_setting('tests.padel')::uuid, null,
  '{"name":"Simple Dames","kind":"single","starts_on":"2026-11-09","ends_on":"2026-11-15","team_count":8,"pool_count":2,"qualified_count":4,"points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":45,"match_margin_minutes":10,"golden_point":false}',
  '{"poules":{"type":"super_tiebreak","points":10}}')::text, false);
select tests.expect_count(format($$select * from public.draw_phase_formats where draw_id = %L$$, current_setting('tests.p500')), 4, '4 formats');
select tests.expect_error(format($$select public.save_draw(%L, null, '{"name":"Hors période","kind":"double","starts_on":"2026-11-20","ends_on":"2026-11-30","team_count":8,"pool_count":2,"qualified_count":4,"points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":10}', '{}')$$, current_setting('tests.padel')),
  'période du tableau dans le tournoi', 'comprise dans les dates');
select tests.expect_error(format($$select public.save_draw(%L, null, '{"name":"Équipes","kind":"team","starts_on":"2026-11-20","ends_on":"2026-11-21","team_count":8,"pool_count":2,"qualified_count":4,"points_per_win":3,"points_per_draw":0,"points_per_loss":0,"match_minutes":60,"match_margin_minutes":10}', '{}')$$, current_setting('tests.padel')),
  'pas de tableau « équipe » en padel', 'simple ou en double');
select tests.expect_error(format($$update public.tournaments set ends_on = '2026-11-18' where id = %L$$, current_setting('tests.padel')),
  'tournoi raccourci sous un tableau', 'sort des nouvelles dates');
select tests.expect_error(format($$update public.tournaments set sport = 'tennis' where id = %L$$, current_setting('tests.padel')),
  'sport figé avec des tableaux', 'sport ne peut plus');

-- Équipes : poids et TS
select public.save_team(current_setting('tests.p500')::uuid, null, null, null, '[{"full_name":"Hugo Lambert","seed":312},{"full_name":"Nathan Roche","seed":455}]');
select public.save_team(current_setting('tests.p500')::uuid, null, null, null, '[{"full_name":"Hassan Hammoud","seed":null},{"full_name":"Ayman Bichara","seed":null}]');
select public.save_team(current_setting('tests.p500')::uuid, null, null, null, '[{"full_name":"Sami Ezzedine","seed":null},{"full_name":"Nolan Ibrahim","seed":2210}]');
select set_config('tests.team4', public.save_team(current_setting('tests.p500')::uuid, null, null, null, '[{"full_name":"Léo Martin","seed":640},{"full_name":"Paul Roux","seed":702}]')::text, false);
select tests.expect_equal(
  (select string_agg(ts || ':' || coalesce(weight::text, '-'), ' ' order by ts) from public.draw_teams_ranked(current_setting('tests.p500')::uuid)),
  '1:767 2:1342 3:2210 4:-', 'poids et TS (double)');
-- Modification d'une équipe : le poids change et le classement suit.
select public.save_team(current_setting('tests.p500')::uuid, current_setting('tests.team4')::uuid, null, null, '[{"full_name":"Léo Martin","seed":100},{"full_name":"Paul Roux","seed":null}]');
select tests.expect_equal(
  (select string_agg(ts || ':' || coalesce(weight::text, '-'), ' ' order by ts) from public.draw_teams_ranked(current_setting('tests.p500')::uuid)),
  '1:100 2:767 3:2210 4:-', 'TS après modification');
select tests.expect_error(format($$select public.save_team(%L, null, null, null, '[{"full_name":"A","seed":1},{"full_name":"B","seed":2}]')$$, current_setting('tests.simple')),
  'simple : un seul joueur', 'un seul joueur');
select tests.expect_error(format($$select public.save_team(%L, null, null, null, '[{"full_name":"A","seed":0}]')$$, current_setting('tests.simple')),
  'seed >= 1');
select tests.expect_error(format($$select public.save_team(%L, null, 'Nom', 4, '[{"full_name":"A","seed":1}]')$$, current_setting('tests.simple')),
  'pas de seed d''équipe en padel', 'pour chaque joueur');
select tests.expect_error(format($$update public.draws set kind = 'single' where id = %L$$, current_setting('tests.p500')),
  'double → simple refusé avec 2 joueurs', 'passer en simple');
select tests.expect_error(format($$update public.draws set team_count = 3, pool_count = 1, qualified_count = 2 where id = %L$$, current_setting('tests.p500')),
  'effectif inférieur aux équipes inscrites', 'compte déjà');

-- Football (sport collectif) : tableaux « équipe », nom obligatoire, seed d'équipe.
select set_config('tests.u11', public.save_draw(current_setting('tests.prive')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-08","team_count":4,"pool_count":1,"qualified_count":2,"points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":25,"match_margin_minutes":10,"golden_point":true}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select tests.expect_equal((select golden_point::text from public.draws where id = current_setting('tests.u11')::uuid), 'false', 'pas de point décisif au football');
select tests.expect_error(format($$select public.save_draw(%L, null, '{"name":"Double","kind":"double","starts_on":"2027-05-08","ends_on":"2027-05-08","team_count":4,"pool_count":1,"qualified_count":2,"points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":25,"match_margin_minutes":10}', '{}')$$, current_setting('tests.prive')),
  'pas de double au football', 'ni simple ni double');
select public.save_team(current_setting('tests.u11')::uuid, null, 'FC du Lac', null, '[{"full_name":"Tom","seed":null},{"full_name":"Léa","seed":null},{"full_name":"Noé","seed":null}]');
select public.save_team(current_setting('tests.u11')::uuid, null, 'AS Ville', 2, '[]');
select public.save_team(current_setting('tests.u11')::uuid, null, 'US Mont', 1, '[]');
select tests.expect_equal(
  (select string_agg(ts || ':' || coalesce(weight::text, '-'), ' ' order by ts) from public.draw_teams_ranked(current_setting('tests.u11')::uuid)),
  '1:1 2:2 3:-', 'poids et TS (football)');
select tests.expect_error(format($$select public.save_team(%L, null, null, 3, '[]')$$, current_setting('tests.u11')), 'nom d''équipe obligatoire', 'Nommez');
select tests.expect_error(format($$select public.save_team(%L, null, 'Joueur seedé', null, '[{"full_name":"Tom","seed":5}]')$$, current_setting('tests.u11')),
  'pas de seed joueur en collectif', 'pour l''équipe');
select public.save_team(current_setting('tests.u11')::uuid, null, 'RC Port', null, '[]');
select tests.expect_error(format($$select public.save_team(%L, null, 'Cinquième', null, '[]')$$, current_setting('tests.u11')), 'tableau complet', 'complet');

-- Paramètres : terrains renommés, ajoutés, retirés ; plage horaire d'un jour ; dates étendues.
select public.update_tournament(
  current_setting('tests.padel')::uuid, 'Open de padel du Lac', 'Padel Club du Lac', '2026-11-09', '2026-11-23', 'Padel Club du Lac', 'Annecy', 'public',
  (select jsonb_agg(jsonb_build_object('id', id, 'name', case when name = 'Court 1' then 'Court 2' when name = 'Court 2' then 'Court 1' else name end) order by position)
     from public.courts where tournament_id = current_setting('tests.padel')::uuid and name <> 'Court 5')
  || '[{"name":"Terrain bleu"}]'::jsonb,
  '[{"day":"2026-11-14","first_match_at":"10:00","last_match_at":"18:00"}]');
select tests.expect_equal(
  (select string_agg(name, ',' order by position) from public.courts where tournament_id = current_setting('tests.padel')::uuid),
  'Court 2,Court 1,Court 3,Court 4,Central,Terrain bleu', 'terrains après modification (échange de noms)');
select tests.expect_count(format($$select * from public.tournament_days where tournament_id = %L$$, current_setting('tests.padel')), 15, 'jour ajouté avec la date de fin');
select tests.expect_equal(
  (select first_match_at::text || '-' || last_match_at::text from public.tournament_days where tournament_id = current_setting('tests.padel')::uuid and day = '2026-11-14'),
  '10:00:00-18:00:00', 'plage horaire du 14');
select tests.expect_equal(
  (select first_match_at::text from public.tournament_days where tournament_id = current_setting('tests.padel')::uuid and day = '2026-11-23'),
  '08:30:00', 'nouveau jour : horaires du premier jour');
select tests.expect_error(format($$select public.update_tournament(%L, 'X Y Z', null, '2026-11-09', '2026-11-23', 'Lieu', 'Ville', 'public', '[]', '[]')$$, current_setting('tests.padel')),
  'garder un terrain', 'au moins un terrain');

-- Membres invités (lot 1 : directement en base)
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.padel')::uuid, '00000000-0000-4000-8000-00000000000c', 'referee'),
  (current_setting('tests.padel')::uuid, '00000000-0000-4000-8000-00000000000d', 'co_organizer');

-- Teams masquées sur un tableau (pour les tests publics)
update public.draws set teams_public = false where id = current_setting('tests.simple')::uuid;
select public.save_team(current_setting('tests.simple')::uuid, null, null, null, '[{"full_name":"Inès Caron","seed":12}]');
reset role;

-- ============ Autre utilisateur ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
select tests.expect_count($$select * from public.tournaments$$, 0, 'autre : brouillons invisibles');
select tests.expect_count($$select * from public.courts$$, 0, 'autre : terrains invisibles');
select tests.expect_count($$select * from public.teams$$, 0, 'autre : équipes invisibles');
select tests.expect_count($$select * from public.tournament_members$$, 0, 'autre : membres invisibles');
select tests.expect_count(format($$select * from public.draw_teams_ranked(%L)$$, current_setting('tests.p500')), 0, 'autre : classement invisible');
update public.tournaments set name = 'Piraté' where true;
select tests.expect_error(format($$select public.update_tournament(%L, 'Piraté', null, '2026-11-09', '2026-11-23', 'Lieu', 'Ville', 'public', '[{"name":"X"}]', '[]')$$, current_setting('tests.padel')),
  'autre : pas de modification', 'Vous ne pouvez pas');
select tests.expect_error(format($$select public.save_team(%L, null, null, null, '[{"full_name":"Intrus","seed":1},{"full_name":"Intrus 2","seed":1}]')$$, current_setting('tests.p500')),
  'autre : pas d''ajout d''équipe');
select tests.expect_error(format($$insert into public.tournament_members (tournament_id, user_id, role) values (%L, '00000000-0000-4000-8000-00000000000b', 'organizer')$$, current_setting('tests.padel')),
  'autre : pas d''auto-invitation');
reset role;
select tests.expect_equal((select name from public.tournaments where id = current_setting('tests.padel')::uuid), 'Open de padel du Lac', 'nom intact');

-- ============ Publication (organisateur) ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);
update public.tournaments set status = 'published' where id in (current_setting('tests.padel')::uuid, current_setting('tests.prive')::uuid);
reset role;

-- ============ Anonyme ============
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select tests.expect_count($$select * from public.tournaments$$, 1, 'anon : seul le tournoi publié et public');
select tests.expect_count($$select * from public.courts$$, 6, 'anon : terrains du tournoi public');
select tests.expect_count($$select * from public.draws$$, 2, 'anon : tableaux du tournoi public');
select tests.expect_count($$select * from public.draw_phase_formats$$, 5, 'anon : formats');
select tests.expect_count($$select * from public.teams$$, 4, 'anon : équipes du seul tableau public');
select tests.expect_count($$select * from public.team_players$$, 8, 'anon : joueurs du seul tableau public');
select tests.expect_count(format($$select * from public.draw_teams_ranked(%L)$$, current_setting('tests.simple')), 0, 'anon : classement masqué');
select tests.expect_count($$select * from public.tournament_members$$, 0, 'anon : pas de membres');
select tests.expect_error($$insert into public.tournaments (name, sport, starts_on, ends_on, venue, city) values ('Anon', 'padel', '2026-11-09', '2026-11-10', 'Lieu', 'Ville')$$, 'anon : pas de création');
select tests.expect_error($$select public.create_tournament('Anon', 'padel', null, '2026-11-09', '2026-11-10', 'Lieu', 'Ville', 'public', array['C'], '08:00', '20:00')$$, 'anon : pas de RPC');
reset role;

-- Équipes masquées → invisibles même publiées ; tournoi repassé en brouillon → plus rien.
update public.draws set teams_public = false where id = current_setting('tests.p500')::uuid;
set role anon;
select tests.expect_count($$select * from public.teams$$, 0, 'anon : équipes masquées');
reset role;
update public.draws set teams_public = true where id = current_setting('tests.p500')::uuid;
update public.tournaments set status = 'draft' where id = current_setting('tests.padel')::uuid;
set role anon;
select tests.expect_count($$select * from public.teams$$, 0, 'anon : brouillon → équipes invisibles');
select tests.expect_count($$select * from public.draws$$, 0, 'anon : brouillon → tableaux invisibles');
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.padel')::uuid;

-- ============ Autre utilisateur après publication ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
select tests.expect_count($$select * from public.tournaments$$, 1, 'autre : tournoi public publié visible, privé non');
select tests.expect_count($$select * from public.teams$$, 4, 'autre : équipes publiques seulement');
reset role;

-- ============ Arbitre : lecture seule ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', false);
select tests.expect_count($$select * from public.teams$$, 5, 'arbitre : voit toutes les équipes de son tournoi');
select tests.expect_count($$select * from public.tournament_members$$, 3, 'arbitre : voit l''équipe d''organisation');
update public.teams set name = 'Modifié' where true;
update public.courts set name = 'Modifié' where true;
delete from public.draws where true;
select tests.expect_error(format($$select public.save_team(%L, null, null, null, '[{"full_name":"A B","seed":1},{"full_name":"C D","seed":1}]')$$, current_setting('tests.p500')),
  'arbitre : pas d''ajout');
select tests.expect_error(format($$select public.update_tournament(%L, 'X Y Z', null, '2026-11-09', '2026-11-23', 'Lieu', 'Ville', 'public', '[{"name":"X"}]', '[]')$$, current_setting('tests.padel')),
  'arbitre : pas de paramètres', 'Vous ne pouvez pas');
reset role;
select tests.expect_count($$select * from public.teams where name = 'Modifié'$$, 0, 'arbitre : équipes intactes');
select tests.expect_count($$select * from public.courts where name = 'Modifié'$$, 0, 'arbitre : terrains intacts');
select tests.expect_count($$select * from public.draws$$, 3, 'arbitre : tableaux intacts');

-- ============ Co-organisateur : écriture ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000d', false);
select public.save_team(current_setting('tests.p500')::uuid, null, null, null, '[{"full_name":"Fabio Dias","seed":1530},{"full_name":"Andres Lekhal","seed":1688}]');
delete from public.teams where id = current_setting('tests.team4')::uuid;
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.p500')), 4, 'co-organisateur : ajout et suppression');
-- RLS filtre en silence : ces suppressions ne touchent aucune ligne.
delete from public.tournament_members where role = 'referee';
delete from public.tournaments where true;
reset role;
select tests.expect_count($$select * from public.tournaments$$, 2, 'co-organisateur : ne supprime pas le tournoi');
select tests.expect_count($$select * from public.tournament_members where role = 'referee'$$, 1, 'arbitre toujours membre');

-- ============ Suppression par l'organisateur (cascade) ============
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);
delete from public.tournaments where id = current_setting('tests.prive')::uuid;
reset role;
select tests.expect_count($$select * from public.draws where tournament_id = current_setting('tests.prive')::uuid$$, 0, 'cascade des tableaux');
select tests.expect_count($$select * from public.teams t where not exists (select 1 from public.draws d where d.id = t.draw_id)$$, 0, 'cascade des équipes');

select 'LOT1 : tous les tests passent' as resultat;
