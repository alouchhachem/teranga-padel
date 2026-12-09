-- Tests de la galerie photos : réglages (droits, forme, désactivation qui supprime les photos), ajout (équipe
-- d'organisation, tous les comptes, comptes anonymes exclus sauf membres par lien), place réservée avant le
-- dépôt du fichier, limites (300 par tournoi, 25 par personne et par heure), validation, signalements,
-- retrait, visibilité publié / privé / brouillon / en attente (page et fichiers), date d'expiration, purge de
-- nuit et fichiers sans ligne, rappels « 2 jours avant », duplication sans photos.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/galerie.sql
-- Chaque échec lève une erreur ; « GALERIE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Europe/Paris';

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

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

-- Dépôt d'un fichier (comme l'API Storage, sous la RLS du rôle courant).
create function tests.put(p_name text) returns text
language sql as $$ insert into storage.objects (bucket_id, name) values ('tournament-photos', p_name) returning name $$;
-- Réserve, dépose photo + vignette, confirme : renvoie l'id.
create function tests.add_photo(p_tournament uuid) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := public.reserve_tournament_photo(p_tournament, 2000, 1500, 480000);
  perform tests.put(p_tournament || '/' || v_id || '.jpg');
  perform tests.put(p_tournament || '/' || v_id || '-t.jpg');
  perform public.confirm_tournament_photo(v_id);
  return v_id;
end;
$$;
create function tests.visible_files() returns integer
language sql as $$ select count(*)::int from storage.objects where bucket_id = 'tournament-photos' $$;
create function tests.can_read(p_name text) returns boolean
language sql as $$ select exists (select 1 from storage.objects where bucket_id = 'tournament-photos' and name = p_name) $$;
create function tests.all_files() returns integer
language sql security definer as $$ select count(*)::int from storage.objects where bucket_id = 'tournament-photos' $$;
create function tests.gallery(p_slug text) returns jsonb
language sql as $$ select public.get_tournament_gallery(p_slug) $$;
create function tests.photo_count(p_slug text) returns integer
language sql as $$ select jsonb_array_length(coalesce(public.get_tournament_gallery(p_slug) -> 'photos', '[]')) $$;
create function tests.link(p jsonb, p_role text, p_key text default 'code') returns text
language sql as $$ select l ->> p_key from jsonb_array_elements(p -> 'links') l where l ->> 'role' = p_role $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set joueur '00000000-0000-4000-8000-0000000000b1'
\set joueuse '00000000-0000-4000-8000-0000000000b2'
\set curieux '00000000-0000-4000-8000-0000000000b3'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set intrus '00000000-0000-4000-8000-0000000000a2'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at) values
  (:'orga', 'orga@test.fr', '{"display_name":"Orga"}', false, now()),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Co-orga"}', false, now()),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arbitre"}', false, now()),
  (:'joueur', 'joueur@test.fr', '{"display_name":"Jules Joueur"}', false, now()),
  (:'joueuse', 'joueuse@test.fr', '{"display_name":"Julie Joueuse"}', false, now()),
  (:'curieux', 'curieux@test.fr', '{"display_name":"Curieux"}', false, now()),
  (:'sofia', null, '{}', true, now()),
  (:'intrus', null, '{}', true, now());

-- ============ Bucket ============
select tests.expect_equal((select public::text || '/' || file_size_limit || '/' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'tournament-photos'),
  'false/2097152/image/jpeg', 'bucket privé, 2 Mo, JPEG');

-- ============ Tournoi publié (public), du jour ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Open de la galerie (test)', 'padel', null, current_date, current_date + 1, 'Club', 'Annecy',
  'public', array['T1'], '09:00', '18:00')::text, false);
reset role;
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer'),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee');
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);
set role authenticated;

