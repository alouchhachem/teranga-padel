-- =============================================================================
-- Lot 1 : tournois, tableaux et équipes (multisport)
--
--   tournaments ─┬─ tournament_days     (plage horaire jour par jour)
--                ├─ courts              (terrains nommés librement)
--                ├─ tournament_members  (organisateur, co-organisateurs, arbitres)
--                └─ draws (tableaux) ─┬─ draw_phase_formats (format de score par phase, jsonb)
--                                     └─ teams ── team_players
--
-- Règles d'accès (RLS) :
--   * membres du tournoi : organizer / co_organizer = lecture + écriture, referee = lecture seule ;
--   * public (anon + authenticated) : tournois publiés ET publics, leurs jours, terrains, tableaux
--     et formats ; équipes et joueurs seulement si le tableau a `teams_public` ;
--   * tournois privés : membres uniquement (l'accès par lien arrive au lot 5).
-- La logique de poids / têtes de série est dupliquée en TypeScript (@tournois/core, rankTeams).
-- =============================================================================

-- ---------- Énumérations ----------------------------------------------------

-- Mêmes identifiants que SPORTS dans @tournois/core.
create type public.sport as enum ('football', 'basketball', 'handball', 'volleyball', 'tennis', 'padel', 'rugby');
create type public.tournament_visibility as enum ('public', 'private');
create type public.tournament_status as enum ('draft', 'published');
create type public.member_role as enum ('organizer', 'co_organizer', 'referee');
-- single / double : tennis, padel (1 ou 2 joueurs) ; team : sports collectifs (équipe nommée).
create type public.draw_kind as enum ('single', 'double', 'team');
-- r64 = 32es de finale, r32 = 16es, r16 = 8es, r8 = quarts, r4 = demies, r2 = finale.
create type public.draw_phase as enum ('poules', 'barrages', 'r64', 'r32', 'r16', 'r8', 'r4', 'r2');

-- Sports joués par des joueurs (simple / double, seed par joueur, point décisif).
create function public.is_players_sport(p_sport public.sport) returns boolean
language sql immutable set search_path = '' as $$
  select p_sport in ('tennis', 'padel');
$$;

-- ---------- Tables ----------------------------------------------------------

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 80),
  sport public.sport not null,
  organizer_name text check (organizer_name is null or char_length(organizer_name) <= 80),
  starts_on date not null,
  ends_on date not null,
  venue text not null check (char_length(btrim(venue)) between 2 and 120),
  city text not null check (char_length(btrim(city)) between 2 and 80),
  visibility public.tournament_visibility not null default 'public',
  status public.tournament_status not null default 'draft',
  default_match_minutes integer not null default 60 check (default_match_minutes between 5 and 240),
  -- Identifiant court des liens publics (lot 5).
  public_slug text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
    check (public_slug ~ '^[a-z0-9-]{4,64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tournaments_dates_check check (ends_on >= starts_on and ends_on - starts_on <= 365)
);
create index tournaments_owner_idx on public.tournaments (owner_id);
create index tournaments_public_idx on public.tournaments (starts_on) where status = 'published' and visibility = 'public';

comment on table public.tournaments is 'Tournoi : un sport, des dates, un lieu, des terrains et des tableaux.';

-- Une ligne par jour du tournoi ; tenue à jour automatiquement quand les dates changent.
create table public.tournament_days (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  day date not null,
  first_match_at time not null default '09:00',
  last_match_at time not null default '21:00',
  primary key (tournament_id, day),
  constraint tournament_days_hours_check check (last_match_at > first_match_at)
);

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  -- Différée : permet d'échanger deux noms dans une même transaction.
  constraint courts_name_unique unique (tournament_id, name) deferrable initially deferred
);
create index courts_tournament_idx on public.courts (tournament_id, position);

create table public.tournament_members (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);
create index tournament_members_user_idx on public.tournament_members (user_id);

