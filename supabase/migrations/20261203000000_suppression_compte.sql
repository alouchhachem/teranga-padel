-- =============================================================================
-- Suppression du compte par son titulaire (exigée par l'App Store et le Play Store).
--
--   account_deletion_summary() : ce que la suppression va toucher (écran d'explication) : tournois dont on est
--                  propriétaire (avec les co-organisateurs AYANT UN COMPTE à qui les transférer), photos ajoutées,
--                  équipes inscrites, suggestions, pronostics, tournois suivis, rôles dans d'autres équipes
--                  d'organisation. Fichiers à retirer par l'app avant la suppression (photos de la galerie).
--   delete_my_account(p_transfers) : supprime le compte de la session (auth.uid() seulement), en une transaction :
--                  1. transferts { "<tournoi>": "<co-organisateur>" } : le co-organisateur devient propriétaire et
--                     organisateur (accès permanent, même s'il était entré par lien) ;
--                  2. suppression des autres tournois dont on est propriétaire (tout ce qui en dépend : tableaux,
--                     équipes, matchs, galerie, appels…) ;
--                  3. photos de la galerie ajoutées par le compte (tous les tournois), réactions du compte ;
--                  4. suggestions anonymisées (auteur et capture retirés, plus de réponse par e-mail) ;
--                  5. ligne auth.users : le reste suit les clés étrangères (voir ci-dessous).
--   Comptes anonymes (équipe d'organisation entrée par lien) : refusés. Ce n'est pas un compte Teranga Padel : la
--                  personne utilise « Quitter » et la session est nettoyée par `cleanup_anonymous_users`.
--
-- Clés étrangères vers auth.users vérifiées sur la base réelle (aucune vers profiles) :
--   cascade  : profiles, tournaments (owner_id), tournament_members, tournament_follows, predictions, app_admins,
--              waitlist_notifications, tournament_photo_reports, gallery_reminders, push_tokens, auth.* ;
--   set null : teams.registered_by (l'équipe reste inscrite), matches.scored_by, match_score_reports.reported_by /
--              responded_by, tournament_photos.author_id (supprimées avant), match_calls.created_by,
--              announcements.created_by, notification_deliveries.user_id ;
--   feedback.user_id : cascade → set null (ici) : la suggestion reste, anonyme.
--   Aucune n'est en restrict : rien ne bloque la suppression.
--
-- Fichiers (Storage) : le SQL ne peut pas les supprimer (`storage.protect_delete`). L'app les retire AVANT l'appel
-- (dossier `<compte>/` des captures, dossiers des tournois supprimés, photos ajoutées), tant que les règles le
-- permettent. Ce qui reste (échec réseau, appel direct) devient « sans ligne » : la tâche de nuit
-- (`gallery_nightly` → Edge Function `gallery-cleanup`) le retire, désormais aussi pour les buckets
-- `tournament-media` (dossier d'un tournoi supprimé) et `feedback-screenshots` (capture sans suggestion).
-- =============================================================================

-- ---------- Suggestions : anonymisées, pas supprimées ------------------------------------------------------

alter table public.feedback alter column user_id drop not null;
alter table public.feedback drop constraint feedback_user_id_fkey;
alter table public.feedback add constraint feedback_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;
comment on column public.feedback.user_id is 'Auteur ; null si son compte a été supprimé (suggestion anonymisée).';

-- ---------- Propriétaire : changeable seulement par un transfert ------------------------------------------

-- Le propriétaire ne change que pendant un transfert de `delete_my_account` : réglage local à la transaction ET
-- mise à jour faite par la fonction (security definer), jamais directement par les rôles des API ; le sport
-- reste figé dès qu'il y a des tableaux.
create or replace function public.protect_tournament_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id and (
       current_user in ('anon', 'authenticated')
       or coalesce(current_setting('tournaone.owner_transfer', true), '') is distinct from new.id::text) then
    raise exception 'Le propriétaire du tournoi ne peut pas être changé.' using errcode = '42501';
  end if;
  if new.sport is distinct from old.sport and exists (select 1 from public.draws d where d.tournament_id = new.id) then
    raise exception 'Le sport ne peut plus être changé : le tournoi a déjà des tableaux.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Co-organisateurs d'un tournoi qui ont un vrai compte (pas une session anonyme), hors propriétaire.
create function private.transfer_candidates(p_tournament_id uuid, p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', m.user_id,
    'name', coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(m.display_name), ''), split_part(u.email, '@', 1))
  ) order by lower(coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(m.display_name), ''), u.email))), '[]'::jsonb)
  from public.tournament_members m
  join auth.users u on u.id = m.user_id and not coalesce(u.is_anonymous, false)
  left join public.profiles p on p.id = m.user_id
  where m.tournament_id = p_tournament_id and m.role = 'co_organizer' and m.user_id <> p_owner;