-- ============ Réglages ============
select tests.login(:'orga');
select tests.expect_equal(tests.gallery(current_setting('tests.slug'))::text, '{"enabled": false}', 'désactivée par défaut');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'désactivée : pas d''ajout', 'pas activée');
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.set_gallery_settings(%L, '{"enabled": true}')$$, current_setting('tests.t')), 'arbitre : pas de réglages', 'Seuls l''organisateur');
select tests.login(:'joueur');
select tests.expect_error(format($$select public.set_gallery_settings(%L, '{"enabled": true}')$$, current_setting('tests.t')), 'autre compte : pas de réglages', 'Seuls l''organisateur');
update public.tournaments set gallery = '{"enabled": true}' where id = current_setting('tests.t')::uuid; -- ignoré par la RLS
select tests.login(:'orga');
select tests.expect_equal((select gallery::text from public.tournaments where id = current_setting('tests.t')::uuid), '{}', 'mise à jour directe d''un autre compte : sans effet');
select tests.expect_error(format($$select public.set_gallery_settings(%L, '{"enabled": true, "retentionDays": 5}')$$, current_setting('tests.t')), 'durée invalide', 'Valeur invalide');
select tests.expect_error(format($$select public.set_gallery_settings(%L, '{"enabled": true, "contributors": "tous"}')$$, current_setting('tests.t')), 'contributeurs invalides', 'Valeur invalide');
select tests.expect_error(format($$update public.tournaments set gallery = '{"x": 1}' where id = %L$$, current_setting('tests.t')), 'forme invalide refusée', 'tournaments_gallery_check');
select tests.expect_equal(public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true}') -> 'settings' ->> 'retentionDays', '7', 'activée : 7 jours par défaut');
select tests.expect_equal((select gallery::text from public.tournaments where id = current_setting('tests.t')::uuid),
  '{"enabled": true, "moderation": true, "contributors": "team", "retentionDays": 7}', 'valeurs complétées');

-- Date de suppression : fin du tournoi + N jours.
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'until', (current_date + 1 + 7)::text, 'disponible jusqu''à la fin + 7 jours');
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true, "retentionDays": 3}');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'until', (current_date + 1 + 3)::text, '3 jours');
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true, "retentionDays": 14}');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'until', (current_date + 1 + 14)::text, '14 jours');
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true, "contributors": "team", "moderation": true, "retentionDays": 7}');

-- ============ Ajout : équipe d'organisation seulement ============
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_add', 'true', 'organisateur : peut ajouter');
select set_config('tests.p1', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) -> 'photos' -> 0 ->> 'status', 'published', 'photo de l''organisation publiée directement');
select tests.login(:'arbitre');
select set_config('tests.p2', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) -> 'photos' -> 0 ->> 'status', 'published', 'arbitre (équipe) : publiée directement');

select tests.login(:'joueur');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_add', 'false', 'joueur : ne peut pas ajouter (équipe seulement)');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'joueur refusé', 'Seule l''équipe');
-- Pas de dépôt sans place réservée, ni dans la place d'un autre.
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/' || gen_random_uuid() || '.jpg'), 'dépôt sans réservation refusé', 'row-level security');
select tests.login(:'orga');
select set_config('tests.slot', public.reserve_tournament_photo(current_setting('tests.t')::uuid, 800, 600, 90000)::text, false);
select tests.login(:'arbitre');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/' || current_setting('tests.slot') || '.jpg'), 'place d''un autre refusée', 'row-level security');
select tests.expect_error(format('select public.confirm_tournament_photo(%L)', current_setting('tests.slot')), 'confirmer la place d''un autre', 'introuvable');
select tests.login(:'orga');
select tests.expect_error(format('select public.confirm_tournament_photo(%L)', current_setting('tests.slot')), 'confirmer sans fichier', 'envoyez-la à nouveau');
select tests.expect_error(format('select tests.put(%L)', current_setting('tests.t') || '/' || current_setting('tests.slot') || '.png'), 'extension refusée', 'row-level security');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 4000, 3000, 1000)', current_setting('tests.t')), 'photo non réduite refusée', 'Photo invalide');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 2000, 1500, 3000000)', current_setting('tests.t')), 'photo trop lourde refusée', 'Photo invalide');
-- Place non confirmée : invisible pour tout le monde.
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '2', 'place en cours d''envoi : invisible');