-- Tableau (catégorie) : P50 Hommes, U11…
create table public.draws (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind public.draw_kind not null,
  starts_on date not null,
  ends_on date not null,
  team_count integer not null check (team_count between 2 and 128),
  pool_count integer not null default 1,
  qualified_count integer not null,
  points_per_win integer not null default 3 check (points_per_win between 0 and 10),
  points_per_draw integer not null default 0 check (points_per_draw between 0 and 10),
  points_per_loss integer not null default 0 check (points_per_loss between 0 and 10),
  match_minutes integer not null default 60 check (match_minutes between 5 and 240),
  match_margin_minutes integer not null default 10 check (match_margin_minutes between 0 and 60),
  golden_point boolean not null default false,
  teams_public boolean not null default true,
  registration_manual boolean not null default true,
  registration_link boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint draws_dates_check check (ends_on >= starts_on),
  constraint draws_pools_check check (pool_count >= 1 and pool_count * 2 <= team_count),
  constraint draws_qualified_check check (qualified_count between 2 and team_count)
);
create index draws_tournament_idx on public.draws (tournament_id, starts_on);

-- Format de score d'une phase : objet typé validé par zod côté app (scoreFormatSchema).
create table public.draw_phase_formats (
  draw_id uuid not null references public.draws (id) on delete cascade,
  phase public.draw_phase not null,
  score_format jsonb not null check (
    jsonb_typeof(score_format) = 'object'
    and score_format ->> 'type' in ('sets_games', 'super_tiebreak', 'sets_points', 'timed')
  ),
  primary key (draw_id, phase)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws (id) on delete cascade,
  -- Ordre d'ajout (départage des équipes sans poids).
  position integer not null,
  -- Obligatoire pour les sports collectifs ; facultatif en tennis/padel (affichage = joueurs).
  name text check (name is null or char_length(btrim(name)) between 1 and 80),
  -- Classement de l'équipe (sports collectifs uniquement), plus petit = plus fort.
  seed integer check (seed is null or seed >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teams_position_unique unique (draw_id, position)
);

create table public.team_players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  -- 1 (simple) ; 1-2 (double) ; 1-50 (liste facultative d'une équipe).
  slot integer not null check (slot between 1 and 50),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  -- Classement du joueur (tennis/padel uniquement), plus petit = plus fort.
  seed integer check (seed is null or seed >= 1),
  constraint team_players_slot_unique unique (team_id, slot)
);

-- ---------- updated_at ------------------------------------------------------

create trigger tournaments_set_updated_at before update on public.tournaments
  for each row execute function public.set_updated_at();
create trigger draws_set_updated_at before update on public.draws
  for each row execute function public.set_updated_at();
create trigger teams_set_updated_at before update on public.teams
  for each row execute function public.set_updated_at();

-- ---------- Fonctions d'accès (security definer : pas de récursion RLS) -----

-- L'utilisateur courant est membre du tournoi (avec l'un des rôles donnés, si précisés).
create function public.is_tournament_member(p_tournament_id uuid, p_roles public.member_role[] default null)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournament_members m
    where m.tournament_id = p_tournament_id
      and m.user_id = (select auth.uid())
      and (p_roles is null or m.role = any (p_roles))
  );
$$;

-- Le tournoi est visible de tous (publié et public).
create function public.is_tournament_public(p_tournament_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = p_tournament_id and t.status = 'published' and t.visibility = 'public'
  );
$$;

-- Lecture d'un tableau (et de ses formats).
create function public.can_read_draw(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.draws d
    where d.id = p_draw_id
      and (public.is_tournament_member(d.tournament_id) or public.is_tournament_public(d.tournament_id))
  );
$$;

-- Lecture des équipes d'un tableau : membres, ou public si le tableau les montre.
create function public.can_read_draw_teams(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.draws d
    where d.id = p_draw_id
      and (
        public.is_tournament_member(d.tournament_id)
        or (d.teams_public and public.is_tournament_public(d.tournament_id))
      )
  );
$$;

-- Écriture dans un tableau : organisateur ou co-organisateur.
create function public.can_edit_draw(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.draws d
    where d.id = p_draw_id
      and public.is_tournament_member(d.tournament_id, array['organizer', 'co_organizer']::public.member_role[])
  );
$$;

