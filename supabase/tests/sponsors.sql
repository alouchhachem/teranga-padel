-- Tests des sponsors du tournoi : droits (organisateur, co-organisateur avec compte ou entré par lien ; refus pour
-- l'arbitre, un autre compte, un visiteur), nom / lien / limite de 12, logo (dépôt réservé, chemin du tournoi,
-- fichier existant, ancien chemin renvoyé), sponsor principal unique, ordre, terrains sponsorisés (même tournoi,
-- nom affiché `court_label`, sponsor supprimé → terrain sans sponsor), « Où les afficher » et écran
-- « Partenaires », lectures publiques (page, écran), texte des notifications d'appel, sponsors des e-mails,
-- duplication, tâche de nuit (fichiers sans référence) et suppression du tournoi.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/sponsors.sql
-- Chaque échec lève une erreur ; « SPONSORS : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Europe/Paris';

-- pg_net simulé (appels).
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

create function tests.put(p_name text) returns text
language sql as $$ insert into storage.objects (bucket_id, name) values ('tournament-media', p_name) returning name $$;
create function tests.sponsor(p_tournament text, p_name text) returns uuid
language sql security definer as $$ select id from public.tournament_sponsors where tournament_id = p_tournament::uuid and name = p_name $$;
create function tests.court(p_tournament text, p_name text) returns uuid
language sql security definer as $$ select id from public.courts where tournament_id = p_tournament::uuid and name = p_name $$;
create function tests.order(p_tournament text) returns text
language sql security definer as $$
  select string_agg(name || case when is_main then '*' else '' end, ',' order by position) from public.tournament_sponsors where tournament_id = p_tournament::uuid
$$;
create function tests.team(d text, n integer) returns uuid
language sql security definer as $$ select id from public.teams where draw_id = current_setting(d)::uuid and position = n $$;
create function tests.m(d text, n integer) returns uuid
language sql security definer as $$ select id from public.matches where draw_id = current_setting(d)::uuid and number = n $$;
grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set autre '00000000-0000-4000-8000-00000000000f'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set issa '00000000-0000-4000-8000-0000000000b1'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at) values
  (:'orga', 'orga@test.fr', '{"display_name":"Orga"}', false, now()),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Co-orga"}', false, now()),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arbitre"}', false, now()),
  (:'autre', 'autre@test.fr', '{"display_name":"Autre orga"}', false, now()),
  (:'sofia', null, '{}', true, now()),
  (:'issa', 'issa@test.fr', '{"display_name":"Issa Joueur","locale":"en"}', false, now());

-- ============ Deux tournois : le nôtre et celui d'un autre organisateur ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open des sponsors (test)', 'padel', null, current_date, current_date + 1, 'Club', 'Dakar',
  'public', array['Court 1', 'Court 2', 'Central', 'Court 4'], '09:00', '22:00')::text, false);
select tests.login(:'autre');
select set_config('tests.t2', public.create_tournament(
  'Autre tournoi', 'padel', null, current_date, current_date, 'Club', 'Lyon', 'public', array['T1'], '09:00', '18:00')::text, false);
reset role;
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', null, false, now()),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee', null, false, now()),
  (current_setting('tests.t')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now());
set role authenticated;

-- ============ Création, modification : organisation seulement ============
select tests.login(:'orga');
select tests.expect_equal((select sponsor_display::text from public.tournaments where id = current_setting('tests.t')::uuid), '{}', 'nouveau tournoi : tout affiché par défaut');
select public.save_sponsor(current_setting('tests.t')::uuid, null, '  Teranga Sport ', 'https://teranga-sport.example');
select public.save_sponsor(current_setting('tests.t')::uuid, null, 'Café Baobab', null);
select tests.login(:'coorga');
select public.save_sponsor(current_setting('tests.t')::uuid, null, 'Garage du Lac', '');
select tests.login(:'sofia', true);
select public.save_sponsor(current_setting('tests.t')::uuid, null, 'Pharmacie du Port', 'https://pharmacie.example/accueil?ref=open#haut');
select tests.expect_equal(tests.order(current_setting('tests.t')), 'Teranga Sport,Café Baobab,Garage du Lac,Pharmacie du Port', 'ajout : nom nettoyé, à la suite, par l''organisation (lien compris)');
select tests.expect_equal((select coalesce(url, '∅') from public.tournament_sponsors where id = tests.sponsor(current_setting('tests.t'), 'Garage du Lac')), '∅', 'lien vide → aucun lien');

