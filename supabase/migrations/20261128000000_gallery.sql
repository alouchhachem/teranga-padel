-- =============================================================================
-- Galerie photos du tournoi, conservée temporairement (maquettes Galerie-Public et Galerie-Reglages).
--
--   tournaments.gallery (jsonb, {} = désactivée) : { enabled, contributors: 'team' | 'accounts',
--                  moderation, retentionDays: 3 | 7 | 14 }. Forme vérifiée par `is_gallery_settings`,
--                  écrite par `set_gallery_settings` (organisateur et co-organisateurs). Désactiver la galerie
--                  supprime toutes ses photos (déclencheur) ; l'app retire ensuite les fichiers.
--   tournament_photos        : une ligne par photo (statut uploading → pending | published).
--   tournament_photo_reports : signalements (un par compte et par photo).
--   Storage                  : bucket PRIVÉ `tournament-photos` (JPEG, 2 Mo). Fichiers
--                  `<tournoi>/<photo>.jpg` (photo réduite à 2000 px) et `<tournoi>/<photo>-t.jpg` (vignette).
--                  Lecture par URL signée de courte durée : Storage ne la signe que si la règle SELECT
--                  (`can_read_tournament_photo`) l'autorise pour le visiteur (anonyme compris).
--
-- Règles :
--   * ajout : galerie activée et ouverte (pas expirée) ; équipe d'organisation (organisateur, co-organisateurs,
--     arbitres, y compris entrés par lien) toujours ; « tous les comptes » : tout compte non anonyme, tournoi
--     publié. Une place est d'abord réservée (`reserve_tournament_photo` : limites vérifiées sous verrou),
--     le dépôt du fichier n'est permis que pour une place réservée, puis `confirm_tournament_photo` publie
--     (organisation, ou validation désactivée) ou met en attente ;
--   * limites : 300 photos par tournoi, 25 par personne et par heure (en base) ;
--   * lecture : photos publiées visibles comme la page publique (tournoi publié ; privé = par lien) ; en attente
--     visibles seulement de l'auteur et de l'organisation ; rien après l'expiration ;
--   * modération (organisateur, co-organisateurs) : publier, retirer n'importe quelle photo ; l'auteur retire les
--     siennes ; 3 signalements remettent une photo en attente ;
--   * conservation : jusqu'au `fin du tournoi + N jours` inclus (heure de Paris), puis suppression définitive :
--     `gallery_nightly()` (pg_cron, chaque nuit) supprime les lignes expirées et appelle l'Edge Function
--     `gallery-cleanup` (pg_net) qui retire les fichiers sans ligne par l'API Storage. Le SQL ne peut pas
--     supprimer de fichiers (`storage.protect_delete`) : c'est le rôle de la fonction ;
--   * rappel 2 jours avant : file `gallery_reminders` (contributeurs), envoyée par le site quand l'envoi
--     d'e-mails est configuré ;
--   * la duplication d'un tournoi copie les réglages, jamais les photos.
-- =============================================================================

-- ---------- Réglages ----------------------------------------------------------------------------------