revoke execute on function public.is_tournament_member(uuid, public.member_role[]) from public;
revoke execute on function public.is_tournament_public(uuid) from public;
revoke execute on function public.can_read_draw(uuid) from public;
revoke execute on function public.can_read_draw_teams(uuid) from public;
revoke execute on function public.can_edit_draw(uuid) from public;
grant execute on function public.is_tournament_member(uuid, public.member_role[]) to anon, authenticated;
grant execute on function public.is_tournament_public(uuid) to anon, authenticated;
grant execute on function public.can_read_draw(uuid) to anon, authenticated;
grant execute on function public.can_read_draw_teams(uuid) to anon, authenticated;
grant execute on function public.can_edit_draw(uuid) to anon, authenticated;

-- ---------- Déclencheurs d'intégrité ----------------------------------------

-- Le créateur devient organisateur du tournoi.
create function public.add_tournament_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tournament_members (tournament_id, user_id, role)
  values (new.id, new.owner_id, 'organizer')
  on conflict (tournament_id, user_id) do update set role = 'organizer';
  return new;
end;
$$;

create trigger tournaments_add_owner after insert on public.tournaments
  for each row execute function public.add_tournament_owner();

-- Le propriétaire et le sport ne changent pas après la création (le sport conditionne les tableaux).
create function public.protect_tournament_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Le propriétaire du tournoi ne peut pas être changé.' using errcode = '42501';
  end if;
  if new.sport is distinct from old.sport and exists (select 1 from public.draws d where d.tournament_id = new.id) then
    raise exception 'Le sport ne peut plus être changé : le tournoi a déjà des tableaux.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger tournaments_protect_columns before update on public.tournaments
  for each row execute function public.protect_tournament_columns();

-- Dates du tournoi modifiées : les tableaux doivent rester dans la période ; les jours suivent.
create function public.sync_tournament_days() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_first time;
  v_last time;
begin
  if exists (
    select 1 from public.draws d
    where d.tournament_id = new.id and (d.starts_on < new.starts_on or d.ends_on > new.ends_on)
  ) then
    raise exception 'Un tableau sort des nouvelles dates du tournoi : modifiez d''abord sa période.'
      using errcode = 'P0001';
  end if;

  -- Horaires des nouveaux jours : ceux du premier jour existant, sinon 09:00-21:00.
  select first_match_at, last_match_at into v_first, v_last
  from public.tournament_days where tournament_id = new.id order by day limit 1;

  delete from public.tournament_days
  where tournament_id = new.id and (day < new.starts_on or day > new.ends_on);

  insert into public.tournament_days (tournament_id, day, first_match_at, last_match_at)
  select new.id, g::date, coalesce(v_first, '09:00'), coalesce(v_last, '21:00')
  from generate_series(new.starts_on, new.ends_on, interval '1 day') g
  on conflict (tournament_id, day) do nothing;
  return new;
end;
$$;

create trigger tournaments_sync_days after update of starts_on, ends_on on public.tournaments
  for each row when (old.starts_on is distinct from new.starts_on or old.ends_on is distinct from new.ends_on)
  execute function public.sync_tournament_days();

-- Un jour doit appartenir à la période du tournoi.
create function public.check_tournament_day() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.tournaments t
    where t.id = new.tournament_id and new.day between t.starts_on and t.ends_on
  ) then
    raise exception 'Ce jour est en dehors des dates du tournoi.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger tournament_days_check before insert or update on public.tournament_days
  for each row execute function public.check_tournament_day();

-- Tableau : période incluse dans celle du tournoi, type compatible avec le sport,
-- point décisif réservé à la raquette, pas de nul sans match nul, effectif cohérent.
create function public.check_draw() returns trigger
language plpgsql set search_path = '' as $$
declare
  t public.tournaments%rowtype;
  v_teams integer;