select tests.login(:'arbitre');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'Intrus')$$, current_setting('tests.t')), 'arbitre : pas d''ajout', 'Seuls l''organisateur');
select tests.expect_equal((select count(*)::text from public.tournament_sponsors), '4', 'arbitre (membre) : lit les sponsors');
select tests.login(:'autre');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'Intrus')$$, current_setting('tests.t')), 'autre compte : pas d''ajout', 'Seuls l''organisateur');
select tests.expect_error(format($$select public.save_sponsor(%L, %L, 'Pirate')$$, current_setting('tests.t'), tests.sponsor(current_setting('tests.t'), 'Café Baobab')), 'autre compte : pas de modification', 'Seuls l''organisateur');
select tests.expect_equal((select count(*)::text from public.tournament_sponsors), '0', 'autre compte : ne lit pas les sponsors');
select tests.expect_error(format($$insert into public.tournament_sponsors (tournament_id, name) values (%L, 'Direct')$$, current_setting('tests.t')), 'écriture directe refusée', 'permission denied');
select tests.expect_error(format($$update public.tournament_sponsors set name = 'X' where tournament_id = %L$$, current_setting('tests.t')), 'modification directe refusée', 'permission denied');
reset role;
set role anon;
select tests.login(null);
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'Visiteur')$$, current_setting('tests.t')), 'visiteur : refusé', 'permission denied');
select tests.expect_equal((select count(*)::text from public.tournament_sponsors), '0', 'visiteur : brouillon, aucun sponsor lisible');
reset role;
set role authenticated;

-- Validation
select tests.login(:'orga');
select tests.expect_error(format($$select public.save_sponsor(%L, null, '   ')$$, current_setting('tests.t')), 'nom vide refusé', 'Nom du sponsor');
select tests.expect_error(format($$select public.save_sponsor(%L, null, %L)$$, current_setting('tests.t'), repeat('x', 61)), 'nom trop long refusé', 'Nom du sponsor');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'A', 'http://exemple.fr')$$, current_setting('tests.t')), 'lien http refusé', 'tournament_sponsors_url_check');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'A', 'javascript:alert(1)')$$, current_setting('tests.t')), 'lien javascript refusé', 'tournament_sponsors_url_check');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'A', 'https://exemple .fr')$$, current_setting('tests.t')), 'lien avec espace refusé', 'tournament_sponsors_url_check');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'A', %L)$$, current_setting('tests.t'), 'https://exemple.fr/' || repeat('a', 300)), 'lien trop long refusé', 'tournament_sponsors_url_check');
select public.save_sponsor(current_setting('tests.t')::uuid, tests.sponsor(current_setting('tests.t'), 'Café Baobab'), 'Café Baobab', 'https://cafe-baobab.example');
select tests.expect_equal((select url from public.tournament_sponsors where name = 'Café Baobab'), 'https://cafe-baobab.example', 'modification du lien');
select tests.expect_error(format($$select public.save_sponsor(%L, %L, 'Mauvais tournoi')$$, current_setting('tests.t2'), tests.sponsor(current_setting('tests.t'), 'Café Baobab')), 'sponsor d''un autre tournoi (droits)', 'Seuls l''organisateur');

-- Limite de 12
select public.save_sponsor(current_setting('tests.t')::uuid, null, 'Sponsor ' || n) from generate_series(5, 12) n;
select tests.expect_equal((select count(*)::text from public.tournament_sponsors where tournament_id = current_setting('tests.t')::uuid), '12', '12 sponsors');
select tests.expect_error(format($$select public.save_sponsor(%L, null, 'Treizième')$$, current_setting('tests.t')), '13e sponsor refusé', 'Douze sponsors');
select public.delete_sponsor(tests.sponsor(current_setting('tests.t'), 'Sponsor ' || n)) from generate_series(6, 12) n;