-- ============ Tous les comptes, avec validation ============
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true, "contributors": "accounts", "moderation": true, "retentionDays": 7}');
select tests.login(:'joueur');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_add', 'true', 'tous les comptes : joueur peut ajouter');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'direct_publish', 'false', 'joueur : validation annoncée');
select set_config('tests.p3', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select p ->> 'status' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p3')),
  'pending', 'photo du joueur en attente');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '3', 'joueur : voit les publiées + la sienne en attente');
select tests.expect_equal(tests.can_read(current_setting('tests.t') || '/' || current_setting('tests.p3') || '.jpg')::text, 'true', 'joueur : lit son fichier en attente');
select tests.expect_equal(((tests.gallery(current_setting('tests.slug')) -> 'photos' -> 0 ->> 'author') is null)::text, 'true', 'joueur : ne voit pas les auteurs');

select tests.login(:'joueuse');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '2', 'autre joueuse : ne voit pas la photo en attente');
select tests.expect_equal(tests.can_read(current_setting('tests.t') || '/' || current_setting('tests.p3') || '.jpg')::text, 'false', 'autre joueuse : fichier en attente illisible');
select tests.expect_equal(tests.can_read(current_setting('tests.t') || '/' || current_setting('tests.p1') || '-t.jpg')::text, 'true', 'autre joueuse : vignette publiée lisible');
select tests.expect_error(format('select public.publish_tournament_photo(%L)', current_setting('tests.p3')), 'joueuse : ne valide pas', 'introuvable');
select tests.expect_error(format('select public.delete_tournament_photo(%L)', current_setting('tests.p1')), 'joueuse : ne retire pas la photo d''un autre', 'ne pouvez pas');
delete from storage.objects where bucket_id = 'tournament-photos' and name = current_setting('tests.t') || '/' || current_setting('tests.p1') || '.jpg';
select tests.expect_equal(tests.can_read(current_setting('tests.t') || '/' || current_setting('tests.p1') || '.jpg')::text, 'true', 'joueuse : ne supprime pas le fichier d''un autre');

set role anon;
select tests.login(null);
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '2', 'visiteur : photos publiées seulement');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_add', 'false', 'visiteur : pas d''ajout');
select tests.expect_equal(tests.visible_files()::text, '4', 'visiteur : fichiers publiés lisibles (URL signée)');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'visiteur : pas de réservation', 'permission denied');
select tests.expect_error(format('select public.report_tournament_photo(%L)', current_setting('tests.p1')), 'visiteur : pas de signalement', 'permission denied');
set role authenticated;

-- Comptes anonymes : exclus, sauf membres de l'organisation par lien.
select tests.login(:'intrus', true);
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_add', 'false', 'anonyme : pas d''ajout');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'anonyme refusé', 'Créez un compte');
select tests.login(:'orga');
select set_config('tests.links', public.get_team_links(current_setting('tests.t')::uuid)::text, false);
select tests.login(:'sofia', true);
select public.join_tournament_by_link(tests.link(current_setting('tests.links')::jsonb, 'co_organizer'), 'Sofia',
  tests.link(current_setting('tests.links')::jsonb, 'co_organizer', 'pin'));
select set_config('tests.p4', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select p ->> 'status' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p4')),
  'published', 'co-organisatrice par lien : ajoute, publiée directement');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'can_moderate', 'true', 'co-organisatrice par lien : modère');

-- ============ Modération ============
select tests.login(:'coorga');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '4', 'co-organisateur : voit aussi les photos en attente');
select tests.expect_equal((select p ->> 'author' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p3')),
  'Jules Joueur', 'organisation : voit l''auteur');
select tests.expect_equal(tests.can_read(current_setting('tests.t') || '/' || current_setting('tests.p3') || '.jpg')::text, 'true', 'organisation : lit le fichier en attente');
select public.publish_tournament_photo(current_setting('tests.p3')::uuid);
select tests.login(:'joueuse');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '4', 'validée : visible de tous');