begin
  select * into t from public.tournaments where id = new.tournament_id;
  if new.starts_on < t.starts_on or new.ends_on > t.ends_on then
    raise exception 'La période du tableau doit être comprise dans les dates du tournoi.' using errcode = '23514';
  end if;
  if public.is_players_sport(t.sport) then
    if new.kind = 'team' then
      raise exception 'En %, un tableau est en simple ou en double.', t.sport using errcode = '23514';
    end if;
  else
    if new.kind <> 'team' then
      raise exception 'En %, un tableau regroupe des équipes (ni simple ni double).', t.sport using errcode = '23514';
    end if;
    new.golden_point := false;
  end if;
  if t.sport in ('basketball', 'volleyball', 'tennis', 'padel') then
    new.points_per_draw := 0;
  end if;

  if tg_op = 'UPDATE' then
    select count(*) into v_teams from public.teams where draw_id = new.id;
    if v_teams > new.team_count then
      raise exception 'Le tableau compte déjà % équipes : impossible d''en prévoir %.', v_teams, new.team_count
        using errcode = '23514';
    end if;
    if new.kind = 'single' and old.kind <> 'single' and exists (
      select 1 from public.team_players p join public.teams tm on tm.id = p.team_id
      where tm.draw_id = new.id and p.slot > 1
    ) then
      raise exception 'Impossible de passer en simple : des équipes ont deux joueurs.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger draws_check before insert or update on public.draws
  for each row execute function public.check_draw();

-- Équipe : nom obligatoire en sport collectif, seed d'équipe seulement en sport collectif,
-- tableau non complet.
create function public.check_team() returns trigger
language plpgsql set search_path = '' as $$
declare
  d public.draws%rowtype;
begin
  select * into d from public.draws where id = new.draw_id;
  if d.kind = 'team' then
    if new.name is null or btrim(new.name) = '' then
      raise exception 'Nommez l''équipe.' using errcode = '23514';
    end if;
  elsif new.seed is not null then
    raise exception 'En simple ou en double, le seed se saisit pour chaque joueur.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.teams where draw_id = new.draw_id) >= d.team_count then
    raise exception 'Le tableau est complet (% équipes).', d.team_count using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger teams_check before insert or update on public.teams
  for each row execute function public.check_team();

-- Joueur : 1 seul en simple, 2 en double ; seed par joueur seulement en simple/double.
create function public.check_team_player() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_kind public.draw_kind;
begin
  select d.kind into v_kind from public.teams t join public.draws d on d.id = t.draw_id where t.id = new.team_id;
  if v_kind = 'single' and new.slot <> 1 then
    raise exception 'En simple, une équipe compte un seul joueur.' using errcode = '23514';
  elsif v_kind = 'double' and new.slot > 2 then
    raise exception 'En double, une équipe compte deux joueurs.' using errcode = '23514';
  elsif v_kind = 'team' and new.seed is not null then
    raise exception 'En sport collectif, le seed se saisit pour l''équipe, pas pour les joueurs.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger team_players_check before insert or update on public.team_players
  for each row execute function public.check_team_player();

-- ---------- RLS --------------------------------------------------------------

alter table public.tournaments enable row level security;
alter table public.tournament_days enable row level security;
alter table public.courts enable row level security;
alter table public.tournament_members enable row level security;
alter table public.draws enable row level security;
alter table public.draw_phase_formats enable row level security;
alter table public.teams enable row level security;
alter table public.team_players enable row level security;

-- tournaments
create policy "Tournois publiés et publics visibles de tous"
  on public.tournaments for select to anon, authenticated
  using (status = 'published' and visibility = 'public');
create policy "Tournois visibles par leurs membres"
  on public.tournaments for select to authenticated
  -- owner_id : la ligne est lisible dès l'insertion (RETURNING), avant le déclencheur d'adhésion.
  using (owner_id = (select auth.uid()) or public.is_tournament_member(id));
create policy "Chacun crée ses tournois"
  on public.tournaments for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Organisateurs et co-organisateurs modifient le tournoi"
  on public.tournaments for update to authenticated
  using (public.is_tournament_member(id, array['organizer', 'co_organizer']::public.member_role[]))
  with check (public.is_tournament_member(id, array['organizer', 'co_organizer']::public.member_role[]));
create policy "L'organisateur supprime le tournoi"
  on public.tournaments for delete to authenticated
  using (public.is_tournament_member(id, array['organizer']::public.member_role[]));

-- tournament_days et courts : même règle
create policy "Jours visibles avec le tournoi"
  on public.tournament_days for select to anon, authenticated
  using (public.is_tournament_public(tournament_id) or public.is_tournament_member(tournament_id));