-- ============ Logo : dépôt réservé, chemin du tournoi, fichier existant ============
select set_config('tests.logo1', current_setting('tests.t') || '/sponsor-aaaaaaaa1.png', false);
select set_config('tests.logo2', current_setting('tests.t') || '/sponsor-bbbbbbbb2.png', false);
select tests.login(:'orga');
select tests.expect_equal(tests.put(current_setting('tests.logo1')), current_setting('tests.logo1'), 'organisateur : dépose un logo de sponsor');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/sponsor-aaaaaaaa9.svg'), 'SVG refusé (converti en PNG sur l''appareil)', 'row-level security');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t2') || '/sponsor-aaaaaaaa9.png'), 'dossier d''un autre tournoi refusé', 'row-level security');
select tests.login(:'sofia', true);
select tests.expect_equal(tests.put(current_setting('tests.logo2')), current_setting('tests.logo2'), 'co-organisateur par lien : dépose');
select tests.login(:'arbitre');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/sponsor-cccccccc3.png'), 'arbitre : dépôt refusé', 'row-level security');
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L, 400, 200)$$, tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), current_setting('tests.logo1')),
  'arbitre : n''enregistre pas le logo', 'Seuls l''organisateur');

select tests.login(:'orga');
select tests.expect_equal(coalesce(public.set_sponsor_logo(tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), current_setting('tests.logo1'), 512, 256), '∅'), '∅', 'premier logo : pas d''ancien fichier');
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L)$$, tests.sponsor(current_setting('tests.t'), 'Café Baobab'), current_setting('tests.logo2')), 'dimensions obligatoires', 'Dimensions');
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L, 10, 10)$$, tests.sponsor(current_setting('tests.t'), 'Café Baobab'), current_setting('tests.t') || '/sponsor-zzzzzzzz9.png'), 'fichier absent refusé', 'Image introuvable');
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L, 10, 10)$$, tests.sponsor(current_setting('tests.t'), 'Café Baobab'), current_setting('tests.t2') || '/sponsor-zzzzzzzz9.png'), 'chemin d''un autre tournoi refusé', 'Image d''un autre tournoi');
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L, 10, 10)$$, tests.sponsor(current_setting('tests.t'), 'Café Baobab'), current_setting('tests.t') || '/logo-aaaaaaaa1.png'), 'chemin de logo du tournoi refusé', 'Image introuvable');
select tests.expect_equal(public.set_sponsor_logo(tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), current_setting('tests.logo2'), 300, 300), current_setting('tests.logo1'), 'remplacement : ancien chemin renvoyé');
select tests.expect_equal((select logo_path || ' ' || logo_width || 'x' || logo_height from public.tournament_sponsors where name = 'Teranga Sport'), current_setting('tests.logo2') || ' 300x300', 'logo et dimensions enregistrés');
select tests.expect_equal(public.set_sponsor_logo(tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), null), current_setting('tests.logo2'), 'retrait du logo : chemin renvoyé');
select tests.expect_equal((select coalesce(logo_path, '∅') || coalesce(logo_width::text, '∅') from public.tournament_sponsors where name = 'Teranga Sport'), '∅∅', 'logo retiré');
select public.set_sponsor_logo(tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), current_setting('tests.logo2'), 300, 300);