create function public.is_gallery_settings(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when exists (select 1 from jsonb_object_keys(p) k where k not in ('enabled', 'contributors', 'moderation', 'retentionDays')) then false
    when p ? 'enabled' and jsonb_typeof(p -> 'enabled') <> 'boolean' then false
    when p ? 'moderation' and jsonb_typeof(p -> 'moderation') <> 'boolean' then false
    when p ? 'contributors' and (jsonb_typeof(p -> 'contributors') <> 'string' or p ->> 'contributors' not in ('team', 'accounts')) then false
    when p ? 'retentionDays' and (jsonb_typeof(p -> 'retentionDays') <> 'number' or (p ->> 'retentionDays') not in ('3', '7', '14')) then false
    else true
  end;
$$;

alter table public.tournaments
  add column gallery jsonb not null default '{}'::jsonb
    constraint tournaments_gallery_check check (public.is_gallery_settings(gallery));
comment on column public.tournaments.gallery is
  'Galerie photos : { enabled, contributors (team | accounts), moderation, retentionDays (3 | 7 | 14) } ; {} = désactivée.';

-- Valeurs complétées (désactivée, équipe d'organisation, validation, 7 jours).
create function public.gallery_settings(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'enabled', coalesce((p ->> 'enabled')::boolean, false),
    'contributors', coalesce(p ->> 'contributors', 'team'),
    'moderation', coalesce((p ->> 'moderation')::boolean, true),
    'retentionDays', coalesce((p ->> 'retentionDays')::integer, 7)
  );
$$;

-- Dernier jour où les photos sont visibles (fin du tournoi + N jours) ; suppression la nuit suivante.
create function public.gallery_until(p_ends_on date, p jsonb) returns date
language sql immutable set search_path = '' as $$
  select p_ends_on + coalesce((p ->> 'retentionDays')::integer, 7);
$$;

-- Galerie activée et pas encore expirée (heure de Paris).
create function public.gallery_open(p_ends_on date, p jsonb) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((p ->> 'enabled')::boolean, false)
    and (now() at time zone 'Africa/Dakar')::date <= public.gallery_until(p_ends_on, p);
$$;
grant execute on function public.gallery_open(date, jsonb) to anon, authenticated;

-- ---------- Photos ------------------------------------------------------------------------------------

create table public.tournament_photos (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  -- uploading : place réservée, fichier en cours d'envoi ; pending : en attente de validation ; published.
  status text not null default 'uploading' check (status in ('uploading', 'pending', 'published')),
  -- Ajoutée par l'équipe d'organisation (publiée directement).
  by_team boolean not null default false,
  width integer not null check (width between 1 and 2000),
  height integer not null check (height between 1 and 2000),
  bytes integer not null check (bytes between 1 and 2097152),
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index tournament_photos_tournament_idx on public.tournament_photos (tournament_id, created_at);
create index tournament_photos_author_idx on public.tournament_photos (author_id, created_at);
alter table public.tournament_photos enable row level security;
-- Aucun accès direct : tout passe par les fonctions ci-dessous (security definer).
revoke all on public.tournament_photos from anon, authenticated;

create table public.tournament_photo_reports (
  photo_id uuid not null references public.tournament_photos (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (photo_id, user_id)
);
create index tournament_photo_reports_user_idx on public.tournament_photo_reports (user_id, created_at);
alter table public.tournament_photo_reports enable row level security;
revoke all on public.tournament_photo_reports from anon, authenticated;

-- Rappels « suppression dans 2 jours » (un par contributeur et par tournoi), envoyés par le site.
create table public.gallery_reminders (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (tournament_id, user_id)
);
alter table public.gallery_reminders enable row level security;
revoke all on public.gallery_reminders from anon, authenticated;

-- Limites.
create function public.gallery_max_photos() returns integer language sql immutable as $$ select 300 $$;
create function public.gallery_max_per_hour() returns integer language sql immutable as $$ select 25 $$;
create function public.gallery_report_threshold() returns integer language sql immutable as $$ select 3 $$;

-- Chemin d'un fichier : `<tournoi>/<photo>.jpg` ou `<tournoi>/<photo>-t.jpg` (vignette). Id de la photo, ou null.
create function public.gallery_photo_id(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-t)?\.jpg$'
    then substr(split_part(p_name, '/', 2), 1, 36)::uuid
  end;
$$;

-- Le visiteur voit les photos publiées de ce tournoi (page publique : publié, ou aperçu des membres).
create function public.gallery_viewer_can_see(p_tournament_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = p_tournament_id
      and public.gallery_open(t.ends_on, t.gallery)
      and (t.status = 'published' or public.is_tournament_member(t.id))
  );
$$;

-- ---------- Stockage ----------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tournament-photos', 'tournament-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Dépôt : seulement pour une place réservée par soi-même il y a moins d'une heure.
create function public.can_upload_tournament_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournament_photos p
    where p.id = public.gallery_photo_id(p_name)
      and p.tournament_id::text = split_part(p_name, '/', 1)
      and p.author_id = (select auth.uid())
      and p.status = 'uploading'
      and p.created_at > now() - interval '1 hour'
  );
$$;

-- Lecture (URL signée, liste, suppression) : organisation du tournoi (tout son dossier), auteur, ou photo
-- publiée d'une galerie ouverte d'un tournoi visible.
create function public.can_read_tournament_photo(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_photo public.tournament_photos;
  v_folder text := split_part(p_name, '/', 1);
begin
  if v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if public.is_tournament_member(v_folder::uuid, array['organizer', 'co_organizer']::public.member_role[]) then
    return true;
  end if;
  select * into v_photo from public.tournament_photos p
  where p.id = public.gallery_photo_id(p_name) and p.tournament_id::text = v_folder;
  if not found then
    return false;
  end if;
  if v_photo.author_id = (select auth.uid()) then
    return true;
  end if;
  return v_photo.status = 'published' and public.gallery_viewer_can_see(v_photo.tournament_id);
end;
$$;

-- Suppression : organisation du tournoi (tout son dossier) ou auteur de la photo.
create function public.can_delete_tournament_photo(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_folder text := split_part(p_name, '/', 1);
begin
  if v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_tournament_member(v_folder::uuid, array['organizer', 'co_organizer']::public.member_role[])
    or exists (
      select 1 from public.tournament_photos p
      where p.id = public.gallery_photo_id(p_name) and p.tournament_id::text = v_folder and p.author_id = (select auth.uid()));
end;
$$;

revoke execute on function public.can_upload_tournament_photo(text), public.can_read_tournament_photo(text),
  public.can_delete_tournament_photo(text), public.gallery_viewer_can_see(uuid) from public;
grant execute on function public.can_upload_tournament_photo(text), public.can_read_tournament_photo(text),
  public.can_delete_tournament_photo(text), public.gallery_viewer_can_see(uuid) to anon, authenticated;

create policy "Photos du tournoi : dépôt d'une place réservée"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'tournament-photos' and public.can_upload_tournament_photo(name));
create policy "Photos du tournoi : lecture selon la galerie"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'tournament-photos' and public.can_read_tournament_photo(name));
create policy "Photos du tournoi : suppression par l'organisation ou l'auteur"
  on storage.objects for delete to authenticated
  using (bucket_id = 'tournament-photos' and public.can_delete_tournament_photo(name));

-- ---------- Réglages : enregistrement ------------------------------------------------------------------

-- Désactiver la galerie supprime ses photos (quel que soit le chemin de la mise à jour) ; les fichiers sont
-- retirés par l'app aussitôt, sinon par la tâche de nuit (fichiers sans ligne).
create function public.gallery_disabled_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((old.gallery ->> 'enabled')::boolean, false) and not coalesce((new.gallery ->> 'enabled')::boolean, false) then
    delete from public.tournament_photos where tournament_id = new.id;
    delete from public.gallery_reminders where tournament_id = new.id;
  end if;
  return new;
end;
$$;
create trigger tournaments_gallery_disabled after update of gallery on public.tournaments
  for each row execute function public.gallery_disabled_cleanup();

-- Enregistre les réglages (organisateur, co-organisateurs) ; renvoie les fichiers à retirer (désactivation).
create function public.set_gallery_settings(p_tournament_id uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_paths text[];
  v_settings jsonb;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs règlent la galerie photos.' using errcode = '42501';
  end if;
  if not public.is_gallery_settings(p_settings) then
    raise exception 'Valeur invalide.' using errcode = '22023';
  end if;
  v_settings := public.gallery_settings(p_settings);
  perform 1 from public.tournaments where id = p_tournament_id for update;
  if not (v_settings ->> 'enabled')::boolean then
    select coalesce(array_agg(x.path order by x.path), '{}') into v_paths from (
      select p.tournament_id || '/' || p.id || '.jpg' as path from public.tournament_photos p where p.tournament_id = p_tournament_id
      union all
      select p.tournament_id || '/' || p.id || '-t.jpg' from public.tournament_photos p where p.tournament_id = p_tournament_id
    ) x;
  end if;
  update public.tournaments set gallery = v_settings where id = p_tournament_id;
  return jsonb_build_object('settings', v_settings, 'removed', to_jsonb(coalesce(v_paths, '{}')));
end;
$$;
revoke execute on function public.set_gallery_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_gallery_settings(uuid, jsonb) to authenticated;

-- ---------- Ajout -------------------------------------------------------------------------------------

-- Réserve une place (limites vérifiées sous verrou) ; renvoie l'id de la photo. Le fichier se dépose ensuite
-- dans `<tournoi>/<id>.jpg` (et la vignette `<id>-t.jpg`), puis `confirm_tournament_photo`.
create function public.reserve_tournament_photo(p_tournament_id uuid, p_width integer, p_height integer, p_bytes integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_uid uuid := (select auth.uid());
  v_team boolean;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour ajouter des photos.' using errcode = '42501';
  end if;
  select * into t from public.tournaments where id = p_tournament_id for update;
  if not found or not (t.status = 'published' or public.is_tournament_member(t.id)) then
    raise exception 'Tournoi introuvable.' using errcode = 'P0002';
  end if;
  if not coalesce((t.gallery ->> 'enabled')::boolean, false) then
    raise exception 'La galerie photos n''est pas activée pour ce tournoi.' using errcode = '42501';
  end if;
  if not public.gallery_open(t.ends_on, t.gallery) then
    raise exception 'La galerie photos est fermée : les photos ont été supprimées.' using errcode = '42501';
  end if;
  v_team := public.is_tournament_member(t.id);
  if not v_team then
    if coalesce(t.gallery ->> 'contributors', 'team') <> 'accounts' then
      raise exception 'Seule l''équipe d''organisation ajoute des photos à ce tournoi.' using errcode = '42501';
    end if;
    if public.is_anonymous_user() then
      raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.' using errcode = '42501';
    end if;
  end if;
  if p_width is null or p_height is null or p_bytes is null
    or p_width not between 1 and 2000 or p_height not between 1 and 2000 or p_bytes not between 1 and 2097152 then
    raise exception 'Photo invalide : elle doit être réduite à 2000 px et 2 Mo au plus.' using errcode = '22023';
  end if;
  if (select count(*) from public.tournament_photos p where p.tournament_id = t.id) >= public.gallery_max_photos() then
    raise exception 'La galerie est complète (% photos).', public.gallery_max_photos() using errcode = 'P0001';
  end if;
  if (select count(*) from public.tournament_photos p
      where p.author_id = v_uid and p.created_at > now() - interval '1 hour') >= public.gallery_max_per_hour() then
    raise exception 'Vous avez ajouté % photos en une heure : réessayez plus tard.', public.gallery_max_per_hour() using errcode = 'P0001';
  end if;
  insert into public.tournament_photos (tournament_id, author_id, by_team, width, height, bytes)
  values (t.id, v_uid, v_team, p_width, p_height, p_bytes)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.reserve_tournament_photo(uuid, integer, integer, integer) from public, anon;
grant execute on function public.reserve_tournament_photo(uuid, integer, integer, integer) to authenticated;

-- Fichier déposé : publie (équipe d'organisation, ou validation désactivée) ou met en attente. Renvoie le statut.
create function public.confirm_tournament_photo(p_photo_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_photo public.tournament_photos;
  t public.tournaments;
  v_status text;
begin
  select * into v_photo from public.tournament_photos where id = p_photo_id for update;
  if not found or v_photo.author_id is distinct from (select auth.uid()) then
    raise exception 'Photo introuvable.' using errcode = 'P0002';
  end if;
  if v_photo.status <> 'uploading' then
    return v_photo.status;
  end if;
  if not exists (select 1 from storage.objects o
                 where o.bucket_id = 'tournament-photos' and o.name = v_photo.tournament_id || '/' || v_photo.id || '.jpg') then
    raise exception 'Photo introuvable : envoyez-la à nouveau.' using errcode = 'P0001';
  end if;
  select * into t from public.tournaments where id = v_photo.tournament_id;
  v_status := case
    when v_photo.by_team or public.is_tournament_member(t.id, array['organizer', 'co_organizer']::public.member_role[]) then 'published'
    when coalesce((t.gallery ->> 'moderation')::boolean, true) then 'pending'
    else 'published' end;
  update public.tournament_photos
  set status = v_status, published_at = case when v_status = 'published' then now() end
  where id = v_photo.id;
  return v_status;
end;
$$;
revoke execute on function public.confirm_tournament_photo(uuid) from public, anon;
grant execute on function public.confirm_tournament_photo(uuid) to authenticated;

-- ---------- Modération --------------------------------------------------------------------------------

-- Publie une photo en attente ou signalée (organisateur, co-organisateurs) ; efface ses signalements.
create function public.publish_tournament_photo(p_photo_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_photo public.tournament_photos;
begin
  select * into v_photo from public.tournament_photos where id = p_photo_id for update;
  if not found or not public.is_tournament_member(v_photo.tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Photo introuvable.' using errcode = 'P0002';
  end if;
  if v_photo.status = 'uploading' then
    raise exception 'Photo introuvable : envoyez-la à nouveau.' using errcode = 'P0001';
  end if;
  delete from public.tournament_photo_reports where photo_id = v_photo.id;
  update public.tournament_photos set status = 'published', published_at = coalesce(published_at, now()) where id = v_photo.id;
end;
$$;

-- Supprime la ligne d'une photo (auteur, organisateur, co-organisateurs) ; renvoie les fichiers à retirer.
-- L'app retire d'abord les fichiers (règle Storage : auteur ou organisation), puis appelle cette fonction ;
-- un fichier resté sans ligne est retiré par la tâche de nuit.
create function public.delete_tournament_photo(p_photo_id uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_photo public.tournament_photos;
begin
  select * into v_photo from public.tournament_photos where id = p_photo_id for update;
  if not found then
    return '{}';
  end if;
  if v_photo.author_id is distinct from (select auth.uid())
    and not public.is_tournament_member(v_photo.tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas retirer cette photo.' using errcode = '42501';
  end if;
  delete from public.tournament_photos where id = v_photo.id;
  return array[v_photo.tournament_id || '/' || v_photo.id || '.jpg', v_photo.tournament_id || '/' || v_photo.id || '-t.jpg'];
end;
$$;

-- Signale une photo publiée (compte non anonyme ou membre de l'organisation ; 30 signalements par heure au
-- plus). Au 3e signalement, la photo repasse en attente. Renvoie le nombre de signalements.
create function public.report_tournament_photo(p_photo_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_photo public.tournament_photos;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour signaler une photo.' using errcode = '42501';
  end if;
  select * into v_photo from public.tournament_photos where id = p_photo_id for update;
  if not found or v_photo.status <> 'published' or not public.gallery_viewer_can_see(v_photo.tournament_id) then
    raise exception 'Photo introuvable.' using errcode = 'P0002';
  end if;
  if public.is_anonymous_user() and not public.is_tournament_member(v_photo.tournament_id) then
    raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.' using errcode = '42501';
  end if;
  if (select count(*) from public.tournament_photo_reports r where r.user_id = v_uid and r.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Vous avez signalé beaucoup de photos : réessayez plus tard.' using errcode = 'P0001';
  end if;
  insert into public.tournament_photo_reports (photo_id, user_id) values (v_photo.id, v_uid) on conflict do nothing;
  select count(*) into v_count from public.tournament_photo_reports where photo_id = v_photo.id;
  if v_count >= public.gallery_report_threshold() then
    update public.tournament_photos set status = 'pending' where id = v_photo.id;
  end if;
  return v_count;
end;
$$;

revoke execute on function public.publish_tournament_photo(uuid), public.delete_tournament_photo(uuid),
  public.report_tournament_photo(uuid) from public, anon;
grant execute on function public.publish_tournament_photo(uuid), public.delete_tournament_photo(uuid),
  public.report_tournament_photo(uuid) to authenticated;

-- ---------- Lecture -----------------------------------------------------------------------------------

-- Tout ce que montre l'onglet Photos (sans compte) : réglages, dates, droits, compteurs et photos visibles
-- (publiées ; les siennes en attente ; tout pour l'organisation, avec signalements et auteur). Null : lien
-- inconnu ; { enabled: false } : galerie désactivée, fermée ou tournoi non visible.
create function public.get_tournament_gallery(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_uid uuid := (select auth.uid());
  v_manager boolean;
  v_team boolean;
  v_settings jsonb;
  v_can_add boolean;
begin
  select * into t from public.tournaments where public_slug = lower(btrim(p_slug));
  if not found then
    return null;
  end if;
  if not (t.status = 'published' or public.is_tournament_member(t.id)) or not public.gallery_open(t.ends_on, t.gallery) then
    return jsonb_build_object('enabled', false);
  end if;
  v_settings := public.gallery_settings(t.gallery);
  v_manager := public.is_tournament_member(t.id, array['organizer', 'co_organizer']::public.member_role[]);
  v_team := public.is_tournament_member(t.id);
  v_can_add := v_uid is not null and (v_team or (v_settings ->> 'contributors' = 'accounts' and not public.is_anonymous_user()));

  return jsonb_build_object(
    'enabled', true,
    'tournament_id', t.id,
    'settings', v_settings,
    'until', public.gallery_until(t.ends_on, t.gallery),
    'today', (now() at time zone 'Africa/Dakar')::date,
    'can_add', v_can_add,
    'can_moderate', v_manager,
    'can_report', v_uid is not null and (v_team or not public.is_anonymous_user()),
    'direct_publish', v_team or not (v_settings ->> 'moderation')::boolean,
    'max_photos', public.gallery_max_photos(),
    'max_per_hour', public.gallery_max_per_hour(),
    'total', (select count(*) from public.tournament_photos p where p.tournament_id = t.id),
    'my_last_hour', case when v_uid is null then 0 else (
      select count(*) from public.tournament_photos p where p.author_id = v_uid and p.created_at > now() - interval '1 hour') end,
    'photos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id,
        'path', p.tournament_id || '/' || p.id || '.jpg',
        'thumb', p.tournament_id || '/' || p.id || '-t.jpg',
        'width', p.width, 'height', p.height, 'bytes', p.bytes,
        'status', p.status,
        'created_at', p.created_at,
        'day', (p.created_at at time zone 'Africa/Dakar')::date,
        'mine', v_uid is not null and p.author_id = v_uid,
        'by_team', p.by_team,
        'reported_by_me', v_uid is not null and exists (
          select 1 from public.tournament_photo_reports r where r.photo_id = p.id and r.user_id = v_uid),
        'reports', case when v_manager then (select count(*) from public.tournament_photo_reports r where r.photo_id = p.id) end,
        'author', case when v_manager then coalesce(
          (select m.display_name from public.tournament_members m where m.tournament_id = t.id and m.user_id = p.author_id),
          (select pr.display_name from public.profiles pr where pr.id = p.author_id)) end
      ) order by p.created_at desc, p.id), '[]')
      from public.tournament_photos p
      where p.tournament_id = t.id and p.status <> 'uploading'
        and (p.status = 'published' or v_manager or (v_uid is not null and p.author_id = v_uid))
    )
  );
end;
$$;
grant execute on function public.get_tournament_gallery(text) to anon, authenticated;

-- ---------- Suppression automatique ----------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

-- Secret partagé avec l'appel de l'Edge Function (généré ici, jamais lisible par les apps) et adresse de la
-- fonction (à renseigner une fois la fonction déployée ; sans adresse, la nuit ne supprime que les lignes).
create table private.gallery_cleanup (
  id boolean primary key default true check (id),
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  function_url text
);
insert into private.gallery_cleanup default values;
revoke all on private.gallery_cleanup from public, anon, authenticated;

-- Supprime les lignes à supprimer : galeries expirées ou désactivées, places réservées jamais confirmées
-- (1 h), photos dont le fichier a disparu. Leurs fichiers deviennent « sans ligne » et sont retirés par
-- l'Edge Function. Prépare les rappels « 2 jours avant ». Renvoie le nombre de photos supprimées.
create function public.gallery_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  with gone as (
    delete from public.tournament_photos p
    using public.tournaments t
    where t.id = p.tournament_id
      and (not public.gallery_open(t.ends_on, t.gallery)
        or (p.status = 'uploading' and p.created_at < now() - interval '1 hour')
        or (p.status <> 'uploading' and p.created_at < now() - interval '1 hour' and not exists (
          select 1 from storage.objects o where o.bucket_id = 'tournament-photos' and o.name = p.tournament_id || '/' || p.id || '.jpg')))
    returning p.id
  )
  select count(*) into v_count from gone;

  -- Rappels : suppression dans 2 jours au plus (la veille du dernier jour, ou le dernier jour si la galerie a
  -- été activée tard), une fois par contributeur (compte non anonyme ayant une photo).
  insert into public.gallery_reminders (tournament_id, user_id)
  select distinct p.tournament_id, p.author_id
  from public.tournament_photos p
  join public.tournaments t on t.id = p.tournament_id
  join auth.users u on u.id = p.author_id and not coalesce(u.is_anonymous, false)
  where p.status <> 'uploading'
    and public.gallery_open(t.ends_on, t.gallery)
    and (now() at time zone 'Africa/Dakar')::date >= public.gallery_until(t.ends_on, t.gallery) - 1
  on conflict do nothing;
  return v_count;
end;
$$;
revoke execute on function public.gallery_purge() from public, anon, authenticated;

-- Appelée par l'Edge Function (clé service role) avec le secret : supprime les lignes à supprimer et renvoie
-- les fichiers sans ligne (au plus p_limit), que la fonction retire par l'API Storage.
create function public.gallery_cleanup_files(p_secret text, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_purged integer;
  v_files text[];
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
    limit greatest(1, least(coalesce(p_limit, 500), 1000))
  ) o;
  return jsonb_build_object('purged', v_purged, 'files', to_jsonb(v_files));
end;
$$;
revoke execute on function public.gallery_cleanup_files(text, integer) from public, anon, authenticated;
grant execute on function public.gallery_cleanup_files(text, integer) to service_role;

-- Tâche de nuit (pg_cron) : supprime les lignes, puis appelle l'Edge Function (pg_net) pour les fichiers.
create function public.gallery_nightly() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.gallery_cleanup;
  v_purged integer;
  v_request bigint;
begin
  v_purged := public.gallery_purge();
  select * into c from private.gallery_cleanup;
  if c.function_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'Galerie : % photo(s) supprimée(s) ; fichiers non traités (Edge Function non configurée).', v_purged;
    return jsonb_build_object('purged', v_purged, 'request', null);
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    into v_request
    using c.function_url, '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-secret', c.secret);
  return jsonb_build_object('purged', v_purged, 'request', v_request);
end;
$$;
revoke execute on function public.gallery_nightly() from public, anon, authenticated;

-- Rappels à envoyer (site, clé service role) : marqués envoyés à la lecture.
create function public.take_gallery_reminders(p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  with picked as (
    select r.tournament_id, r.user_id from public.gallery_reminders r
    where r.sent_at is null
    order by r.created_at
    limit greatest(1, least(coalesce(p_limit, 200), 1000))
    for update skip locked
  ), marked as (
    update public.gallery_reminders r set sent_at = now()
    from picked where r.tournament_id = picked.tournament_id and r.user_id = picked.user_id
    returning r.tournament_id, r.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'email', u.email,
    'locale', coalesce(pr.locale, 'fr'),
    'display_name', coalesce(pr.display_name, ''),
    'tournament', t.name,
    'public_slug', t.public_slug,
    'until', public.gallery_until(t.ends_on, t.gallery),
    'photos', (select count(*) from public.tournament_photos p where p.tournament_id = t.id and p.author_id = m.user_id and p.status <> 'uploading')
  )), '[]') into v_rows
  from marked m
  join public.tournaments t on t.id = m.tournament_id
  join auth.users u on u.id = m.user_id
  left join public.profiles pr on pr.id = m.user_id
  where u.email is not null and public.gallery_open(t.ends_on, t.gallery);
  return v_rows;
end;
$$;
revoke execute on function public.take_gallery_reminders(integer) from public, anon, authenticated;
grant execute on function public.take_gallery_reminders(integer) to service_role;

-- pg_cron et pg_net (projet Supabase) : la tâche de nuit à 01:17 UTC (02:17 ou 03:17 à Paris). Sans ces
-- extensions (Postgres de test), rien n'est planifié.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('galerie-suppression', '17 1 * * *', 'select public.gallery_nightly()');
  end if;
end;
$$;
