-- Tests du logo et de l'affiche du tournoi : bucket public `tournament-media` (types, taille), dépôt / liste /
-- suppression réservés à l'organisation du tournoi (organisateur, co-organisateur avec compte ou entré par lien),
-- refus pour l'arbitre, un autre compte, un compte anonyme sans accès et un visiteur ; chemins `<tournoi>/logo-…`
-- et `<tournoi>/poster-…` seulement ; références (`tournaments.media`) vérifiées (forme, tournoi, fichier
-- existant) ; lecture publique (page, écran, arrivée par lien) ; tournoi brouillon ; duplication et création
-- sans image.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/logo_affiche.sql
-- Chaque échec lève une erreur ; « LOGO ET AFFICHE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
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

create function tests.login(p_user text, p_anon boolean default false) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
  perform set_config('request.jwt.claims', case when p_user is null then '' else jsonb_build_object('sub', p_user, 'is_anonymous', p_anon)::text end, false);
end;
$$;

-- Dépose un fichier (comme l'API Storage, sous la RLS du rôle courant) ; renvoie son chemin.
create function tests.put(p_name text) returns text
language sql as $$ insert into storage.objects (bucket_id, name) values ('tournament-media', p_name) returning name $$;
-- Fichiers du bucket visibles par le rôle courant / tous (sans RLS).
create function tests.visible_files() returns integer
language sql as $$ select count(*)::int from storage.objects where bucket_id = 'tournament-media' $$;
create function tests.all_files() returns integer
language sql security definer as $$ select count(*)::int from storage.objects where bucket_id = 'tournament-media' $$;
create function tests.link(p jsonb, p_role text, p_key text default 'code') returns text
language sql as $$ select l ->> p_key from jsonb_array_elements(p -> 'links') l where l ->> 'role' = p_role $$;

grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set autre '00000000-0000-4000-8000-00000000000f'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set intrus '00000000-0000-4000-8000-0000000000a2'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at) values
  (:'orga', 'orga@test.fr', '{"display_name":"Orga"}', false, now()),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Co-orga"}', false, now()),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arbitre"}', false, now()),
  (:'autre', 'autre@test.fr', '{"display_name":"Autre orga"}', false, now()),
  (:'sofia', null, '{}', true, now()),
  (:'intrus', null, '{}', true, now());

-- ============ Bucket ============
select tests.expect_equal((select public::text || '/' || file_size_limit || '/' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'tournament-media'),
  'true/5242880/image/png,image/jpeg,image/webp', 'bucket public en lecture, 5 Mo, PNG / JPEG / WebP');

-- ============ Deux tournois : le nôtre (brouillon) et celui d'un autre organisateur ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open du Lac (test)', 'padel', null, current_date, current_date + 1, 'Club', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
select tests.login(:'autre');
select set_config('tests.t2', public.create_tournament(
  'Autre tournoi', 'padel', null, current_date, current_date, 'Club', 'Lyon', 'public', array['T1'], '09:00', '18:00')::text, false);
reset role;
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer'),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee');
set role authenticated;
select tests.login(:'orga');

select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);
select set_config('tests.logo1', current_setting('tests.t') || '/logo-aaaaaaaa1.png', false);
select set_config('tests.logo2', current_setting('tests.t') || '/logo-bbbbbbbb2.webp', false);
select set_config('tests.poster1', current_setting('tests.t') || '/poster-cccccccc3.jpg', false);
select tests.expect_equal((select media::text from public.tournaments where id = current_setting('tests.t')::uuid), '{}', 'nouveau tournoi : sans image');

-- ============ Dépôt : l'organisation seulement, chemins du tournoi seulement ============
select tests.login(:'orga');
select tests.expect_equal(tests.put(current_setting('tests.logo1')), current_setting('tests.logo1'), 'organisateur : dépose le logo');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/photo.png'), 'nom libre refusé', 'row-level security');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/logo-aaaaaaaa9.gif'), 'extension refusée', 'row-level security');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/sous/logo-aaaaaaaa9.png'), 'sous-dossier refusé', 'row-level security');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t2') || '/logo-aaaaaaaa9.png'), 'dossier d''un autre tournoi refusé', 'row-level security');
select tests.expect_error($$select tests.put('pas-un-uuid/logo-aaaaaaaa9.png')$$, 'dossier invalide refusé', 'row-level security');

select tests.login(:'coorga');
select tests.expect_equal(tests.put(current_setting('tests.logo2')), current_setting('tests.logo2'), 'co-organisateur : dépose');