create policy "Organisateurs gèrent les jours"
  on public.tournament_days for all to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]))
  with check (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]));

create policy "Terrains visibles avec le tournoi"
  on public.courts for select to anon, authenticated
  using (public.is_tournament_public(tournament_id) or public.is_tournament_member(tournament_id));
create policy "Organisateurs gèrent les terrains"
  on public.courts for all to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]))
  with check (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]));

-- tournament_members : l'équipe d'organisation se voit entre membres ; seul l'organisateur la gère.
create policy "Membres visibles par les membres"
  on public.tournament_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_tournament_member(tournament_id));
create policy "L'organisateur gère l'équipe d'organisation"
  on public.tournament_members for all to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer']::public.member_role[]))
  with check (public.is_tournament_member(tournament_id, array['organizer']::public.member_role[]));

-- draws
create policy "Tableaux visibles avec le tournoi"
  on public.draws for select to anon, authenticated
  using (public.is_tournament_public(tournament_id) or public.is_tournament_member(tournament_id));
create policy "Organisateurs gèrent les tableaux"
  on public.draws for all to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]))
  with check (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]));

-- draw_phase_formats
create policy "Formats visibles avec le tableau"
  on public.draw_phase_formats for select to anon, authenticated
  using (public.can_read_draw(draw_id));
create policy "Organisateurs gèrent les formats"
  on public.draw_phase_formats for all to authenticated
  using (public.can_edit_draw(draw_id)) with check (public.can_edit_draw(draw_id));

-- teams
create policy "Équipes visibles par les membres, ou si le tableau les publie"
  on public.teams for select to anon, authenticated
  using (public.can_read_draw_teams(draw_id));
create policy "Organisateurs gèrent les équipes"
  on public.teams for all to authenticated
  using (public.can_edit_draw(draw_id)) with check (public.can_edit_draw(draw_id));

-- team_players
create policy "Joueurs visibles avec leur équipe"
  on public.team_players for select to anon, authenticated
  using (exists (select 1 from public.teams t where t.id = team_id and public.can_read_draw_teams(t.draw_id)));
create policy "Organisateurs gèrent les joueurs"
  on public.team_players for all to authenticated
  using (exists (select 1 from public.teams t where t.id = team_id and public.can_edit_draw(t.draw_id)))
  with check (exists (select 1 from public.teams t where t.id = team_id and public.can_edit_draw(t.draw_id)));

-- Droits de table (RLS filtre ensuite les lignes).
grant select on public.tournaments, public.tournament_days, public.courts, public.draws,
  public.draw_phase_formats, public.teams, public.team_players to anon;
grant select, insert, update, delete on public.tournaments, public.tournament_days, public.courts,
  public.tournament_members, public.draws, public.draw_phase_formats, public.teams, public.team_players to authenticated;

-- ---------- Fonctions métier (security invoker : RLS appliquée) -------------

-- Crée un tournoi avec ses terrains et ses jours en une transaction. Renvoie l'id.
create function public.create_tournament(
  p_name text,
  p_sport public.sport,
  p_organizer_name text,
  p_starts_on date,
  p_ends_on date,
  p_venue text,
  p_city text,
  p_visibility public.tournament_visibility,
  p_courts text[],
  p_first_match time,
  p_last_match time
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Connectez-vous pour créer un tournoi.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_courts, 1), 0) < 1 then
    raise exception 'Ajoutez au moins un terrain.' using errcode = '23514';
  end if;
  if p_last_match <= p_first_match then
    raise exception 'Le dernier match doit être après le premier.' using errcode = '23514';
  end if;

  insert into public.tournaments (owner_id, name, sport, organizer_name, starts_on, ends_on, venue, city, visibility)
  values ((select auth.uid()), btrim(p_name), p_sport, nullif(btrim(coalesce(p_organizer_name, '')), ''),
          p_starts_on, p_ends_on, btrim(p_venue), btrim(p_city), p_visibility)
  returning id into v_id;

  insert into public.courts (tournament_id, name, position)
  select v_id, btrim(c.name), c.ord
  from unnest(p_courts) with ordinality as c (name, ord);

  insert into public.tournament_days (tournament_id, day, first_match_at, last_match_at)
  select v_id, g::date, p_first_match, p_last_match
  from generate_series(p_starts_on, p_ends_on, interval '1 day') g;

  return v_id;
