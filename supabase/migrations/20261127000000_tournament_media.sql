-- =============================================================================
-- Logo et affiche du tournoi (maquette Logo-Affiche).
--
--   Storage      : bucket PUBLIC en lecture `tournament-media` (5 Mo, PNG / JPEG / WebP). Les images sont
--                  affichées sur la page publique, l'écran TV et dans l'aperçu des liens partagés : elles sont
--                  lisibles par leur adresse sans compte. Fichiers : `<tournoi>/logo-<version>.<ext>` et
--                  `<tournoi>/poster-<version>.<ext>` (version aléatoire : nouvelle adresse à chaque envoi, donc
--                  pas de cache périmé). Dépôt, liste et suppression : organisateur et co-organisateurs du
--                  tournoi (co-organisateur entré par lien compris, tant que son accès est ouvert). Aucune
--                  modification en place (pas de règle UPDATE) : on dépose un nouveau fichier puis on retire
--                  l'ancien.
--   tournaments  : + media (jsonb) : { "logo": "<chemin>", "poster": { "path", "width", "height" } }. Forme
--                  vérifiée par `is_tournament_media` ; chaque chemin doit appartenir au tournoi et exister dans
--                  le bucket (déclencheur). Un nouveau tournoi (création, duplication) part toujours sans image :
--                  la duplication recopie les fichiers par l'API Storage puis les enregistre (packages/supabase).
--   set_tournament_media(tournoi, kind, chemin, largeur, hauteur) : enregistre ou retire (chemin null) le logo
--                  ou l'affiche ; renvoie l'ancien chemin, que l'app supprime du bucket.
--   get_public_tournament / get_display_board / get_team_link_info : + media.
--
-- Choix :
--   * références dans une colonne dédiée (et non dans `public_page`) : le formulaire « Page publique » réécrit
--     tout `public_page`, il ne doit pas effacer une image envoyée entre-temps ;
--   * un tournoi non publié n'est référencé nulle part publiquement, mais ses images restent lisibles par qui
--     connaît leur adresse (nom de fichier aléatoire, non listable sans être organisateur) : acceptable pour un
--     logo et une affiche ;
--   * limites : 5 Mo et types d'image au niveau du bucket ; le logo (2 Mo) et l'affiche sont de toute façon
--     réduits sur l'appareil avant l'envoi (512 px et ~2000 px) ;
--   * suppression d'un tournoi : Supabase interdit de supprimer des fichiers en SQL (`storage.protect_delete`,
--     le fichier resterait dans le stockage). `deleteTournament` (packages/supabase) retire donc les fichiers du
--     dossier `<tournoi>/` par l'API Storage AVANT de supprimer le tournoi (ensuite, plus personne n'a le droit
--     de les retirer). Fichiers orphelins éventuels (tournoi supprimé en SQL) : voir le README.
-- =============================================================================

-- ---------- Forme des références --------------------------------------------------------------------------