select tests.login(:'arbitre');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/logo-dddddddd4.png'), 'arbitre : dépôt refusé', 'row-level security');
select tests.expect_equal(tests.visible_files()::text, '0', 'arbitre : ne liste pas les fichiers');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t'), current_setting('tests.logo1')),
  'arbitre : n''enregistre pas le logo', 'Seuls l''organisateur');

select tests.login(:'autre');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/logo-dddddddd4.png'), 'autre compte : dépôt refusé', 'row-level security');
select tests.expect_equal(tests.visible_files()::text, '0', 'autre compte : ne liste pas les fichiers');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t'), current_setting('tests.logo1')),
  'autre compte : n''enregistre pas le logo', 'Seuls l''organisateur');
-- Un autre organisateur ne peut pas citer nos fichiers dans son tournoi.
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t2'), current_setting('tests.logo1')),
  'logo d''un autre tournoi refusé', 'autre tournoi');
select tests.expect_error(format($$update public.tournaments set media = jsonb_build_object('logo', %L) where id = %L$$, current_setting('tests.logo1'), current_setting('tests.t2')),
  'mise à jour directe : logo d''un autre tournoi refusé', 'autre tournoi');
-- Suppression silencieusement ignorée par la RLS (comme l'API Storage) : le fichier reste.
delete from storage.objects where bucket_id = 'tournament-media' and name = current_setting('tests.logo1');
select tests.expect_equal(tests.all_files()::text, '2', 'autre compte : ne supprime rien');

set role anon;
select tests.login(null);
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/logo-dddddddd4.png'), 'visiteur : dépôt refusé', 'row-level security');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', null)$$, current_setting('tests.t')), 'visiteur : pas d''enregistrement', 'permission denied');

-- Compte anonyme sans accès : rien.
set role authenticated;
select tests.login(:'intrus', true);
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/logo-dddddddd4.png'), 'anonyme sans lien : dépôt refusé', 'row-level security');
delete from storage.objects where bucket_id = 'tournament-media';
select tests.expect_equal(tests.all_files()::text, '2', 'anonyme sans lien : ne supprime rien');

-- Co-organisateur entré par lien (session anonyme, code à 4 chiffres) : comme un co-organisateur.
select tests.login(:'orga');
select set_config('tests.links', public.get_team_links(current_setting('tests.t')::uuid)::text, false);
select tests.login(:'sofia', true);
select tests.expect_equal(public.join_tournament_by_link(tests.link(current_setting('tests.links')::jsonb, 'co_organizer'), 'Sofia',
  tests.link(current_setting('tests.links')::jsonb, 'co_organizer', 'pin')) ->> 'role', 'co_organizer', 'Sofia entre comme co-organisatrice');
select tests.expect_equal(tests.put(current_setting('tests.poster1')), current_setting('tests.poster1'), 'co-organisatrice par lien : dépose l''affiche');
select tests.expect_equal(tests.visible_files()::text, '3', 'co-organisatrice par lien : liste les fichiers du tournoi');

-- ============ Références ============
select tests.login(:'orga');
select tests.expect_equal(coalesce(public.set_tournament_media(current_setting('tests.t')::uuid, 'logo', current_setting('tests.logo1')), 'aucun'), 'aucun', 'logo enregistré (pas d''ancien)');
select tests.expect_equal((select media ->> 'logo' from public.tournaments where id = current_setting('tests.t')::uuid), current_setting('tests.logo1'), 'logo référencé');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t'), current_setting('tests.t') || '/logo-eeeeeeee5.png'),
  'fichier absent refusé', 'introuvable');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t'), current_setting('tests.t') || '/photo.png'),
  'chemin invalide refusé', 'tournaments_media_check');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'logo', %L)$$, current_setting('tests.t'), current_setting('tests.poster1')),
  'affiche comme logo refusée', 'tournaments_media_check');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'banniere', %L)$$, current_setting('tests.t'), current_setting('tests.logo1')),
  'type d''image inconnu', 'Image inconnue');
select tests.expect_error(format($$select public.set_tournament_media(%L, 'poster', %L)$$, current_setting('tests.t'), current_setting('tests.poster1')),
  'affiche sans dimensions refusée', 'Dimensions');
select tests.expect_error(format($$update public.tournaments set media = '{"logo": 3}' where id = %L$$, current_setting('tests.t')), 'forme invalide refusée', 'tournaments_media_check');
select tests.expect_error(format($$update public.tournaments set media = jsonb_build_object('poster', jsonb_build_object('path', %L, 'width', 0, 'height', 10)) where id = %L$$,
  current_setting('tests.poster1'), current_setting('tests.t')), 'dimensions invalides refusées', 'tournaments_media_check');