end;
$$;

-- Paramètres du tournoi : infos, terrains (diff par id) et plage horaire par jour, en une transaction.
-- p_courts : [{ "id"?: uuid, "name": text }] dans l'ordre d'affichage.
-- p_days   : [{ "day": date, "first_match_at": time, "last_match_at": time }].
create function public.update_tournament(
  p_tournament_id uuid,
  p_name text,
  p_organizer_name text,
  p_starts_on date,
  p_ends_on date,
  p_venue text,
  p_city text,
  p_visibility public.tournament_visibility,
  p_courts jsonb,
  p_days jsonb
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_court record;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas modifier ce tournoi.' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p_courts, '[]'::jsonb)) < 1 then
    raise exception 'Gardez au moins un terrain.' using errcode = '23514';
  end if;

  update public.tournaments set
    name = btrim(p_name),
    organizer_name = nullif(btrim(coalesce(p_organizer_name, '')), ''),
    starts_on = p_starts_on,
    ends_on = p_ends_on,
    venue = btrim(p_venue),
    city = btrim(p_city),
    visibility = p_visibility
  where id = p_tournament_id;

  -- Terrains retirés
  delete from public.courts c
  where c.tournament_id = p_tournament_id
    and c.id not in (
      select (e ->> 'id')::uuid from jsonb_array_elements(p_courts) e where e ? 'id' and e ->> 'id' <> ''
    );

  -- Terrains renommés / déplacés, puis nouveaux
  for v_court in
    select e ->> 'id' as id, btrim(e ->> 'name') as name, ord::integer as position
    from jsonb_array_elements(p_courts) with ordinality as x (e, ord)
  loop
    if v_court.id is not null and v_court.id <> '' then
      update public.courts set name = v_court.name, position = v_court.position
      where id = v_court.id::uuid and tournament_id = p_tournament_id;
    else
      insert into public.courts (tournament_id, name, position) values (p_tournament_id, v_court.name, v_court.position);
    end if;
  end loop;

  -- Plage horaire de chaque jour (les jours eux-mêmes suivent les dates : sync_tournament_days)
  update public.tournament_days d set
    first_match_at = (e ->> 'first_match_at')::time,
    last_match_at = (e ->> 'last_match_at')::time
  from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) e
  where d.tournament_id = p_tournament_id and d.day = (e ->> 'day')::date;
end;
$$;