create function public.is_tournament_media(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when exists (select 1 from jsonb_object_keys(p) k where k not in ('logo', 'poster')) then false
    when p ? 'logo' and (jsonb_typeof(p -> 'logo') <> 'string'
      or (p ->> 'logo') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo-[0-9a-z]{8,40}\.(png|jpg|webp)$') then false
    when p ? 'poster' and jsonb_typeof(p -> 'poster') <> 'object' then false
    when p ? 'poster' and (
      jsonb_typeof(p -> 'poster' -> 'path') is distinct from 'string'
      or (p -> 'poster' ->> 'path') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/poster-[0-9a-z]{8,40}\.(png|jpg|webp)$'
      or jsonb_typeof(p -> 'poster' -> 'width') is distinct from 'number'
      or jsonb_typeof(p -> 'poster' -> 'height') is distinct from 'number'
      or exists (select 1 from jsonb_object_keys(p -> 'poster') k where k not in ('path', 'width', 'height'))) then false
    when p ? 'poster' and (
      (p -> 'poster' ->> 'width')::numeric not between 1 and 10000
      or (p -> 'poster' ->> 'height')::numeric not between 1 and 10000) then false
    else true
  end;
$$;

alter table public.tournaments
  add column media jsonb not null default '{}'::jsonb
    constraint tournaments_media_check check (public.is_tournament_media(media));
comment on column public.tournaments.media is
  'Logo et affiche : chemins dans le bucket tournament-media ({ logo, poster: { path, width, height } }).';

-- Nouveau tournoi (création, duplication) : sans image. Modification : chaque chemin appartient au tournoi
-- (`<id>/…`) et le fichier existe dans le bucket.
create function public.check_tournament_media() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
begin
  if tg_op = 'INSERT' then
    new.media := '{}'::jsonb;
    return new;
  end if;
  -- Forme invalide : la contrainte tournaments_media_check la refuse.
  if new.media is not distinct from old.media or not public.is_tournament_media(new.media) then
    return new;
  end if;
  foreach v_path in array array_remove(array[new.media ->> 'logo', new.media -> 'poster' ->> 'path'], null) loop
    if split_part(v_path, '/', 1) <> new.id::text then
      raise exception 'Image d''un autre tournoi.' using errcode = '42501';
    end if;
    if v_path is distinct from old.media ->> 'logo' and v_path is distinct from old.media -> 'poster' ->> 'path'
      and not exists (select 1 from storage.objects o where o.bucket_id = 'tournament-media' and o.name = v_path) then
      raise exception 'Image introuvable : envoyez-la à nouveau.' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end;
$$;
create trigger tournaments_check_media before insert or update of media on public.tournaments
  for each row execute function public.check_tournament_media();

-- ---------- Stockage ----------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tournament-media', 'tournament-media', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Fichier `<tournoi>/(logo|poster)-<version>.<ext>` d'un tournoi dont on est organisateur ou co-organisateur.
create function public.can_manage_tournament_media(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_name is null
    or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(logo|poster)-[0-9a-z]{8,40}\.(png|jpg|webp)$' then
    return false;
  end if;
  return public.is_tournament_member(split_part(p_name, '/', 1)::uuid, array['organizer', 'co_organizer']::public.member_role[]);
end;
$$;
revoke execute on function public.can_manage_tournament_media(text) from public;
grant execute on function public.can_manage_tournament_media(text) to anon, authenticated;

create policy "Médias du tournoi : dépôt par l'organisation"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'tournament-media' and public.can_manage_tournament_media(name));
-- Lecture par l'API (liste, copie, suppression) : l'organisation. Le public lit par l'adresse publique du bucket.
create policy "Médias du tournoi : liste par l'organisation"
  on storage.objects for select to authenticated
  using (bucket_id = 'tournament-media' and public.can_manage_tournament_media(name));
create policy "Médias du tournoi : suppression par l'organisation"
  on storage.objects for delete to authenticated
  using (bucket_id = 'tournament-media' and public.can_manage_tournament_media(name));

-- ---------- Enregistrement --------------------------------------------------------------------------------

-- Enregistre (p_path) ou retire (p_path null) le logo ou l'affiche ; renvoie l'ancien chemin (à supprimer du
-- bucket par l'app). Organisateur et co-organisateurs.
create function public.set_tournament_media(
  p_tournament_id uuid, p_kind text, p_path text, p_width integer default null, p_height integer default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_media jsonb;
  v_old text;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs modifient le logo et l''affiche.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('logo', 'poster') then
    raise exception 'Image inconnue.' using errcode = '22023';
  end if;
  select media into v_media from public.tournaments where id = p_tournament_id for update;
  v_old := case p_kind when 'logo' then v_media ->> 'logo' else v_media -> 'poster' ->> 'path' end;
  if p_path is null then
    v_media := v_media - p_kind;
  elsif p_kind = 'logo' then
    v_media := v_media || jsonb_build_object('logo', p_path);
  else
    if p_width is null or p_height is null then
      raise exception 'Dimensions de l''affiche manquantes.' using errcode = '22023';
    end if;
    v_media := v_media || jsonb_build_object('poster', jsonb_build_object('path', p_path, 'width', p_width, 'height', p_height));
  end if;
  update public.tournaments set media = v_media where id = p_tournament_id;
  return case when v_old is distinct from p_path then v_old end;
end;
$$;
revoke execute on function public.set_tournament_media(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.set_tournament_media(uuid, text, text, integer, integer) to authenticated;

-- ---------- Lectures publiques : + media ------------------------------------------------------------------

create or replace function public.get_display_board(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_draws uuid[];
begin
  select * into t from public.tournaments where public_slug = p_slug;
  if not found then
    return null;
  end if;
  if t.status <> 'published' and not public.is_tournament_member(t.id) then
    return jsonb_build_object('published', false);
  end if;
  select coalesce(array_agg(d.id), '{}') into v_draws
  from public.draws d where d.tournament_id = t.id and d.teams_public;

  return jsonb_build_object(
    'published', t.status = 'published',
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
      'venue', t.venue, 'city', t.city, 'public_slug', t.public_slug,
      'player_score_entry', t.player_score_entry, 'display_settings', t.display_settings, 'media', t.media,
      'courts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position) order by c.position), '[]')
        from public.courts c where c.tournament_id = t.id),
      'tournament_days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'first_match_at', x.first_match_at, 'last_match_at', x.last_match_at) order by x.day), '[]')
        from public.tournament_days x where x.tournament_id = t.id),
      'draws', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.name, 'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
          'match_minutes', d.match_minutes, 'pool_count', d.pool_count, 'qualified_count', d.qualified_count,
          'points_per_win', d.points_per_win, 'points_per_draw', d.points_per_draw, 'points_per_loss', d.points_per_loss,
          'consolation', d.consolation, 'standing_rules', d.standing_rules,
          'draw_phase_formats', (
            select coalesce(jsonb_agg(jsonb_build_object('phase', f.phase, 'bracket', f.bracket, 'score_format', f.score_format)), '[]')
            from public.draw_phase_formats f where f.draw_id = d.id)
        )), '[]')
        from public.draws d where d.id = any (v_draws))
    ),
    'pools', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'draw_id', p.draw_id, 'position', p.position,
        'pool_teams', (
          select coalesce(jsonb_agg(jsonb_build_object('team_id', pt.team_id, 'position', pt.position)), '[]')
          from public.pool_teams pt where pt.pool_id = p.id)
      )), '[]')
      from public.pools p where p.draw_id = any (v_draws)),
    'teams', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'draw_id', x.draw_id, 'position', x.position, 'name', x.name, 'seed', x.seed,
        'team_players', (
          select coalesce(jsonb_agg(jsonb_build_object('full_name', pl.full_name, 'slot', pl.slot, 'seed', pl.seed)), '[]')
          from public.team_players pl where pl.team_id = x.id)
      )), '[]')
      from public.teams x where x.draw_id = any (v_draws) and x.status = 'confirmed'),
    'matches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'draw_id', m.draw_id, 'number', m.number, 'phase', m.phase, 'bracket', m.bracket,
        'pool_id', m.pool_id, 'round', m.round, 'slot', m.slot, 'team_a', m.team_a, 'team_b', m.team_b,
        'source_a', m.source_a, 'source_b', m.source_b, 'court_id', m.court_id, 'starts_at', m.starts_at,
        'duration_minutes', m.duration_minutes, 'status', m.status, 'score', m.score, 'winner', m.winner,
        'finish', m.finish, 'started_at', m.started_at
      ) order by m.draw_id, m.number), '[]')
      from public.matches m where m.draw_id = any (v_draws))
  );