-- ============ Sponsor principal et ordre ============
select public.set_main_sponsor(current_setting('tests.t')::uuid, tests.sponsor(current_setting('tests.t'), 'Teranga Sport'));
select public.set_main_sponsor(current_setting('tests.t')::uuid, tests.sponsor(current_setting('tests.t'), 'Café Baobab'));
select tests.expect_equal(tests.order(current_setting('tests.t')), 'Teranga Sport,Café Baobab*,Garage du Lac,Pharmacie du Port,Sponsor 5', 'un seul sponsor principal');
select public.set_main_sponsor(current_setting('tests.t')::uuid, tests.sponsor(current_setting('tests.t'), 'Teranga Sport'));
select tests.expect_error(format($$select public.set_main_sponsor(%L, %L)$$, current_setting('tests.t2'), tests.sponsor(current_setting('tests.t'), 'Café Baobab')), 'principal : autre tournoi (droits)', 'Seuls l''organisateur');
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.set_main_sponsor(%L, null)$$, current_setting('tests.t')), 'arbitre : pas de principal', 'Seuls l''organisateur');
select tests.login(:'orga');
select public.reorder_sponsors(current_setting('tests.t')::uuid, array[
  tests.sponsor(current_setting('tests.t'), 'Sponsor 5'), tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), tests.sponsor(current_setting('tests.t'), 'Café Baobab'),
  tests.sponsor(current_setting('tests.t'), 'Garage du Lac'), tests.sponsor(current_setting('tests.t'), 'Pharmacie du Port')]);
select tests.expect_equal(tests.order(current_setting('tests.t')), 'Sponsor 5,Teranga Sport*,Café Baobab,Garage du Lac,Pharmacie du Port', 'nouvel ordre');
select tests.expect_error(format($$select public.reorder_sponsors(%L, array[%L]::uuid[])$$, current_setting('tests.t'), tests.sponsor(current_setting('tests.t'), 'Sponsor 5')), 'ordre incomplet refusé', 'Ordre des sponsors');
select tests.expect_error(format($$select public.reorder_sponsors(%L, array[%L, %L, %L, %L, %L]::uuid[])$$, current_setting('tests.t'),
  tests.sponsor(current_setting('tests.t'), 'Sponsor 5'), tests.sponsor(current_setting('tests.t'), 'Sponsor 5'), tests.sponsor(current_setting('tests.t'), 'Café Baobab'),
  tests.sponsor(current_setting('tests.t'), 'Garage du Lac'), tests.sponsor(current_setting('tests.t'), 'Pharmacie du Port')), 'doublon refusé', 'Ordre des sponsors');
select public.delete_sponsor(tests.sponsor(current_setting('tests.t'), 'Sponsor 5'));

-- ============ Terrains sponsorisés ============
select tests.expect_equal(public.court_label('Court 1', 'Teranga Sport'), 'Court Teranga Sport', 'libellé : mot + numéro');
select tests.expect_equal(public.court_label('Pista  12', 'Café Baobab'), 'Pista Café Baobab', 'libellé : autre langue, espaces');
select tests.expect_equal(public.court_label('Central', 'Teranga Sport'), 'Central · Teranga Sport', 'libellé : autre nom');
select tests.expect_equal(public.court_label('Court 1', 'Teranga Sport', true), 'Court 1 · Teranga Sport', 'libellé : sponsor sur plusieurs terrains');
select tests.expect_equal(public.court_label('Court 1', null), 'Court 1', 'libellé : sans sponsor');
select tests.expect_equal(public.court_label('Court 1 bis', 'X'), 'Court 1 bis · X', 'libellé : nom libre');