-- Crée ou modifie un tableau et remplace ses formats par phase, en une transaction. Renvoie l'id.
-- p_draw : colonnes de draws (name, kind, starts_on, …) ; p_formats : { "poules": {...}, "r8": {...} }.
create function public.save_draw(p_tournament_id uuid, p_draw_id uuid, p_draw jsonb, p_formats jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_draw_id;
begin
  if v_id is null then
    insert into public.draws (
      tournament_id, name, kind, starts_on, ends_on, team_count, pool_count, qualified_count,
      points_per_win, points_per_draw, points_per_loss, match_minutes, match_margin_minutes, golden_point
    ) values (
      p_tournament_id, btrim(p_draw ->> 'name'), (p_draw ->> 'kind')::public.draw_kind,
      (p_draw ->> 'starts_on')::date, (p_draw ->> 'ends_on')::date,
      (p_draw ->> 'team_count')::integer, (p_draw ->> 'pool_count')::integer, (p_draw ->> 'qualified_count')::integer,
      (p_draw ->> 'points_per_win')::integer, (p_draw ->> 'points_per_draw')::integer, (p_draw ->> 'points_per_loss')::integer,
      (p_draw ->> 'match_minutes')::integer, (p_draw ->> 'match_margin_minutes')::integer,
      coalesce((p_draw ->> 'golden_point')::boolean, false)
    ) returning id into v_id;
  else
    update public.draws set
      name = btrim(p_draw ->> 'name'),
      kind = (p_draw ->> 'kind')::public.draw_kind,
      starts_on = (p_draw ->> 'starts_on')::date,
      ends_on = (p_draw ->> 'ends_on')::date,
      team_count = (p_draw ->> 'team_count')::integer,
      pool_count = (p_draw ->> 'pool_count')::integer,
      qualified_count = (p_draw ->> 'qualified_count')::integer,
      points_per_win = (p_draw ->> 'points_per_win')::integer,
      points_per_draw = (p_draw ->> 'points_per_draw')::integer,
      points_per_loss = (p_draw ->> 'points_per_loss')::integer,
      match_minutes = (p_draw ->> 'match_minutes')::integer,
      match_margin_minutes = (p_draw ->> 'match_margin_minutes')::integer,
      golden_point = coalesce((p_draw ->> 'golden_point')::boolean, false)
    where id = v_id and tournament_id = p_tournament_id;
    if not found then
      raise exception 'Tableau introuvable.' using errcode = 'P0002';
    end if;
  end if;

  delete from public.draw_phase_formats where draw_id = v_id;
  insert into public.draw_phase_formats (draw_id, phase, score_format)
  select v_id, key::public.draw_phase, value from jsonb_each(coalesce(p_formats, '{}'::jsonb));

  return v_id;
end;
$$;

-- Crée (p_team_id null) ou modifie une équipe et ses joueurs, en une transaction. Renvoie l'id.
-- p_players : [{ "full_name": text, "seed": int | null }] dans l'ordre des emplacements.
create function public.save_team(p_draw_id uuid, p_team_id uuid, p_name text, p_seed integer, p_players jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_team_id;
begin
  if v_id is null then
    insert into public.teams (draw_id, position, name, seed)
    values (
      p_draw_id,
      coalesce((select max(position) from public.teams where draw_id = p_draw_id), 0) + 1,
      nullif(btrim(coalesce(p_name, '')), ''),
      p_seed
    ) returning id into v_id;
  else
    update public.teams set name = nullif(btrim(coalesce(p_name, '')), ''), seed = p_seed
    where id = v_id and draw_id = p_draw_id;
    if not found then
      raise exception 'Équipe introuvable.' using errcode = 'P0002';
    end if;
    delete from public.team_players where team_id = v_id;
  end if;

  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), (e ->> 'seed')::integer
  from jsonb_array_elements(coalesce(p_players, '[]'::jsonb)) with ordinality as x (e, ord)
  where btrim(coalesce(e ->> 'full_name', '')) <> '';

  return v_id;
end;
$$;

-- Équipes d'un tableau classées par poids croissant (TS1 = la plus forte) ;
-- sans poids en fin de liste, dans l'ordre d'ajout. Même règle que rankTeams (@tournois/core).
-- Poids : seed de l'équipe (sports collectifs) ; somme des seeds des joueurs, ou le seul renseigné (tennis, padel).
create function public.draw_teams_ranked(p_draw_id uuid)
returns table (team_id uuid, "position" integer, weight integer, ts integer)
language sql stable security invoker set search_path = '' as $$
  select t.id, t.position, w.weight, (row_number() over (order by w.weight asc nulls last, t.position))::integer
  from public.teams t
  join public.draws d on d.id = t.draw_id
  cross join lateral (
    select case
      when d.kind = 'team' then t.seed
      else (select sum(p.seed)::integer from public.team_players p where p.team_id = t.id)
    end as weight
  ) w
  where t.draw_id = p_draw_id
  order by 4;
$$;

revoke execute on function public.create_tournament(text, public.sport, text, date, date, text, text, public.tournament_visibility, text[], time, time) from public, anon;
revoke execute on function public.update_tournament(uuid, text, text, date, date, text, text, public.tournament_visibility, jsonb, jsonb) from public, anon;
revoke execute on function public.save_draw(uuid, uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.save_team(uuid, uuid, text, integer, jsonb) from public, anon;
grant execute on function public.create_tournament(text, public.sport, text, date, date, text, text, public.tournament_visibility, text[], time, time) to authenticated;
grant execute on function public.update_tournament(uuid, text, text, date, date, text, text, public.tournament_visibility, jsonb, jsonb) to authenticated;
grant execute on function public.save_draw(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.save_team(uuid, uuid, text, integer, jsonb) to authenticated;
grant execute on function public.draw_teams_ranked(uuid) to anon, authenticated;