-- Validation désactivée : publiée directement.
select tests.login(:'orga');
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true, "contributors": "accounts", "moderation": false, "retentionDays": 7}');
select tests.login(:'joueuse');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'direct_publish', 'true', 'sans validation : publication directe annoncée');
select set_config('tests.p5', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select p ->> 'status' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p5')),
  'published', 'sans validation : publiée directement');

-- ============ Signalements ============
select tests.login(:'joueur');
select tests.expect_equal(public.report_tournament_photo(current_setting('tests.p5')::uuid)::text, '1', '1er signalement');
select tests.expect_equal(public.report_tournament_photo(current_setting('tests.p5')::uuid)::text, '1', 'signaler deux fois ne compte qu''une fois');
select tests.expect_equal((select p ->> 'reported_by_me' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p5')),
  'true', 'signalée par moi');
select tests.login(:'intrus', true);
select tests.expect_error(format('select public.report_tournament_photo(%L)', current_setting('tests.p5')), 'anonyme : pas de signalement', 'Créez un compte');
select tests.login(:'curieux');
select public.report_tournament_photo(current_setting('tests.p5')::uuid);
select tests.login(:'orga');
select tests.expect_equal((select p ->> 'reports' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p5')),
  '2', 'organisation : nombre de signalements');
select tests.login(:'coorga');
select public.report_tournament_photo(current_setting('tests.p5')::uuid);
select tests.expect_error('select count(*) from public.tournament_photos', 'table illisible directement', 'permission denied');
select tests.login(:'curieux');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '4', '3 signalements : la photo repasse en attente (cachée)');
select tests.expect_error(format('select public.report_tournament_photo(%L)', current_setting('tests.p5')), 'signaler une photo cachée', 'introuvable');
select tests.login(:'orga');
select public.publish_tournament_photo(current_setting('tests.p5')::uuid);
select tests.expect_equal((select p ->> 'reports' from jsonb_array_elements(tests.gallery(current_setting('tests.slug')) -> 'photos') p where p ->> 'id' = current_setting('tests.p5')),
  '0', 'republiée : signalements effacés');

-- ============ Retrait ============
-- Auteur : ses fichiers puis la ligne.
select tests.login(:'joueuse');
delete from storage.objects where bucket_id = 'tournament-photos' and name like current_setting('tests.t') || '/' || current_setting('tests.p5') || '%';
select tests.expect_equal(array_length(public.delete_tournament_photo(current_setting('tests.p5')::uuid), 1)::text, '2', 'auteur : retire sa photo (2 fichiers)');
select tests.expect_equal(tests.all_files()::text, '8', 'fichiers de l''auteur supprimés');
-- Organisation : n'importe quelle photo.
select tests.login(:'coorga');
delete from storage.objects where bucket_id = 'tournament-photos' and name like current_setting('tests.t') || '/' || current_setting('tests.p2') || '%';
select public.delete_tournament_photo(current_setting('tests.p2')::uuid);
select tests.expect_equal(tests.all_files()::text, '6', 'organisation : retire la photo de l''arbitre');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '3', 'reste 3 photos');

-- ============ Limites ============
select tests.login(:'joueur');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'my_last_hour', '1', 'joueur : 1 photo dans l''heure');
select public.reserve_tournament_photo(current_setting('tests.t')::uuid, 100, 100, 1000) from generate_series(1, 24);
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), '26e photo dans l''heure refusée', '25 photos en une heure');
reset role;
update public.tournament_photos set created_at = now() - interval '61 minutes' where author_id = :'joueur';
set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal((public.reserve_tournament_photo(current_setting('tests.t')::uuid, 100, 100, 1000) is not null)::text, 'true', 'une heure plus tard : de nouveau permis');
reset role;
insert into public.tournament_photos (tournament_id, author_id, status, width, height, bytes, created_at)
select current_setting('tests.t')::uuid, :'curieux', 'published', 10, 10, 10, now() - interval '2 hours'
from generate_series(1, 300 - (select count(*) from public.tournament_photos where tournament_id = current_setting('tests.t')::uuid));
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'total', '300', '300 photos');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), '301e photo refusée', 'complète (300 photos)');
reset role;
delete from public.tournament_photos where author_id = :'curieux' or status = 'uploading';
set role authenticated;