$$;
revoke execute on function private.transfer_candidates(uuid, uuid) from public, anon, authenticated;

-- ---------- Ce qui sera supprimé (écran d'explication) ------------------------------------------------------

create function public.account_deletion_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_anon boolean;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour supprimer votre compte.' using errcode = '42501';
  end if;
  select coalesce(u.is_anonymous, false) or public.is_anonymous_user() into v_anon from auth.users u where u.id = v_uid;
  if v_anon is null then
    raise exception 'Compte introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'anonymous', v_anon,
    'tournaments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'sport', t.sport,
        'starts_on', t.starts_on,
        'ends_on', t.ends_on,
        'status', t.status,
        'teams', (select count(*) from public.teams x join public.draws d on d.id = x.draw_id where d.tournament_id = t.id),
        'photos', (select count(*) from public.tournament_photos x where x.tournament_id = t.id),
        'has_logo', t.media ? 'logo',
        'has_poster', t.media ? 'poster',
        'candidates', private.transfer_candidates(t.id, v_uid)
      ) order by t.starts_on desc, t.name), '[]'::jsonb)
      from public.tournaments t where t.owner_id = v_uid),
    'staff_roles', (select count(*) from public.tournament_members m join public.tournaments t on t.id = m.tournament_id
                    where m.user_id = v_uid and t.owner_id <> v_uid),
    'teams', (select count(*) from public.teams x join public.draws d on d.id = x.draw_id
              join public.tournaments t on t.id = d.tournament_id
              where x.registered_by = v_uid and t.owner_id <> v_uid),
    'photos', (select count(*) from public.tournament_photos x where x.author_id = v_uid),
    -- Fichiers des photos ajoutées (photo + vignette) : l'app les retire avant la suppression.
    'photo_files', (select coalesce(jsonb_agg(f.name order by f.name), '[]'::jsonb) from (
                      select x.tournament_id || '/' || x.id || '.jpg' as name from public.tournament_photos x where x.author_id = v_uid
                      union all
                      select x.tournament_id || '/' || x.id || '-t.jpg' from public.tournament_photos x where x.author_id = v_uid) f),
    'feedback', (select count(*) from public.feedback f where f.user_id = v_uid),
    'predictions', (select count(*) from public.predictions p where p.user_id = v_uid),
    'follows', (select count(*) from public.tournament_follows f where f.user_id = v_uid),
    'push_tokens', (select count(*) from public.push_tokens p where p.user_id = v_uid)
  );
end;
$$;
revoke execute on function public.account_deletion_summary() from public, anon;
grant execute on function public.account_deletion_summary() to authenticated;

-- ---------- Suppression ------------------------------------------------------------------------------------