select public.set_court_sponsor(tests.court(current_setting('tests.t'), 'Court 1'), tests.sponsor(current_setting('tests.t'), 'Teranga Sport'));
select public.set_court_sponsor(tests.court(current_setting('tests.t'), 'Central'), tests.sponsor(current_setting('tests.t'), 'Garage du Lac'));
select tests.expect_error(format($$select public.set_court_sponsor(%L, %L)$$, tests.court(current_setting('tests.t2'), 'T1'), tests.sponsor(current_setting('tests.t'), 'Teranga Sport')), 'terrain d''un autre tournoi (droits)', 'Seuls l''organisateur');
select tests.login(:'autre');
select tests.expect_error(format($$select public.set_court_sponsor(%L, null)$$, tests.court(current_setting('tests.t'), 'Court 1')), 'autre compte : terrain refusé', 'Seuls l''organisateur');
select tests.expect_error(format($$select public.set_court_sponsor(%L, %L)$$, tests.court(current_setting('tests.t2'), 'T1'), tests.sponsor(current_setting('tests.t'), 'Teranga Sport')), 'sponsor d''un autre tournoi refusé', 'Sponsor introuvable');
select tests.expect_error(format($$update public.courts set sponsor_id = %L where id = %L$$, tests.sponsor(current_setting('tests.t'), 'Teranga Sport'), tests.court(current_setting('tests.t2'), 'T1')),
  'écriture directe : sponsor d''un autre tournoi refusé', 'courts_sponsor_fkey');
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.set_court_sponsor(%L, null)$$, tests.court(current_setting('tests.t'), 'Court 1')), 'arbitre : terrain refusé', 'Seuls l''organisateur');
select tests.login(:'orga');
reset role;
select tests.expect_equal(public.court_display_name(tests.court(current_setting('tests.t'), 'Court 1')), 'Court Teranga Sport', 'Court 1 → Court Teranga Sport');
select tests.expect_equal(public.court_display_name(tests.court(current_setting('tests.t'), 'Central')), 'Central · Garage du Lac', 'Central → Central · Garage du Lac');
select tests.expect_equal(public.court_display_name(tests.court(current_setting('tests.t'), 'Court 2')), 'Court 2', 'Court 2 sans sponsor');
set role authenticated;
select tests.expect_error(format('select public.court_display_name(%L)', tests.court(current_setting('tests.t'), 'Court 1')), 'court_display_name non exposée', 'permission denied');
-- Modifier le tournoi (terrains) garde le sponsor des terrains conservés.
select public.update_tournament(current_setting('tests.t')::uuid, 'Open des sponsors (test)', null, current_date, current_date + 1, 'Club', 'Dakar', 'public',
  (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by position) from public.courts where tournament_id = current_setting('tests.t')::uuid and name <> 'Court 4'),
  (select jsonb_agg(jsonb_build_object('day', day, 'first_match_at', first_match_at, 'last_match_at', last_match_at)) from public.tournament_days where tournament_id = current_setting('tests.t')::uuid));
select tests.expect_equal((select string_agg(name || ':' || coalesce(sponsor_id::text, '-'), ',' order by position) from public.courts where tournament_id = current_setting('tests.t')::uuid),
  'Court 1:' || tests.sponsor(current_setting('tests.t'), 'Teranga Sport') || ',Court 2:-,Central:' || tests.sponsor(current_setting('tests.t'), 'Garage du Lac'), 'terrains modifiés : sponsors gardés');

-- ============ Où les afficher et écran « Partenaires » ============
select public.set_sponsor_display(current_setting('tests.t')::uuid, '{"band": false, "emails": true}', false);
select tests.expect_equal((select sponsor_display::text || ' ' || (display_settings -> 'screens')::text from public.tournaments where id = current_setting('tests.t')::uuid),
  '{"band": false, "emails": true} {"partners": false}', 'options et écran Partenaires (réglages par défaut gardés)');
reset role;
update public.tournaments set display_settings = '{"screens": {"courts": true, "standings": false}, "theme": "craie"}' where id = current_setting('tests.t')::uuid;
set role authenticated;
select public.set_sponsor_display(current_setting('tests.t')::uuid, '{}', true);
select tests.expect_equal((select display_settings::text from public.tournaments where id = current_setting('tests.t')::uuid),
  '{"theme": "craie", "screens": {"courts": true, "partners": true, "standings": false}}', 'écran Partenaires ajouté aux réglages de l''affichage');
select tests.expect_error(format($$select public.set_sponsor_display(%L, '{"inconnu": true}', true)$$, current_setting('tests.t')), 'option inconnue refusée', 'invalides');
select tests.expect_error(format($$select public.set_sponsor_display(%L, '{"band": "oui"}', true)$$, current_setting('tests.t')), 'valeur non booléenne refusée', 'invalides');
select tests.expect_error(format($$update public.tournaments set sponsor_display = '{"x": 1}' where id = %L$$, current_setting('tests.t')), 'contrainte de forme', 'tournaments_sponsor_display_check');
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.set_sponsor_display(%L, '{}', true)$$, current_setting('tests.t')), 'arbitre : réglages refusés', 'Seuls l''organisateur');