-- ============ Visibilité : privé (par lien), brouillon ============
reset role;
update public.tournaments set visibility = 'private' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '3', 'privé : visible par le lien');
reset role;
update public.tournaments set status = 'draft' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.expect_equal(tests.gallery(current_setting('tests.slug'))::text, '{"enabled": false}', 'brouillon : rien pour le visiteur');
select tests.expect_equal(tests.visible_files()::text, '0', 'brouillon : fichiers illisibles');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'brouillon : pas d''ajout', 'introuvable');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '0', 'brouillon : l''auteur ne voit plus la page');
select tests.login(:'orga');
select tests.expect_equal(tests.photo_count(current_setting('tests.slug'))::text, '3', 'brouillon : aperçu de l''organisation');
reset role;
update public.tournaments set status = 'published', visibility = 'public' where id = current_setting('tests.t')::uuid;

-- ============ Duplication : réglages copiés, photos non ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.copie', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Copie galerie', current_date + 30, false)::text, false);
select tests.expect_equal((select gallery ->> 'enabled' from public.tournaments where id = current_setting('tests.copie')::uuid), 'true', 'duplication : réglages copiés');
reset role;
select tests.expect_equal((select count(*)::text from public.tournament_photos where tournament_id = current_setting('tests.copie')::uuid), '0', 'duplication : aucune photo copiée');
set role authenticated;

-- ============ Rappels « 2 jours avant » ============
reset role;
-- Fin du tournoi il y a 6 jours : dernier jour = demain, suppression dans 2 jours.
delete from public.tournament_days where tournament_id = current_setting('tests.t')::uuid;
update public.draws set starts_on = current_date - 7, ends_on = current_date - 6 where tournament_id = current_setting('tests.t')::uuid;
update public.tournaments set starts_on = current_date - 7, ends_on = current_date - 6 where id = current_setting('tests.t')::uuid;
select tests.expect_equal(public.gallery_purge()::text, '0', 'pas encore expirée : rien supprimé');
select tests.expect_equal((select string_agg(u.email, ',' order by u.email) from public.gallery_reminders r join auth.users u on u.id = r.user_id),
  'joueur@test.fr,orga@test.fr', 'rappels : contributeurs avec compte (pas l''anonyme)');
select public.gallery_purge();
select tests.expect_equal((select count(*)::text from public.gallery_reminders), '2', 'rappels : une fois chacun');
set role authenticated;
select tests.expect_error('select public.take_gallery_reminders()', 'rappels illisibles par un compte', 'permission denied');
reset role;
set role service_role;
select tests.expect_equal((select string_agg(r ->> 'email' || ':' || (r ->> 'photos') || ':' || (r ->> 'until'), ',' order by r ->> 'email') from jsonb_array_elements(public.take_gallery_reminders()) r),
  'joueur@test.fr:1:' || (current_date + 1) || ',orga@test.fr:1:' || (current_date + 1), 'rappels : adresse, nombre de photos, date');
select tests.expect_equal(jsonb_array_length(public.take_gallery_reminders())::text, '0', 'rappels envoyés une seule fois');
reset role;