-- Remplacement : l'ancien chemin est renvoyé, l'app le supprime.
select tests.login(:'coorga');
select tests.expect_equal(public.set_tournament_media(current_setting('tests.t')::uuid, 'logo', current_setting('tests.logo2')), current_setting('tests.logo1'), 'remplacement : ancien chemin renvoyé');
delete from storage.objects where bucket_id = 'tournament-media' and name = current_setting('tests.logo1');
select tests.expect_equal(tests.all_files()::text, '2', 'co-organisateur : supprime l''ancien logo');
select tests.login(:'sofia', true);
select tests.expect_equal(coalesce(public.set_tournament_media(current_setting('tests.t')::uuid, 'poster', current_setting('tests.poster1'), 1414, 2000), 'aucun'), 'aucun', 'co-organisatrice par lien : affiche enregistrée');
select tests.expect_equal((select (media -> 'poster')::text from public.tournaments where id = current_setting('tests.t')::uuid),
  jsonb_build_object('path', current_setting('tests.poster1'), 'width', 1414, 'height', 2000)::text, 'affiche : chemin et dimensions');

-- ============ Lecture publique ============
-- Brouillon : rien n'est référencé publiquement.
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_public_tournament(current_setting('tests.slug'))::text,
  '{"published": false}', 'brouillon : page sans image');
select tests.expect_equal(public.get_display_board(current_setting('tests.slug'))::text,
  '{"published": false}', 'brouillon : écran sans image');
select tests.expect_equal(tests.visible_files()::text, '0', 'visiteur : ne liste pas les fichiers (adresse publique seulement)');
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.get_public_tournament(current_setting('tests.slug')) -> 'tournament' -> 'media' ->> 'logo',
  current_setting('tests.logo2'), 'aperçu de l''organisateur : logo');
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_public_tournament(current_setting('tests.slug')) -> 'tournament' -> 'media' ->> 'logo',
  current_setting('tests.logo2'), 'publié : logo sur la page publique');
select tests.expect_equal(public.get_display_board(current_setting('tests.slug')) -> 'tournament' -> 'media' -> 'poster' ->> 'width',
  '1414', 'publié : affiche sur l''écran');
select tests.expect_equal(public.get_team_link_info(tests.link(current_setting('tests.links')::jsonb, 'referee')) -> 'media' ->> 'logo',
  current_setting('tests.logo2'), 'arrivée par lien : logo');

-- ============ Retrait ============
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.set_tournament_media(current_setting('tests.t')::uuid, 'poster', null), current_setting('tests.poster1'), 'retrait : ancien chemin renvoyé');
delete from storage.objects where bucket_id = 'tournament-media' and name = current_setting('tests.poster1');
select tests.expect_equal((select media::text from public.tournaments where id = current_setting('tests.t')::uuid),
  jsonb_build_object('logo', current_setting('tests.logo2'))::text, 'retrait : seul le logo reste');
select tests.expect_equal(coalesce(public.set_tournament_media(current_setting('tests.t')::uuid, 'poster', null), 'aucun'), 'aucun', 'retrait sans affiche : rien à supprimer');

-- ============ Duplication et création : sans image ============
select set_config('tests.copie', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open du Lac 2027', current_date + 364)::text, false);
select tests.expect_equal((select media::text from public.tournaments where id = current_setting('tests.copie')::uuid), '{}', 'copie : sans référence au tournoi source');
-- La copie dépose ses propres fichiers (copie par l'API Storage) puis les enregistre.
select tests.put(current_setting('tests.copie') || '/logo-ffffffff6.webp');
select public.set_tournament_media(current_setting('tests.copie')::uuid, 'logo', current_setting('tests.copie') || '/logo-ffffffff6.webp');
select tests.expect_equal((select media ->> 'logo' from public.tournaments where id = current_setting('tests.copie')::uuid), current_setting('tests.copie') || '/logo-ffffffff6.webp', 'copie : son propre logo');
insert into public.tournaments (owner_id, name, sport, starts_on, ends_on, venue, city, visibility, media)
values (:'orga', 'Création directe', 'padel', current_date, current_date, 'Club', 'Annecy', 'public', jsonb_build_object('logo', current_setting('tests.logo2')));
select tests.expect_equal((select media::text from public.tournaments where name = 'Création directe'), '{}', 'création : références ignorées');

-- ============ Suppression des fichiers du tournoi (avant la suppression du tournoi) ============
delete from storage.objects where bucket_id = 'tournament-media' and name like current_setting('tests.t') || '/%';
select tests.expect_equal(tests.all_files()::text, '1', 'organisateur : supprime tous les fichiers du tournoi (reste la copie)');

reset role;
select 'LOGO ET AFFICHE : tous les tests passent' as resultat;