-- ============ Lectures publiques ============
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.login(null);
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);
reset role;
set role anon;
select tests.expect_equal((select string_agg((s ->> 'name') || case when (s ->> 'is_main')::boolean then '*' else '' end, ',' order by (s ->> 'position')::int)
  from jsonb_array_elements(public.get_public_tournament(current_setting('tests.slug')) -> 'tournament' -> 'sponsors') s),
  'Teranga Sport*,Café Baobab,Garage du Lac,Pharmacie du Port', 'page publique : sponsors dans l''ordre');
select tests.expect_equal((select s ->> 'logo_path' from jsonb_array_elements(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'sponsors') s where s ->> 'name' = 'Teranga Sport'),
  current_setting('tests.logo2'), 'écran : logo du sponsor');
select tests.expect_equal((select c ->> 'sponsor_id' from jsonb_array_elements(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'courts') c where c ->> 'name' = 'Court 1'),
  tests.sponsor(current_setting('tests.t'), 'Teranga Sport')::text, 'écran : sponsor du terrain');
select tests.expect_equal((public.get_public_tournament(current_setting('tests.slug')) -> 'tournament' -> 'sponsor_display')::text, '{}', 'page publique : options');
select tests.expect_equal((select count(*)::text from public.tournament_sponsors), '4', 'visiteur : sponsors d''un tournoi publié et public lisibles (visuels)');
reset role;

-- ============ Appel des équipes : « Court Teranga Sport » dans le texte ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P500 Hommes', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5, 'golden_point', false),
  '{"poules":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"},
    "r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select public.save_team(current_setting('tests.d')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', p[1], 'seed', null), jsonb_build_object('full_name', p[2], 'seed', null)))
from (values (array['Issa', 'Zein']), (array['Sagne', 'Diene'])) v (p);
select public.save_draw_generation(current_setting('tests.d')::uuid,
  jsonb_build_array(jsonb_build_array(tests.team('tests.d', 1), tests.team('tests.d', 2))),
  jsonb_build_array(jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', tests.team('tests.d', 1), 'team_b', tests.team('tests.d', 2)),
    jsonb_build_object('number', 2, 'phase', 'r2', 'bracket', 'main', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb)));
reset role;
update public.teams set registered_by = :'issa' where id = tests.team('tests.d', 1);
update public.profiles set locale = 'en' where id = :'issa';
update public.matches set court_id = tests.court(current_setting('tests.t'), 'Court 1'), starts_at = date_trunc('minute', now()) + interval '30 minutes'
where id = tests.m('tests.d', 1);
set role authenticated;
select tests.login(:'orga');
select public.call_match(tests.m('tests.d', 1));
reset role;
select tests.expect_equal((select title from public.notification_deliveries where team_id = tests.team('tests.d', 1)), '📣 You''re up! Court Teranga Sport', 'notification (anglais) : terrain sponsorisé');

-- ============ E-mails : sponsors si l'option est active ============
select tests.expect_equal((select string_agg(s ->> 'name', ',') from jsonb_array_elements(private.email_sponsors(current_setting('tests.t')::uuid)) s),
  'Teranga Sport,Café Baobab,Garage du Lac,Pharmacie du Port', 'e-mails : principal d''abord');
update public.notification_deliveries set channel = 'email', status = 'pending', email_secret = '11111111-1111-4111-8111-111111111111' where team_id = tests.team('tests.d', 1);
select tests.expect_equal((select string_agg((e ->> 'name') || ':' || coalesce(e ->> 'logo', '-'), ',')
  from jsonb_array_elements(public.take_notification_emails(array['11111111-1111-4111-8111-111111111111'::uuid])) x, jsonb_array_elements(x -> 'sponsors') e),
  'Teranga Sport:' || current_setting('tests.logo2') || ',Café Baobab:-,Garage du Lac:-,Pharmacie du Port:-', 'e-mail de secours : sponsors et logo');
update public.tournaments set sponsor_display = '{"emails": false}' where id = current_setting('tests.t')::uuid;
select tests.expect_equal(private.email_sponsors(current_setting('tests.t')::uuid)::text, '[]', 'option désactivée : aucun sponsor dans les e-mails');
update public.tournaments set sponsor_display = '{}' where id = current_setting('tests.t')::uuid;