-- ============ Expiration et suppression ============
set role anon;
select tests.login(null);
select tests.expect_equal(tests.gallery(current_setting('tests.slug')) ->> 'until', (current_date + 1)::text, 'dernier jour : demain');
reset role;
update public.tournaments set starts_on = current_date - 9, ends_on = current_date - 8 where id = current_setting('tests.t')::uuid;
-- Expirée hier soir (fin + 7 = hier) : plus rien de visible, même avant la tâche de nuit.
set role anon;
select tests.expect_equal(tests.gallery(current_setting('tests.slug'))::text, '{"enabled": false}', 'expirée : onglet fermé');
select tests.expect_equal(tests.visible_files()::text, '0', 'expirée : fichiers illisibles');
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format('select public.reserve_tournament_photo(%L, 100, 100, 1000)', current_setting('tests.t')), 'expirée : pas d''ajout', 'fermée');
reset role;
-- Fichier orphelin d'un autre tournoi supprimé (dossier sans ligne).
insert into storage.objects (bucket_id, name) values ('tournament-photos', gen_random_uuid() || '/' || gen_random_uuid() || '.jpg');
set role authenticated;
select tests.expect_error('select public.gallery_purge()', 'purge réservée', 'permission denied');
select tests.expect_error($$select public.gallery_cleanup_files('x')$$, 'nettoyage réservé à la clé service', 'permission denied');
reset role;
set role service_role;
select tests.expect_error($$select public.gallery_cleanup_files('mauvais')$$, 'secret invalide refusé', 'Secret invalide');
reset role;
select set_config('tests.secret', (select secret from private.gallery_cleanup), false);
select tests.expect_equal(length(current_setting('tests.secret'))::text, '64', 'secret généré en base');
set role service_role;
select set_config('tests.cleanup', public.gallery_cleanup_files(current_setting('tests.secret'))::text, false);
reset role;
select tests.expect_equal(current_setting('tests.cleanup')::jsonb ->> 'purged', '3', 'tâche de nuit : 3 photos supprimées');
select tests.expect_equal(jsonb_array_length(current_setting('tests.cleanup')::jsonb -> 'files')::text, '7', 'fichiers sans ligne : 6 du tournoi + 1 orphelin');
select tests.expect_equal((select count(*)::text from public.tournament_photos where tournament_id = current_setting('tests.t')::uuid), '0', 'plus aucune photo');
select tests.expect_equal((select count(*)::text from public.gallery_reminders where tournament_id = current_setting('tests.t')::uuid), '0', 'galerie expirée : rappels retirés de la file');
-- L'Edge Function retire ces fichiers par l'API Storage (simulé ici).
delete from storage.objects where bucket_id = 'tournament-photos' and name in (select jsonb_array_elements_text(current_setting('tests.cleanup')::jsonb -> 'files'));
select tests.expect_equal(tests.all_files()::text, '0', 'bucket vide');
select tests.expect_equal((public.gallery_nightly() ->> 'purged'), '0', 'tâche de nuit sans Edge Function configurée : sans erreur');

-- ============ Désactivation : supprime les photos ============
update public.tournaments set starts_on = current_date, ends_on = current_date + 1 where id = current_setting('tests.t')::uuid;
set role authenticated;
select tests.login(:'orga');
select set_config('tests.p6', tests.add_photo(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal(jsonb_array_length(public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": false}') -> 'removed')::text, '2',
  'désactivation : fichiers à retirer renvoyés');
select tests.expect_equal(tests.gallery(current_setting('tests.slug'))::text, '{"enabled": false}', 'désactivée : onglet fermé');
reset role;
select tests.expect_equal((select count(*)::text from public.tournament_photos where tournament_id = current_setting('tests.t')::uuid), '0', 'désactivation : photos supprimées');
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.visible_files()::text, '2', 'organisation : liste encore les fichiers sans ligne du dossier');
delete from storage.objects where bucket_id = 'tournament-photos';
select tests.expect_equal(tests.all_files()::text, '0', 'organisation : retire les fichiers sans ligne de son dossier');

-- Suppression du tournoi : photos supprimées avec lui.
select public.set_gallery_settings(current_setting('tests.t')::uuid, '{"enabled": true}');
select tests.add_photo(current_setting('tests.t')::uuid);
delete from storage.objects where bucket_id = 'tournament-photos';
delete from public.tournaments where id = current_setting('tests.t')::uuid;
reset role;
select tests.expect_equal((select count(*)::text from public.tournament_photos), '0', 'tournoi supprimé : photos supprimées');

select 'GALERIE : tous les tests passent' as resultat;
