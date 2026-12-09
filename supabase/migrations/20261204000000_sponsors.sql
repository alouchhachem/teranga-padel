-- =============================================================================
-- Sponsors du tournoi (offre Compétition ; maquettes Sponsors-Reglages, Ecran-Sponsors, Ecran-Partenaires,
-- Public-Sponsors, Visuel-Sponsors-Story / -Carre).
--
--   tournament_sponsors : sponsors d'un tournoi (12 au plus) : nom (60 caractères), lien https facultatif, logo
--                  facultatif (`<tournoi>/sponsor-<version>.png` dans le bucket public `tournament-media`, avec ses
--                  dimensions), ordre d'affichage, sponsor principal (un seul : « Présenté par »).
--   courts         : + sponsor_id (facultatif, sponsor du même tournoi ; retiré si le sponsor est supprimé). Le
--                  terrain s'affiche alors « Court Teranga Sport » (`court_label`, même règle que
--                  `courtLabel` de @tournois/core) partout, y compris dans le texte des notifications d'appel.
--   tournaments    : + sponsor_display (jsonb, `{}` = tout affiché) : band (bandeau de l'écran TV), header
--                  (« Présenté par »), page (bloc « Nos partenaires »), visuals (visuels à partager), emails
--                  (ligne des e-mails). L'écran « Partenaires » de la rotation est un écran de l'affichage :
--                  `display_settings.screens.partners` (les deux réglages écrivent la même valeur).
--   Écritures      : fonctions seulement (organisateur et co-organisateurs, co-organisateur par lien compris) :
--                  save_sponsor, set_sponsor_logo, delete_sponsor, reorder_sponsors, set_main_sponsor,
--                  set_court_sponsor, set_sponsor_display. Lecture directe : comme les terrains (RLS) ; lecture
--                  publique : get_public_tournament et get_display_board (+ sponsors, sponsor_display,
--                  courts.sponsor_id).
--   Stockage       : mêmes règles que le logo et l'affiche (`can_manage_tournament_media` accepte `sponsor-…`) ;
--                  fichiers retirés par l'app avec le sponsor, avec le tournoi (dossier entier) et à la
--                  suppression du compte ; la tâche de nuit retire aussi les fichiers du bucket qu'aucune ligne ne
--                  référence depuis plus d'un jour (sponsor supprimé sans son fichier, envoi abandonné).
--   Duplication    : sponsors recopiés (nom, lien, ordre, principal, terrains) ; les logos sont recopiés par
--                  l'API Storage puis enregistrés par `set_sponsor_logo` (packages/supabase), comme le logo du
--                  tournoi.
--   E-mails        : take_notification_emails et take_gallery_reminders renvoient les sponsors (nom, logo) si
--                  l'option `emails` est active.
-- Les offres ne sont pas encore appliquées : aucun blocage par offre (point d'accroche : `PLANS`, fonctionnalité
-- « sponsors » de l'offre Compétition, @tournois/core).
-- =============================================================================

-- ---------- Sponsors ---------------------------------------------------------------------------------------

create table public.tournament_sponsors (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null constraint tournament_sponsors_name_check check (char_length(name) between 1 and 60 and name = btrim(name)),
  url text constraint tournament_sponsors_url_check check (
    url is null or (char_length(url) <= 300 and url ~ '^https://[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')),
  logo_path text constraint tournament_sponsors_logo_check check (
    logo_path is null or logo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/sponsor-[0-9a-z]{8,40}\.(png|jpg|webp)$'),
  logo_width integer constraint tournament_sponsors_logo_width_check check (logo_width between 1 and 10000),
  logo_height integer constraint tournament_sponsors_logo_height_check check (logo_height between 1 and 10000),
  position integer not null default 0,
  is_main boolean not null default false,
  created_at timestamptz not null default now(),
  constraint tournament_sponsors_logo_size_check check ((logo_path is null) = (logo_width is null) and (logo_path is null) = (logo_height is null)),
  constraint tournament_sponsors_tournament_id_unique unique (tournament_id, id)
);
comment on table public.tournament_sponsors is
  'Sponsors du tournoi : nom, lien, logo (bucket tournament-media), ordre, sponsor principal (« Présenté par »).';
create index tournament_sponsors_tournament_idx on public.tournament_sponsors (tournament_id, position);
create unique index tournament_sponsors_one_main on public.tournament_sponsors (tournament_id) where is_main;

alter table public.tournament_sponsors enable row level security;
-- Lecture : comme les terrains (tournoi publié et public, ou membre) ; écriture par les fonctions seulement.
create policy "Sponsors visibles avec le tournoi"
  on public.tournament_sponsors for select to anon, authenticated
  using (public.is_tournament_public(tournament_id) or public.is_tournament_member(tournament_id));
revoke all on public.tournament_sponsors from anon, authenticated;
grant select on public.tournament_sponsors to anon, authenticated;

-- Logo : chemin du tournoi, fichier présent dans le bucket (comme `check_tournament_media`).
create function public.check_sponsor_logo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.logo_path is null or (tg_op = 'UPDATE' and new.logo_path is not distinct from old.logo_path) then
    return new;
  end if;
  if split_part(new.logo_path, '/', 1) <> new.tournament_id::text then
    raise exception 'Image d''un autre tournoi.' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'tournament-media' and o.name = new.logo_path) then
    raise exception 'Image introuvable : envoyez-la à nouveau.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger tournament_sponsors_check_logo before insert or update of logo_path on public.tournament_sponsors
  for each row execute function public.check_sponsor_logo();

-- ---------- Terrains sponsorisés ---------------------------------------------------------------------------

alter table public.courts add column sponsor_id uuid;
alter table public.courts add constraint courts_sponsor_fkey foreign key (tournament_id, sponsor_id)
  references public.tournament_sponsors (tournament_id, id) on delete set null (sponsor_id);
create index courts_sponsor_idx on public.courts (sponsor_id) where sponsor_id is not null;
comment on column public.courts.sponsor_id is 'Sponsor du terrain (facultatif) : nom affiché « Court <sponsor> » (court_label).';

-- Nom affiché d'un terrain sponsorisé (même règle que `courtLabel`, @tournois/core) :
--   « Court 1 » (un mot + un numéro) sponsorisé par Teranga Sport → « Court Teranga Sport » ;
--   un autre nom (« Central »), ou un sponsor sur plusieurs terrains → « Central · Teranga Sport ».
-- Le nom du terrain est une donnée (jamais traduite) : le mot « Court », « Pista », « Terrain »… vient de lui.
create function public.court_label(p_name text, p_sponsor text, p_shared boolean default false) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_sponsor is null or btrim(p_sponsor) = '' then p_name
    when not coalesce(p_shared, false) and p_name ~ '^[^[:space:]]+[[:space:]]+[0-9]+$'
      then substring(p_name from '^([^[:space:]]+)') || ' ' || p_sponsor
    else p_name || ' · ' || p_sponsor
  end;
$$;

create function public.court_display_name(p_court_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select public.court_label(c.name, s.name,
    (select count(*) from public.courts o where o.tournament_id = c.tournament_id and o.sponsor_id = c.sponsor_id) > 1)
  from public.courts c left join public.tournament_sponsors s on s.id = c.sponsor_id
  where c.id = p_court_id;
$$;
revoke execute on function public.court_display_name(uuid) from public, anon, authenticated;

-- ---------- Où les afficher --------------------------------------------------------------------------------

create function public.is_sponsor_display(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and jsonb_typeof(p) = 'object'
    and not exists (select 1 from jsonb_object_keys(p) k where k not in ('band', 'header', 'page', 'visuals', 'emails'))
    and not exists (select 1 from jsonb_each(p) e where jsonb_typeof(e.value) <> 'boolean');
$$;

alter table public.tournaments
  add column sponsor_display jsonb not null default '{}'::jsonb
    constraint tournaments_sponsor_display_check check (public.is_sponsor_display(sponsor_display));
comment on column public.tournaments.sponsor_display is
  'Où afficher les sponsors ({} = partout) : band, header, page, visuals, emails. Écran « Partenaires » : display_settings.screens.partners.';

-- Option active (absente = active).
create function private.sponsor_display_on(p jsonb, p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((p ->> p_key)::boolean, true);
$$;

-- ---------- Stockage : logos des sponsors -------------------------------------------------------------------

create or replace function public.can_manage_tournament_media(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_name is null
    or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(logo|poster|sponsor)-[0-9a-z]{8,40}\.(png|jpg|webp)$' then
    return false;
  end if;
  return public.is_tournament_member(split_part(p_name, '/', 1)::uuid, array['organizer', 'co_organizer']::public.member_role[]);
end;
$$;

-- ---------- Écritures (organisateur et co-organisateurs) ----------------------------------------------------

create function private.require_sponsor_manager(p_tournament_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_tournament_id is null
    or not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs gèrent les sponsors.' using errcode = '42501';
  end if;
end;
$$;

-- Crée (p_sponsor_id null) ou modifie un sponsor (nom, lien). Renvoie son id. 12 sponsors au plus.
create function public.save_sponsor(p_tournament_id uuid, p_sponsor_id uuid, p_name text, p_url text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  perform private.require_sponsor_manager(p_tournament_id);
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Nom du sponsor : 1 à 60 caractères.' using errcode = '23514';
  end if;
  if p_sponsor_id is null then
    perform 1 from public.tournaments where id = p_tournament_id for update;
    if (select count(*) from public.tournament_sponsors s where s.tournament_id = p_tournament_id) >= 12 then
      raise exception 'Douze sponsors au plus par tournoi.' using errcode = 'P0001';
    end if;
    insert into public.tournament_sponsors (tournament_id, name, url, position)
    values (p_tournament_id, v_name, v_url,
      (select coalesce(max(s.position), -1) + 1 from public.tournament_sponsors s where s.tournament_id = p_tournament_id))
    returning id into v_id;
  else
    update public.tournament_sponsors s set name = v_name, url = v_url
    where s.id = p_sponsor_id and s.tournament_id = p_tournament_id
    returning s.id into v_id;
    if v_id is null then
      raise exception 'Sponsor introuvable.' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

-- Enregistre (p_path) ou retire (p_path null) le logo d'un sponsor ; renvoie l'ancien chemin (à retirer du bucket).
create function public.set_sponsor_logo(p_sponsor_id uuid, p_path text, p_width integer default null, p_height integer default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  s public.tournament_sponsors;
begin
  select * into s from public.tournament_sponsors where id = p_sponsor_id for update;
  perform private.require_sponsor_manager(s.tournament_id);
  if p_path is not null and (p_width is null or p_height is null) then
    raise exception 'Dimensions du logo manquantes.' using errcode = '22023';
  end if;
  update public.tournament_sponsors set logo_path = p_path,
    logo_width = case when p_path is null then null else p_width end,
    logo_height = case when p_path is null then null else p_height end
  where id = s.id;
  return case when s.logo_path is distinct from p_path then s.logo_path end;
end;
$$;

-- Supprime un sponsor (ses terrains redeviennent sans sponsor) ; renvoie le chemin de son logo (à retirer).
create function public.delete_sponsor(p_sponsor_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s public.tournament_sponsors;
begin
  select * into s from public.tournament_sponsors where id = p_sponsor_id;
  perform private.require_sponsor_manager(s.tournament_id);
  delete from public.tournament_sponsors where id = s.id;
  return s.logo_path;
end;
$$;

-- Nouvel ordre : tous les sponsors du tournoi, chacun une fois.
create function public.reorder_sponsors(p_tournament_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_sponsor_manager(p_tournament_id);
  if p_ids is null
    or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
    or (select array_agg(s.id order by s.id) from public.tournament_sponsors s where s.tournament_id = p_tournament_id)
       is distinct from (select array_agg(x order by x) from unnest(p_ids) x) then
    raise exception 'Ordre des sponsors invalide : rechargez la page.' using errcode = '22023';
  end if;
  update public.tournament_sponsors s set position = x.ord - 1
  from unnest(p_ids) with ordinality as x (id, ord)
  where s.id = x.id and s.tournament_id = p_tournament_id;
end;
$$;

-- Sponsor principal (« Présenté par ») : un seul ; null le retire.
create function public.set_main_sponsor(p_tournament_id uuid, p_sponsor_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_sponsor_manager(p_tournament_id);
  if p_sponsor_id is not null and not exists (
    select 1 from public.tournament_sponsors s where s.id = p_sponsor_id and s.tournament_id = p_tournament_id) then
    raise exception 'Sponsor introuvable.' using errcode = 'P0002';
  end if;
  update public.tournament_sponsors s set is_main = false
  where s.tournament_id = p_tournament_id and s.is_main and s.id is distinct from p_sponsor_id;
  update public.tournament_sponsors s set is_main = true where s.id = p_sponsor_id and not s.is_main;
end;
$$;

-- Sponsor d'un terrain (null : aucun).
create function public.set_court_sponsor(p_court_id uuid, p_sponsor_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
begin
  select c.tournament_id into v_tournament from public.courts c where c.id = p_court_id;
  perform private.require_sponsor_manager(v_tournament);
  if p_sponsor_id is not null and not exists (
    select 1 from public.tournament_sponsors s where s.id = p_sponsor_id and s.tournament_id = v_tournament) then
    raise exception 'Sponsor introuvable.' using errcode = 'P0002';
  end if;
  update public.courts set sponsor_id = p_sponsor_id where id = p_court_id;
end;
$$;

-- « Où les afficher » : options (jsonb) et écran « Partenaires » de la rotation (display_settings.screens.partners).
create function public.set_sponsor_display(p_tournament_id uuid, p_display jsonb, p_partners_screen boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_settings jsonb;
begin
  perform private.require_sponsor_manager(p_tournament_id);
  if not public.is_sponsor_display(coalesce(p_display, 'null'::jsonb)) or p_partners_screen is null then
    raise exception 'Réglages des sponsors invalides.' using errcode = '22023';
  end if;
  select coalesce(display_settings, '{}'::jsonb) into v_settings from public.tournaments where id = p_tournament_id for update;
  v_settings := v_settings || jsonb_build_object('screens',
    (case when jsonb_typeof(v_settings -> 'screens') = 'object' then v_settings -> 'screens' else '{}'::jsonb end)
    || jsonb_build_object('partners', p_partners_screen));
  update public.tournaments set sponsor_display = p_display, display_settings = v_settings where id = p_tournament_id;
end;
$$;

revoke execute on function public.save_sponsor(uuid, uuid, text, text) from public, anon;
revoke execute on function public.set_sponsor_logo(uuid, text, integer, integer) from public, anon;
revoke execute on function public.delete_sponsor(uuid) from public, anon;
revoke execute on function public.reorder_sponsors(uuid, uuid[]) from public, anon;
revoke execute on function public.set_main_sponsor(uuid, uuid) from public, anon;
revoke execute on function public.set_court_sponsor(uuid, uuid) from public, anon;
revoke execute on function public.set_sponsor_display(uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_sponsor(uuid, uuid, text, text) to authenticated;
grant execute on function public.set_sponsor_logo(uuid, text, integer, integer) to authenticated;
grant execute on function public.delete_sponsor(uuid) to authenticated;
grant execute on function public.reorder_sponsors(uuid, uuid[]) to authenticated;
grant execute on function public.set_main_sponsor(uuid, uuid) to authenticated;
grant execute on function public.set_court_sponsor(uuid, uuid) to authenticated;
grant execute on function public.set_sponsor_display(uuid, jsonb, boolean) to authenticated;

-- ---------- Lectures publiques et e-mails -------------------------------------------------------------------

-- Sponsors d'un tournoi, dans l'ordre choisi (les écrans mettent le principal en avant).
create function private.public_sponsors(p_tournament_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'name', s.name, 'url', s.url, 'logo_path', s.logo_path, 'logo_width', s.logo_width,
    'logo_height', s.logo_height, 'position', s.position, 'is_main', s.is_main
  ) order by s.position, s.created_at), '[]'::jsonb)
  from public.tournament_sponsors s where s.tournament_id = p_tournament_id;
$$;

-- Sponsors des e-mails (principal d'abord) si l'option est active, sinon [].
create function private.email_sponsors(p_tournament_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.sponsor_display_on(t.sponsor_display, 'emails') then (
    select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'logo', s.logo_path) order by s.is_main desc, s.position, s.created_at), '[]'::jsonb)
    from public.tournament_sponsors s where s.tournament_id = t.id)
  else '[]'::jsonb end
  from public.tournaments t where t.id = p_tournament_id;
$$;

-- get_display_board / get_public_tournament : + sponsors, sponsor_display et sponsor de chaque terrain.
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
      'sponsor_display', t.sponsor_display, 'sponsors', private.public_sponsors(t.id),
      'courts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position, 'sponsor_id', c.sponsor_id) order by c.position), '[]')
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
      'sponsor_display', t.sponsor_display, 'sponsors', private.public_sponsors(t.id),
      'courts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position, 'sponsor_id', c.sponsor_id) order by c.position), '[]')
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

-- ---------- Appels : nom affiché du terrain dans le texte des notifications et des e-mails -----------------
create or replace function private.create_call(p_match_id uuid, p_kind text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
  t public.tournaments;
  v_call uuid;
  v_number integer;
  v_court text;
  v_draw text;
  v_time text;
  v_teams text;
  v_minutes integer;
  v_title text;
  v_body text;
  v_params jsonb;
  v_ids uuid[] := '{}';
  x record;
begin
  select * into m from public.matches where id = p_match_id;
  select tt.* into t from public.tournaments tt join public.draws d on d.tournament_id = tt.id where d.id = m.draw_id;
  select count(*) + 1 into v_number from public.match_calls c where c.match_id = m.id and c.kind = p_kind;
  insert into public.match_calls (tournament_id, match_id, kind, number, scheduled_at, created_by, created_by_name)
  values (t.id, m.id, p_kind, v_number, m.starts_at, p_user, case when p_user is null then null else public.staff_name(t.id, p_user) end)
  returning id into v_call;

  v_court := case when m.court_id is null then null else public.court_display_name(m.court_id) end;
  select d.name into v_draw from public.draws d where d.id = m.draw_id;
  v_time := case when m.starts_at is null then null else to_char(m.starts_at at time zone 'Europe/Paris', 'HH24:MI') end;
  v_teams := private.team_label(m.team_a) || ' – ' || private.team_label(m.team_b);
  v_minutes := greatest(1, ceil(extract(epoch from (m.starts_at - now())) / 60)::integer);
  v_params := jsonb_build_object('court', coalesce(v_court, ''), 'draw', v_draw, 'time', coalesce(v_time, ''), 'teams', v_teams, 'minutes', v_minutes);
  if p_kind = 'reminder' then
    v_title := 'reminderTitle';
    v_body := case when v_court is null then 'reminderBodyNoCourt' else 'reminderBody' end;
  else
    v_title := case when v_number > 1 then 'recallTitle' else 'callTitle' end || case when v_court is null then 'NoCourt' else '' end;
    v_body := case when v_time is null then 'callBodyNoTime' else 'callBody' end;
  end if;
  for x in select * from private.match_recipients(m.id) loop
    v_ids := v_ids || private.add_delivery(t, v_call, null, x.team_id, x.user_id, x.label, v_title, v_body, v_params,
      jsonb_build_object('type', 'call', 'slug', t.public_slug, 'matchId', m.id, 'tournamentId', t.id));
  end loop;
  perform private.dispatch_deliveries(v_ids);
  return v_call;
end;
$$;

-- ---------- E-mails : sponsors (si l'option est active) ----------------------------------------------------
create or replace function public.take_notification_emails(p_secrets uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if p_secrets is null or cardinality(p_secrets) = 0 or cardinality(p_secrets) > 500 then
    return '[]'::jsonb;
  end if;
  with taken as (
    update public.notification_deliveries d set status = 'sending', updated_at = now()
    where d.email_secret = any (p_secrets) and d.channel = 'email' and d.status = 'pending' and d.created_at > now() - interval '1 hour'
    returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'secret', x.email_secret, 'email', u.email, 'locale', x.locale, 'title', x.title, 'body', x.body,
    'kind', x.data ->> 'type', 'slug', t.public_slug, 'match_id', x.data ->> 'matchId', 'tournament', t.name, 'reason', x.reason,
    'sponsors', private.email_sponsors(t.id)
  )), '[]'::jsonb) into v
  from taken x join auth.users u on u.id = x.user_id join public.tournaments t on t.id = x.tournament_id;
  return v;
end;
$$;

create or replace function public.take_gallery_reminders(p_limit integer default 200) returns jsonb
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
    'sponsors', private.email_sponsors(t.id),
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

-- ---------- Duplication : sponsors recopiés (sans logo : fichiers recopiés ensuite par l'API Storage) --------
create or replace function public.duplicate_tournament(p_source_id uuid, p_name text, p_starts_on date, p_copy_teams boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  s public.tournaments;
  v_shift integer;
  v_id uuid := gen_random_uuid();
  v_draw public.draws;
  v_new_draw uuid;
  v_map jsonb := '{}'::jsonb;
  v_team public.teams;
  v_new_team uuid;
  v_settings jsonb;
  v_sponsors jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour créer un tournoi.' using errcode = '42501';
  end if;
  select * into s from public.tournaments where id = p_source_id;
  if not found or not public.is_tournament_member(s.id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas dupliquer ce tournoi.' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 3 and 80 then
    raise exception 'Nom du tournoi : 3 à 80 caractères.' using errcode = '23514';
  end if;
  if p_starts_on is null then
    raise exception 'Choisissez la date de début du nouveau tournoi.' using errcode = '23514';
  end if;
  v_shift := p_starts_on - s.starts_on;

  -- Toutes les colonnes du tournoi (options et réglages compris), sauf l'identité, le statut et l'adresse.
  insert into public.tournaments
  select (jsonb_populate_record(null::public.tournaments, to_jsonb(s) || jsonb_build_object(
    'id', v_id,
    'owner_id', v_uid,
    'name', btrim(p_name),
    'starts_on', s.starts_on + v_shift,
    'ends_on', s.ends_on + v_shift,
    'status', 'draft',
    'public_slug', substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    'created_at', now(),
    'updated_at', now()
  ))).*;

  insert into public.tournament_days (tournament_id, day, first_match_at, last_match_at)
  select v_id, x.day + v_shift, x.first_match_at, x.last_match_at
  from public.tournament_days x where x.tournament_id = s.id;

  -- Sponsors (nom, lien, ordre, principal) ; logos recopiés ensuite par l'app (copie du fichier + set_sponsor_logo).
  select coalesce(jsonb_object_agg(x.id::text, gen_random_uuid()::text), '{}'::jsonb) into v_sponsors
  from public.tournament_sponsors x where x.tournament_id = s.id;
  insert into public.tournament_sponsors (id, tournament_id, name, url, position, is_main)
  select (v_sponsors ->> x.id::text)::uuid, v_id, x.name, x.url, x.position, x.is_main
  from public.tournament_sponsors x where x.tournament_id = s.id;

  insert into public.courts
  select (jsonb_populate_record(null::public.courts, to_jsonb(c) || jsonb_build_object(
    'id', gen_random_uuid(), 'tournament_id', v_id, 'created_at', now(),
    'sponsor_id', v_sponsors -> (c.sponsor_id::text)))).*
  from public.courts c where c.tournament_id = s.id;

  for v_draw in select * from public.draws where tournament_id = s.id order by created_at, id loop
    v_new_draw := gen_random_uuid();
    v_map := v_map || jsonb_build_object(v_draw.id::text, v_new_draw::text);
    -- Toutes les colonnes du tableau (formats, qualifiés, consolante, durée, visibilité, prix, options…).
    insert into public.draws
    select (jsonb_populate_record(null::public.draws, to_jsonb(v_draw) || jsonb_build_object(
      'id', v_new_draw,
      'tournament_id', v_id,
      'starts_on', v_draw.starts_on + v_shift,
      'ends_on', v_draw.ends_on + v_shift,
      'registration_closes_at', v_draw.registration_closes_at + make_interval(days => v_shift),
      'created_at', now(),
      'updated_at', now()
    ))).*;
    insert into public.draw_phase_formats
    select (jsonb_populate_record(null::public.draw_phase_formats, to_jsonb(f) || jsonb_build_object('draw_id', v_new_draw))).*
    from public.draw_phase_formats f where f.draw_id = v_draw.id;

    if coalesce(p_copy_teams, false) then
      for v_team in select * from public.teams where draw_id = v_draw.id and status = 'confirmed' order by position loop
        insert into public.teams (draw_id, position, name, seed, status)
        values (v_new_draw, v_team.position, v_team.name, v_team.seed, 'confirmed')
        returning id into v_new_team;
        insert into public.team_players (team_id, slot, full_name, seed)
        select v_new_team, p.slot, p.full_name, p.seed from public.team_players p where p.team_id = v_team.id;
      end loop;
    end if;
  end loop;

  -- Réglages qui citent des tableaux : nouveaux identifiants. Pronostics désactivés.
  select coalesce(t.display_settings, '{}'::jsonb) into v_settings from public.tournaments t where t.id = v_id;
  if jsonb_typeof(v_settings -> 'standingsDrawIds') = 'array' then
    v_settings := jsonb_set(v_settings, '{standingsDrawIds}', (
      select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
      from jsonb_array_elements(v_settings -> 'standingsDrawIds') x where v_map ? (x #>> '{}')));
  end if;
  update public.tournaments t set
    display_settings = v_settings,
    predictions = coalesce(s.predictions, '{}'::jsonb) || jsonb_build_object(
      'enabled', false,
      'drawIds', (
        select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
        from jsonb_array_elements(case when jsonb_typeof(s.predictions -> 'drawIds') = 'array' then s.predictions -> 'drawIds' else '[]'::jsonb end) x
        where v_map ? (x #>> '{}')))
  where t.id = v_id;

  return v_id;
end;
$$;

-- ---------- Nuit : fichiers de `tournament-media` sans référence ------------------------------------------
-- En plus des fichiers d'un tournoi supprimé : ceux qu'aucune ligne ne référence (logo ou affiche remplacé,
-- sponsor supprimé, dont le fichier n'a pas pu être retiré ; envoi abandonné), après un jour (jamais un fichier
-- en cours d'envoi ou de duplication).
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
      and (
        not exists (select 1 from public.tournaments t where t.id::text = split_part(o.name, '/', 1))
        or (o.created_at < now() - interval '1 day'
          and not exists (
            select 1 from public.tournaments t
            where t.id::text = split_part(o.name, '/', 1)
              and o.name in (t.media ->> 'logo', t.media -> 'poster' ->> 'path'))
          and not exists (select 1 from public.tournament_sponsors x where x.logo_path = o.name)))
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