-- ============ Suppression d'un sponsor : terrain libéré, chemin du logo renvoyé ============
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(coalesce(public.delete_sponsor(tests.sponsor(current_setting('tests.t'), 'Garage du Lac')), '∅'), '∅', 'sponsor sans logo supprimé');
select tests.expect_equal((select coalesce(sponsor_id::text, '∅') from public.courts where id = tests.court(current_setting('tests.t'), 'Central')), '∅', 'terrain sans sponsor');
reset role;

-- ============ Duplication : sponsors recopiés, terrains remappés, logos à recopier par l'app ============
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.copy', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open des sponsors 2027', current_date + 364, false)::text, false);
select tests.expect_equal(tests.order(current_setting('tests.copy')), 'Teranga Sport*,Café Baobab,Pharmacie du Port', 'copie : sponsors, ordre, principal');
select tests.expect_equal((select count(*)::text from public.tournament_sponsors where tournament_id = current_setting('tests.copy')::uuid and logo_path is not null), '0', 'copie : sans logo (fichiers recopiés ensuite)');
select tests.expect_equal((select string_agg(c.name || ':' || coalesce(s.name, '-'), ',' order by c.position) from public.courts c left join public.tournament_sponsors s on s.id = c.sponsor_id where c.tournament_id = current_setting('tests.copy')::uuid),
  'Court 1:Teranga Sport,Court 2:-,Central:-', 'copie : terrains sponsorisés par les sponsors de la copie');
select tests.expect_equal((select string_agg(distinct s.tournament_id::text, ',') from public.courts c join public.tournament_sponsors s on s.id = c.sponsor_id where c.tournament_id = current_setting('tests.copy')::uuid),
  current_setting('tests.copy'), 'copie : jamais un sponsor de la source');
select set_config('tests.copylogo', current_setting('tests.copy') || '/sponsor-dddddddd4.png', false);
select tests.put(current_setting('tests.copylogo'));
select public.set_sponsor_logo(tests.sponsor(current_setting('tests.copy'), 'Teranga Sport'), current_setting('tests.copylogo'), 300, 300);
select tests.expect_error(format($$select public.set_sponsor_logo(%L, %L, 300, 300)$$, tests.sponsor(current_setting('tests.copy'), 'Café Baobab'), current_setting('tests.logo2')),
  'copie : jamais le fichier de la source', 'Image d''un autre tournoi');

-- ============ Nuit : fichiers sans référence (après un jour) ============
reset role;
insert into storage.objects (bucket_id, name, created_at) values
  ('tournament-media', current_setting('tests.t') || '/sponsor-eeeeeeee5.png', now() - interval '2 days'),
  ('tournament-media', current_setting('tests.t') || '/sponsor-ffffffff6.png', now());
update storage.objects set created_at = now() - interval '2 days' where name in (current_setting('tests.logo1'), current_setting('tests.logo2'));
select tests.expect_equal((select string_agg(f, ',' order by f) from jsonb_array_elements_text(
  public.gallery_cleanup_files((select secret from private.gallery_cleanup)) -> 'media') f),
  current_setting('tests.logo1') || ',' || current_setting('tests.t') || '/sponsor-eeeeeeee5.png', 'nuit : logos sans référence de plus d''un jour (pas le logo utilisé, pas l''envoi en cours)');

-- ============ Suppression du tournoi : sponsors supprimés ============
delete from public.tournaments where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select count(*)::text from public.tournament_sponsors where tournament_id = current_setting('tests.t')::uuid), '0', 'tournoi supprimé : sponsors supprimés');
select tests.expect_equal((select count(*)::text from jsonb_array_elements_text(public.gallery_cleanup_files((select secret from private.gallery_cleanup)) -> 'media') f
  where f like current_setting('tests.t') || '/%'), '4', 'tournoi supprimé : tous ses fichiers rendus à la tâche de nuit');

select 'SPONSORS : tous les tests passent' as resultat;