end;
$$;

create or replace function public.get_public_tournament(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_uid uuid := (select auth.uid());
  v_draws uuid[];
begin
  select * into t from public.tournaments where public_slug = lower(btrim(p_slug));
  if not found then
    return null;
  end if;
  if t.status <> 'published' and not public.is_tournament_member(t.id) then
    return jsonb_build_object('published', false);
  end if;
  select coalesce(array_agg(d.id), '{}') into v_draws
  from public.draws d where d.tournament_id = t.id and d.teams_public;

  return jsonb_build_object(
    'published', t.status = 'published',
    'visibility', t.visibility,
    'my_role', (select m.role from public.tournament_members m where m.tournament_id = t.id and m.user_id = v_uid),
    'following', v_uid is not null and exists (
      select 1 from public.tournament_follows f where f.tournament_id = t.id and f.user_id = v_uid),
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
      'venue', t.venue, 'city', t.city, 'organizer_name', t.organizer_name, 'public_slug', t.public_slug,
      'player_score_entry', t.player_score_entry, 'public_page', t.public_page, 'media', t.media,
      'courts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position) order by c.position), '[]')
        from public.courts c where c.tournament_id = t.id),
      'tournament_days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'first_match_at', x.first_match_at, 'last_match_at', x.last_match_at) order by x.day), '[]')
        from public.tournament_days x where x.tournament_id = t.id),
      'draws', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.name, 'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
          'match_minutes', d.match_minutes, 'pool_count', d.pool_count, 'qualified_count', d.qualified_count,
          'points_per_win', d.points_per_win, 'points_per_draw', d.points_per_draw, 'points_per_loss', d.points_per_loss,
          'consolation', d.consolation, 'standing_rules', d.standing_rules,
          'draw_phase_formats', (
            select coalesce(jsonb_agg(jsonb_build_object('phase', f.phase, 'bracket', f.bracket, 'score_format', f.score_format)), '[]')
            from public.draw_phase_formats f where f.draw_id = d.id)
        )), '[]')
        from public.draws d where d.id = any (v_draws))
    ),
    -- Tous les tableaux, en nombres seulement (liste des tableaux, en-tête, onglet Équipes).
    'draw_list', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
        'teams_public', d.teams_public, 'team_count', d.team_count, 'pool_count', d.pool_count,
        'qualified_count', d.qualified_count,
        'confirmed_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'confirmed'),
        'matches_total', (select count(*) from public.matches m where m.draw_id = d.id and m.status <> 'cancelled'),
        'matches_done', (select count(*) from public.matches m where m.draw_id = d.id and m.status = 'finished'),
        'knockout_started', exists (
          select 1 from public.matches m where m.draw_id = d.id and m.pool_id is null and m.status in ('in_progress', 'finished')),
        'finished', exists (
          select 1 from public.matches m where m.draw_id = d.id and m.pool_id is null and m.bracket = 'main'
            and m.phase = 'r2' and m.status = 'finished')
      ) order by d.starts_on, d.name), '[]')
      from public.draws d where d.tournament_id = t.id),
    'pools', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'draw_id', p.draw_id, 'position', p.position,
        'pool_teams', (
          select coalesce(jsonb_agg(jsonb_build_object('team_id', pt.team_id, 'position', pt.position)), '[]')
          from public.pool_teams pt where pt.pool_id = p.id)
      )), '[]')
      from public.pools p where p.draw_id = any (v_draws)),
    'teams', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'draw_id', x.draw_id, 'position', x.position, 'name', x.name, 'seed', x.seed,
        'mine', v_uid is not null and x.registered_by = v_uid,
        'team_players', (
          select coalesce(jsonb_agg(jsonb_build_object('full_name', pl.full_name, 'slot', pl.slot, 'seed', pl.seed)), '[]')
          from public.team_players pl where pl.team_id = x.id)
      )), '[]')
      from public.teams x where x.draw_id = any (v_draws) and x.status = 'confirmed'),
    'matches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'draw_id', m.draw_id, 'number', m.number, 'phase', m.phase, 'bracket', m.bracket,
        'pool_id', m.pool_id, 'round', m.round, 'slot', m.slot, 'team_a', m.team_a, 'team_b', m.team_b,
        'source_a', m.source_a, 'source_b', m.source_b, 'court_id', m.court_id, 'starts_at', m.starts_at,
        'duration_minutes', m.duration_minutes, 'status', m.status, 'score', m.score, 'winner', m.winner,
        'finish', m.finish, 'started_at', m.started_at
      ) order by m.draw_id, m.number), '[]')
      from public.matches m where m.draw_id = any (v_draws))
  );
end;
$$;

create or replace function public.get_team_link_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  l public.tournament_links;
  t public.tournaments%rowtype;
  v_role public.member_role;
begin
  l := public.find_team_link(p_code);
  if l.id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into t from public.tournaments where id = l.tournament_id;
  select m.role into v_role from public.tournament_members m
  where m.tournament_id = t.id and m.user_id = (select auth.uid()) and public.is_tournament_member(t.id);
  return jsonb_build_object(
    'status', case when not l.enabled then 'disabled' when not public.link_access_open(t.ends_on) then 'expired' else 'ok' end,
    'role', l.role,
    'pin_required', l.pin_required,
    'tournament_id', t.id,
    'tournament_name', t.name,
    'media', t.media,
    'sport', t.sport,
    'starts_on', t.starts_on,
    'ends_on', t.ends_on,
    'valid_until', t.ends_on + 1,
    'my_role', v_role
  );
end;
$$;