create function public.delete_my_account(p_transfers jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_anon boolean;
  v_key text;
  v_value jsonb;
  v_tournament uuid;
  v_target uuid;
  v_transferred integer := 0;
  v_deleted integer := 0;
  v_photos integer := 0;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour supprimer votre compte.' using errcode = '42501';
  end if;
  -- Verrou sur le compte : deux suppressions simultanées ne se croisent pas.
  select coalesce(u.is_anonymous, false) into v_anon from auth.users u where u.id = v_uid for update;
  if not found then
    raise exception 'Compte introuvable.' using errcode = 'P0002';
  end if;
  if v_anon or public.is_anonymous_user() then
    raise exception 'Un accès par lien n''est pas un compte : utilisez « Quitter ».' using errcode = '42501';
  end if;
  p_transfers := coalesce(p_transfers, '{}'::jsonb);
  if jsonb_typeof(p_transfers) <> 'object' then
    raise exception 'Valeur invalide.' using errcode = '22023';
  end if;

  -- 1. Transferts de propriété (choix par tournoi).
  for v_key, v_value in select * from jsonb_each(p_transfers) loop
    if v_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(v_value) <> 'string'
       or (v_value #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Valeur invalide.' using errcode = '22023';
    end if;
    v_tournament := v_key::uuid;
    v_target := (v_value #>> '{}')::uuid;
    perform 1 from public.tournaments t where t.id = v_tournament and t.owner_id = v_uid for update;
    if not found or not exists (
         select 1 from public.tournament_members m join auth.users u on u.id = m.user_id
         where m.tournament_id = v_tournament and m.user_id = v_target and m.user_id <> v_uid
           and m.role = 'co_organizer' and not coalesce(u.is_anonymous, false)) then
      raise exception 'Transfert impossible : choisissez un co-organisateur de ce tournoi.' using errcode = '22023';
    end if;
    perform set_config('tournaone.owner_transfer', v_tournament::text, true);
    update public.tournaments set owner_id = v_target where id = v_tournament;
    perform set_config('tournaone.owner_transfer', '', true);
    -- Nouvel organisateur : accès permanent (plus limité à la fin du tournoi s'il était entré par lien).
    update public.tournament_members set role = 'organizer', joined_via_link = false
    where tournament_id = v_tournament and user_id = v_target;
    delete from public.tournament_members where tournament_id = v_tournament and user_id = v_uid;
    v_transferred := v_transferred + 1;
  end loop;

  -- 2. Tournois restants dont le compte est propriétaire : supprimés avec tout ce qui en dépend.
  delete from public.tournaments where owner_id = v_uid;
  get diagnostics v_deleted = row_count;

  -- 3. Photos de la galerie ajoutées par le compte (dans tous les tournois) ; leurs signalements suivent.
  delete from public.tournament_photos where author_id = v_uid;
  get diagnostics v_photos = row_count;
  -- Réactions émojis du compte (marques par compte ; les compteurs anonymes des matchs restent).
  delete from public.match_reaction_marks where actor = md5('u:' || v_uid::text);

  -- 4. Suggestions : gardées sans auteur, capture retirée (fichier retiré par l'app ou la nuit suivante).
  update public.feedback set user_id = null, screenshot_path = null, reply_by_email = false where user_id = v_uid;

  -- Détail des appels : plus de jeton d'appareil ni de secret d'e-mail rattachés à la personne.
  update public.notification_deliveries set push_tokens = null, email_secret = null where user_id = v_uid;

  -- 5. Le compte : profil, jetons, préférences, pronostics, suivis, rôles, rappels… suivent (cascade) ;
  --    équipes inscrites, scores saisis, appels et annonces restent sans lien vers le compte (set null).
  delete from auth.users where id = v_uid;

  return jsonb_build_object('deleted', true, 'transferred', v_transferred, 'tournaments_deleted', v_deleted, 'photos_deleted', v_photos);
end;
$$;
revoke execute on function public.delete_my_account(jsonb) from public, anon;
grant execute on function public.delete_my_account(jsonb) to authenticated;

-- ---------- Nettoyage de nuit : aussi les logos / affiches et les captures sans ligne -----------------------

-- Comme avant pour les photos (`files`), plus :
--   media       : fichiers `tournament-media` dont le dossier n'est plus un tournoi (tournoi supprimé) ;
--   screenshots : captures `feedback-screenshots` qu'aucune suggestion ne référence, si leur compte n'existe
--                 plus ou si elles ont plus d'un jour (formulaire abandonné ; jamais une capture en cours d'envoi).
create or replace function public.gallery_cleanup_files(p_secret text, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_purged integer;
  v_limit integer := greatest(1, least(coalesce(p_limit, 500), 1000));
  v_files text[];
  v_media text[];
  v_shots text[];
begin
  if p_secret is null or p_secret is distinct from (select c.secret from private.gallery_cleanup c) then
    raise exception 'Secret invalide.' using errcode = '42501';
  end if;
  v_purged := public.gallery_purge();
  select coalesce(array_agg(o.name order by o.name), '{}') into v_files from (
    select o.name from storage.objects o
    where o.bucket_id = 'tournament-photos'
      and not exists (
        select 1 from public.tournament_photos p
        where p.id = public.gallery_photo_id(o.name) and p.tournament_id::text = split_part(o.name, '/', 1))
    limit v_limit
  ) o;
  select coalesce(array_agg(o.name order by o.name), '{}') into v_media from (
    select o.name from storage.objects o
    where o.bucket_id = 'tournament-media'
      and not exists (select 1 from public.tournaments t where t.id::text = split_part(o.name, '/', 1))
    limit v_limit
  ) o;
  select coalesce(array_agg(o.name order by o.name), '{}') into v_shots from (
    select o.name from storage.objects o
    where o.bucket_id = 'feedback-screenshots'
      and not exists (select 1 from public.feedback f where f.screenshot_path = o.name)
      and (o.created_at < now() - interval '1 day'
        or not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1)))
    limit v_limit
  ) o;
  return jsonb_build_object('purged', v_purged, 'files', to_jsonb(v_files), 'media', to_jsonb(v_media), 'screenshots', to_jsonb(v_shots));
end;
$$;
revoke execute on function public.gallery_cleanup_files(text, integer) from public, anon, authenticated;
grant execute on function public.gallery_cleanup_files(text, integer) to service_role;
