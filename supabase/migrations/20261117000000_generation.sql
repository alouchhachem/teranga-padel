-- =============================================================================
-- Lot 2 : inscriptions par lien, poules, matchs et structure de la phase finale
--
--   draws ─┬─ teams (status pending | confirmed | rejected, registered_by, contact_phone)
--          ├─ pools ── pool_teams (une équipe confirmée dans une seule poule)
--          └─ matches (poules + barrages + tours, places « source_a / source_b » en jsonb)
--
-- Choix de génération : la répartition (serpentin / tirage), les rencontres (méthode du cercle)
-- et la phase finale sont calculées en TypeScript (@tournois/core, generation.ts, testé) : l'aperçu
-- affiché est exactement ce qui est enregistré. `save_draw_generation` vérifie la cohérence
-- (toutes les équipes confirmées placées une fois, rencontres complètes, phase finale complète)
-- puis remplace poules et matchs en une transaction.
--
-- Règles d'accès (RLS) :
--   * équipes : le public ne voit que les équipes confirmées (si le tableau les montre) ; les membres
--     voient tout ; un compte voit ses propres demandes et peut annuler celles en attente ;
--   * demande d'inscription : uniquement par `register_team` (security definer, qui vérifie tout) ;
--   * poules et matchs : lecture comme le tableau, écriture organizer / co_organizer.
-- =============================================================================

create type public.team_status as enum ('pending', 'confirmed', 'rejected');
-- Prévu pour les lots suivants (planning, scores).
create type public.match_status as enum ('scheduled', 'in_progress', 'finished', 'cancelled');

-- ---------- Inscriptions par lien -------------------------------------------

alter table public.draws
  add column registration_open boolean not null default true,
  add column registration_closes_at timestamptz;

comment on column public.draws.registration_open is 'Ouverture / fermeture manuelle du lien d''inscription.';
comment on column public.draws.registration_closes_at is 'Date de clôture facultative du lien d''inscription.';

alter table public.teams
  add column status public.team_status not null default 'confirmed',
  add column registered_by uuid references auth.users (id) on delete set null,
  add column contact_phone text check (contact_phone is null or char_length(contact_phone) between 6 and 30);

create index teams_draw_status_idx on public.teams (draw_id, status);
create index teams_registered_by_idx on public.teams (registered_by) where registered_by is not null;

comment on column public.teams.status is 'pending : demande par lien à valider ; confirmed : compte dans l''effectif ; rejected : refusée.';

-- ---------- Poules et matchs ------------------------------------------------

create table public.pools (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws (id) on delete cascade,
  -- 1 = Poule A
  position integer not null check (position >= 1),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  constraint pools_position_unique unique (draw_id, position)
);

create table public.pool_teams (
  pool_id uuid not null references public.pools (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  -- Ordre dans la poule (par TS au moment de la génération)
  position integer not null check (position >= 1),
  primary key (pool_id, team_id),
  constraint pool_teams_team_unique unique (team_id)
);

-- Forme d'une place de phase finale (même type que MatchSource dans @tournois/core).
create function public.is_match_source(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and case p ->> 'type'
      when 'pool_rank' then jsonb_typeof(p -> 'pool') = 'number' and jsonb_typeof(p -> 'rank') = 'number'
      when 'best_rank' then jsonb_typeof(p -> 'rank') = 'number' and jsonb_typeof(p -> 'index') = 'number'
      when 'winner' then p ->> 'phase' in ('barrages', 'r64', 'r32', 'r16', 'r8', 'r4', 'r2') and jsonb_typeof(p -> 'slot') = 'number'
      else false
    end
  );
$$;

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws (id) on delete cascade,
  phase public.draw_phase not null,
  -- Poule d'un match de poule (null en phase finale)
  pool_id uuid references public.pools (id) on delete cascade,
  -- Journée de poule (null en phase finale)
  round integer check (round is null or round >= 1),
  -- Numéro dans la poule ou dans le tour (Quart 2…)
  slot integer not null check (slot >= 1),
  -- Numéro du match dans le tableau (ordre de jeu conseillé)
  number integer not null check (number >= 1),
  team_a uuid references public.teams (id) on delete set null,
  team_b uuid references public.teams (id) on delete set null,
  -- Places à remplir plus tard : 1er poule A, Meilleur 2e n°1, Vainqueur quart 2…
  source_a jsonb check (public.is_match_source(source_a)),
  source_b jsonb check (public.is_match_source(source_b)),
  -- Prévu pour les lots suivants (planning, scores) : vide à la génération.
  court_id uuid references public.courts (id) on delete set null,
  starts_at timestamptz,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 600),
  status public.match_status not null default 'scheduled',
  score jsonb check (score is null or jsonb_typeof(score) = 'object'),
  winner uuid references public.teams (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint matches_number_unique unique (draw_id, number),
  constraint matches_pool_check check ((phase = 'poules') = (pool_id is not null)),
  constraint matches_teams_check check (team_a is null or team_b is null or team_a <> team_b),
  constraint matches_winner_check check (winner is null or winner = team_a or winner = team_b),
  -- Le format de score d'un match est celui de sa phase (draw_phase_formats).
  constraint matches_phase_format_fkey foreign key (draw_id, phase)
    references public.draw_phase_formats (draw_id, phase) deferrable initially immediate
);
create unique index matches_knockout_slot_unique on public.matches (draw_id, phase, slot) where pool_id is null;
create unique index matches_pool_slot_unique on public.matches (pool_id, slot) where pool_id is not null;
create index matches_draw_idx on public.matches (draw_id, number);
create index matches_court_idx on public.matches (court_id, starts_at) where court_id is not null;

create trigger matches_set_updated_at before update on public.matches
  for each row execute function public.set_updated_at();

comment on table public.matches is 'Match d''un tableau : poule ou phase finale ; équipes connues ou places à remplir.';

-- ---------- Fonctions d'accès -----------------------------------------------

-- Membre du tournoi d'un tableau (tous rôles, arbitre compris).
create function public.is_draw_member(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.draws d where d.id = p_draw_id and public.is_tournament_member(d.tournament_id)
  );
$$;
revoke execute on function public.is_draw_member(uuid) from public;
grant execute on function public.is_draw_member(uuid) to anon, authenticated;

-- Un match du tableau a déjà un score (ou est commencé) : poules figées.
create function public.draw_has_results(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.draw_id = p_draw_id and (m.score is not null or m.winner is not null or m.status in ('in_progress', 'finished'))
  );
$$;
revoke execute on function public.draw_has_results(uuid) from public;
grant execute on function public.draw_has_results(uuid) to anon, authenticated;

-- ---------- Déclencheurs d'intégrité ----------------------------------------

-- Effectif : seules les équipes confirmées comptent ; une équipe placée dans une poule reste confirmée.
create or replace function public.check_team() returns trigger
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
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status <> 'confirmed') and (
    select count(*) from public.teams where draw_id = new.draw_id and status = 'confirmed' and id <> new.id
  ) >= d.team_count then
    raise exception 'Le tableau est complet (% équipes).', d.team_count using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.status <> 'confirmed' and old.status = 'confirmed'
     and exists (select 1 from public.pool_teams pt where pt.team_id = new.id) then
    raise exception 'Cette équipe est placée dans une poule : régénérez les poules d''abord.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Une équipe placée dans une poule ne se supprime pas (sauf suppression du tableau entier).
create function public.protect_pool_team() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.pool_teams pt where pt.team_id = old.id)
     and exists (select 1 from public.draws d where d.id = old.draw_id) then
    raise exception 'Cette équipe est placée dans une poule : supprimez ou régénérez les poules d''abord.' using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger teams_protect_pool before delete on public.teams
  for each row execute function public.protect_pool_team();

-- Tableau : effectif confirmé ; nombre de poules, de qualifiés et type figés une fois les poules générées.
create or replace function public.check_draw() returns trigger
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
    select count(*) into v_teams from public.teams where draw_id = new.id and status = 'confirmed';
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
    if (new.pool_count, new.qualified_count, new.kind) is distinct from (old.pool_count, old.qualified_count, old.kind)
       and exists (select 1 from public.pools p where p.draw_id = new.id) then
      raise exception 'Les poules sont générées : supprimez-les d''abord pour changer le nombre de poules, de qualifiés ou le type.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- ---------- RLS --------------------------------------------------------------

drop policy "Équipes visibles par les membres, ou si le tableau les publie" on public.teams;
create policy "Équipes visibles selon leur statut et le rôle"
  on public.teams for select to anon, authenticated
  using (
    (status = 'confirmed' and public.can_read_draw_teams(draw_id))
    or public.is_draw_member(draw_id)
    or (registered_by is not null and registered_by = (select auth.uid()))
  );
create policy "Chacun annule ses demandes en attente"
  on public.teams for delete to authenticated
  using (registered_by = (select auth.uid()) and status = 'pending');

-- Joueurs : visibles avec leur équipe (la RLS des équipes s'applique dans la sous-requête).
drop policy "Joueurs visibles avec leur équipe" on public.team_players;
create policy "Joueurs visibles avec leur équipe"
  on public.team_players for select to anon, authenticated
  using (exists (select 1 from public.teams t where t.id = team_id));

alter table public.pools enable row level security;
alter table public.pool_teams enable row level security;
alter table public.matches enable row level security;

create policy "Poules visibles avec le tableau"
  on public.pools for select to anon, authenticated using (public.can_read_draw(draw_id));
create policy "Organisateurs gèrent les poules"
  on public.pools for all to authenticated
  using (public.can_edit_draw(draw_id)) with check (public.can_edit_draw(draw_id));

create policy "Composition des poules visible avec le tableau"
  on public.pool_teams for select to anon, authenticated
  using (exists (select 1 from public.pools p where p.id = pool_id and public.can_read_draw(p.draw_id)));
create policy "Organisateurs gèrent la composition des poules"
  on public.pool_teams for all to authenticated
  using (exists (select 1 from public.pools p where p.id = pool_id and public.can_edit_draw(p.draw_id)))
  with check (exists (select 1 from public.pools p where p.id = pool_id and public.can_edit_draw(p.draw_id)));

create policy "Matchs visibles avec le tableau"
  on public.matches for select to anon, authenticated using (public.can_read_draw(draw_id));
create policy "Organisateurs gèrent les matchs"
  on public.matches for all to authenticated
  using (public.can_edit_draw(draw_id)) with check (public.can_edit_draw(draw_id));

grant select on public.pools, public.pool_teams, public.matches to anon;
grant select, insert, update, delete on public.pools, public.pool_teams, public.matches to authenticated;

-- ---------- Fonctions métier : inscriptions ---------------------------------

-- Formulaire public d'inscription : tournoi publié (public, ou privé ouvert par son lien) et tableau.
-- Lisible sans compte (la page explique qu'il faut se connecter). Null si introuvable ou non publié.
create function public.get_registration_form(p_slug text, p_draw_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'city', t.city, 'venue', t.venue,
      'starts_on', t.starts_on, 'ends_on', t.ends_on, 'organizer_name', t.organizer_name, 'public_slug', t.public_slug
    ),
    'draw', jsonb_build_object(
      'id', d.id, 'name', d.name, 'kind', d.kind, 'team_count', d.team_count,
      'starts_on', d.starts_on, 'ends_on', d.ends_on,
      'registration_link', d.registration_link, 'registration_open', d.registration_open,
      'registration_closes_at', d.registration_closes_at,
      'confirmed_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'confirmed')
    )
  )
  from public.draws d join public.tournaments t on t.id = d.tournament_id
  where d.id = p_draw_id and t.public_slug = p_slug and t.status = 'published';
$$;
revoke execute on function public.get_registration_form(text, uuid) from public;
grant execute on function public.get_registration_form(text, uuid) to anon, authenticated;

-- Demande d'inscription par lien. Vérifie : compte connecté, tournoi publié, lien actif et ouvert,
-- date de clôture, tableau non complet, pas de doublon pour ce compte, 3 demandes en attente au plus
-- par compte et par tableau. Crée l'équipe au statut « pending ». Renvoie son id.
-- p_players : [{ "full_name": text, "seed": int | null }].
create function public.register_team(
  p_draw_id uuid,
  p_name text,
  p_seed integer,
  p_players jsonb,
  p_contact_phone text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  d public.draws%rowtype;
  t public.tournaments%rowtype;
  v_players jsonb;
  v_count integer;
  v_signature text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour vous inscrire.' using errcode = '42501';
  end if;
  -- Verrou : deux demandes simultanées ne dépassent pas l'effectif.
  select * into d from public.draws where id = p_draw_id for update;
  if not found then
    raise exception 'Tableau introuvable.' using errcode = 'P0002';
  end if;
  select * into t from public.tournaments where id = d.tournament_id;
  if t.status <> 'published' then
    raise exception 'Les inscriptions de ce tournoi ne sont pas encore ouvertes.' using errcode = '42501';
  end if;
  if not d.registration_link or not d.registration_open then
    raise exception 'Les inscriptions de ce tableau sont fermées.' using errcode = '42501';
  end if;
  if d.registration_closes_at is not null and d.registration_closes_at <= now() then
    raise exception 'Les inscriptions de ce tableau sont closes : la date limite est passée.' using errcode = '42501';
  end if;
  if (select count(*) from public.teams where draw_id = d.id and status = 'confirmed') >= d.team_count then
    raise exception 'Le tableau est complet : plus aucune place disponible.' using errcode = '23514';
  end if;
  if (select count(*) from public.teams where draw_id = d.id and registered_by = v_uid and status = 'pending') >= 3 then
    raise exception 'Vous avez déjà 3 demandes en attente pour ce tableau : attendez la réponse de l''organisateur.'
      using errcode = '23514';
  end if;

  -- Joueurs saisis (noms non vides), selon le type de tableau.
  select coalesce(jsonb_agg(e order by ord), '[]'::jsonb) into v_players
  from jsonb_array_elements(coalesce(p_players, '[]'::jsonb)) with ordinality as x (e, ord)
  where btrim(coalesce(e ->> 'full_name', '')) <> '';
  v_count := jsonb_array_length(v_players);
  if d.kind = 'single' and v_count <> 1 then
    raise exception 'Un joueur attendu.' using errcode = '23514';
  elsif d.kind = 'double' and v_count <> 2 then
    raise exception 'Deux joueurs attendus.' using errcode = '23514';
  elsif d.kind = 'team' and (p_name is null or char_length(btrim(p_name)) < 2) then
    raise exception 'Nommez l''équipe (2 caractères minimum).' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(v_players) e where char_length(btrim(e ->> 'full_name')) not between 2 and 80) then
    raise exception 'Nom du joueur : 2 à 80 caractères.' using errcode = '23514';
  end if;
  if p_contact_phone is not null and btrim(p_contact_phone) <> '' and btrim(p_contact_phone) !~ '^[+0-9 ().-]{6,30}$' then
    raise exception 'Numéro de téléphone invalide.' using errcode = '23514';
  end if;

  -- Doublon : même équipe (nom, ou mêmes joueurs) déjà demandée ou acceptée par ce compte.
  v_signature := case when d.kind = 'team' then lower(btrim(p_name))
    else (select string_agg(lower(btrim(e ->> 'full_name')), '|' order by lower(btrim(e ->> 'full_name'))) from jsonb_array_elements(v_players) e) end;
  if exists (
    select 1 from public.teams tm
    where tm.draw_id = d.id and tm.registered_by = v_uid and tm.status in ('pending', 'confirmed')
      and v_signature = case when d.kind = 'team' then lower(btrim(tm.name))
        else (select string_agg(lower(btrim(p.full_name)), '|' order by lower(btrim(p.full_name))) from public.team_players p where p.team_id = tm.id) end
  ) then
    raise exception 'Vous avez déjà inscrit cette équipe dans ce tableau.' using errcode = '23505';
  end if;

  insert into public.teams (draw_id, position, name, seed, status, registered_by, contact_phone)
  values (
    d.id,
    coalesce((select max(position) from public.teams where draw_id = d.id), 0) + 1,
    case when d.kind = 'team' then btrim(p_name) else nullif(btrim(coalesce(p_name, '')), '') end,
    case when d.kind = 'team' then p_seed else null end,
    'pending',
    v_uid,
    nullif(btrim(coalesce(p_contact_phone, '')), '')
  ) returning id into v_id;

  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), case when d.kind = 'team' then null else (e ->> 'seed')::integer end
  from jsonb_array_elements(v_players) with ordinality as x (e, ord);

  return v_id;
end;
$$;
revoke execute on function public.register_team(uuid, text, integer, jsonb, text) from public, anon;
grant execute on function public.register_team(uuid, text, integer, jsonb, text) to authenticated;

-- Réglages du lien : ouverture manuelle et date de clôture (organisateurs, RLS appliquée).
create function public.set_draw_registration(p_draw_id uuid, p_open boolean, p_closes_at timestamptz)
returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.draws set registration_open = p_open, registration_closes_at = p_closes_at where id = p_draw_id;
  if not found then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.set_draw_registration(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.set_draw_registration(uuid, boolean, timestamptz) to authenticated;

-- ---------- Fonctions métier : génération -----------------------------------

-- Enregistre (ou remplace) les poules et tous les matchs d'un tableau, en une transaction.
-- p_pools   : [[team_id, …], …] dans l'ordre des poules (A, B…), équipes rangées par TS ;
-- p_matches : [{ number, phase, pool (index 0…|null), round, slot, team_a, team_b, source_a, source_b }].
-- Refusé si un match du tableau a déjà un score.
create function public.save_draw_generation(p_draw_id uuid, p_pools jsonb, p_matches jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  d public.draws%rowtype;
  v_pool_ids uuid[] := '{}';
  v_id uuid;
  v_pool jsonb;
  v_index integer := 0;
  v_teams integer;
  v_size integer;
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  select * into d from public.draws where id = p_draw_id for update;
  if public.draw_has_results(p_draw_id) then
    raise exception 'Un match du tableau a déjà un score : les poules ne peuvent plus être régénérées.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_pools) <> 'array' or jsonb_array_length(p_pools) <> d.pool_count then
    raise exception 'Le tableau compte % poules.', d.pool_count using errcode = '23514';
  end if;

  -- Toutes les équipes confirmées, chacune une seule fois.
  select count(*) into v_teams from public.teams where draw_id = p_draw_id and status = 'confirmed';
  if v_teams < d.pool_count * 2 then
    raise exception 'Pas assez d''équipes confirmées : au moins 2 par poule.' using errcode = '23514';
  end if;
  if (select count(*) from jsonb_array_elements(p_pools) p, jsonb_array_elements_text(p) t) <> v_teams
     or (select count(distinct t) from jsonb_array_elements(p_pools) p, jsonb_array_elements_text(p) t) <> v_teams
     or exists (
       select 1 from jsonb_array_elements(p_pools) p, jsonb_array_elements_text(p) t
       where not exists (select 1 from public.teams x where x.id = t::uuid and x.draw_id = p_draw_id and x.status = 'confirmed')
     ) then
    raise exception 'Les poules doivent contenir toutes les équipes confirmées du tableau, une seule fois.' using errcode = '23514';
  end if;

  -- Rencontres : chaque paire d'une poule exactement une fois.
  for v_pool in select value from jsonb_array_elements(p_pools) loop
    v_size := jsonb_array_length(v_pool);
    if v_size < 2 then
      raise exception 'Chaque poule compte au moins 2 équipes.' using errcode = '23514';
    end if;
    if (select count(distinct least(m ->> 'team_a', m ->> 'team_b') || greatest(m ->> 'team_a', m ->> 'team_b'))
        from jsonb_array_elements(p_matches) m
        where m ->> 'phase' = 'poules' and (m ->> 'pool')::integer = v_index
          and v_pool ? (m ->> 'team_a') and v_pool ? (m ->> 'team_b') and m ->> 'team_a' <> m ->> 'team_b') <> v_size * (v_size - 1) / 2
       or (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'phase' = 'poules' and (m ->> 'pool')::integer = v_index) <> v_size * (v_size - 1) / 2 then
      raise exception 'Rencontres de poule incomplètes.' using errcode = '23514';
    end if;
    v_index := v_index + 1;
  end loop;
  -- Phase finale : qualifiés - 1 matchs, avec leurs places.
  if (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'phase' <> 'poules'
        and m -> 'source_a' is not null and m -> 'source_b' is not null) <> d.qualified_count - 1
     or (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'phase' <> 'poules') <> d.qualified_count - 1 then
    raise exception 'Structure de la phase finale incomplète.' using errcode = '23514';
  end if;

  delete from public.matches where draw_id = p_draw_id;
  delete from public.pools where draw_id = p_draw_id;

  v_index := 0;
  for v_pool in select value from jsonb_array_elements(p_pools) loop
    insert into public.pools (draw_id, position, name)
    -- Même nom que poolName (@tournois/core) : A…Z, puis AA, AB…
    values (p_draw_id, v_index + 1, 'Poule ' || case when v_index >= 26 then chr(64 + v_index / 26) else '' end || chr(65 + v_index % 26))
    returning id into v_id;
    v_pool_ids := v_pool_ids || v_id;
    insert into public.pool_teams (pool_id, team_id, position)
    select v_id, t::uuid, ord::integer from jsonb_array_elements_text(v_pool) with ordinality as x (t, ord);
    v_index := v_index + 1;
  end loop;

  insert into public.matches (draw_id, phase, pool_id, round, slot, number, team_a, team_b, source_a, source_b)
  select p_draw_id, (m ->> 'phase')::public.draw_phase,
    case when m ->> 'pool' is null then null else v_pool_ids[(m ->> 'pool')::integer + 1] end,
    (m ->> 'round')::integer, (m ->> 'slot')::integer, (m ->> 'number')::integer,
    (m ->> 'team_a')::uuid, (m ->> 'team_b')::uuid,
    case when jsonb_typeof(m -> 'source_a') = 'object' then m -> 'source_a' end,
    case when jsonb_typeof(m -> 'source_b') = 'object' then m -> 'source_b' end
  from jsonb_array_elements(p_matches) m;
end;
$$;

-- Échange deux équipes de poules différentes (et leurs rencontres de poule), tant qu'aucun score.
create function public.swap_pool_teams(p_team_a uuid, p_team_b uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  a record;
  b record;
begin
  select pt.pool_id, pt.position, p.draw_id into a from public.pool_teams pt join public.pools p on p.id = pt.pool_id where pt.team_id = p_team_a;
  select pt.pool_id, pt.position, p.draw_id into b from public.pool_teams pt join public.pools p on p.id = pt.pool_id where pt.team_id = p_team_b;
  if a.pool_id is null or b.pool_id is null or a.draw_id <> b.draw_id then
    raise exception 'Équipes introuvables dans les poules de ce tableau.' using errcode = 'P0002';
  end if;
  if a.pool_id = b.pool_id then
    raise exception 'Choisissez une équipe d''une autre poule.' using errcode = '23514';
  end if;
  if not public.can_edit_draw(a.draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  if public.draw_has_results(a.draw_id) then
    raise exception 'Un match du tableau a déjà un score : les poules sont figées.' using errcode = '23514';
  end if;
  update public.pool_teams set pool_id = case when team_id = p_team_a then b.pool_id else a.pool_id end,
    position = case when team_id = p_team_a then b.position else a.position end
  where team_id in (p_team_a, p_team_b);
  update public.matches set
    team_a = case team_a when p_team_a then p_team_b when p_team_b then p_team_a else team_a end,
    team_b = case team_b when p_team_a then p_team_b when p_team_b then p_team_a else team_b end
  where draw_id = a.draw_id and phase = 'poules' and (team_a in (p_team_a, p_team_b) or team_b in (p_team_a, p_team_b));
end;
$$;

-- Supprime les poules et les matchs (pour changer le format du tableau), tant qu'aucun score.
create function public.clear_draw_generation(p_draw_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  if public.draw_has_results(p_draw_id) then
    raise exception 'Un match du tableau a déjà un score : les poules ne peuvent plus être supprimées.' using errcode = '23514';
  end if;
  delete from public.matches where draw_id = p_draw_id;
  delete from public.pools where draw_id = p_draw_id;
end;
$$;

revoke execute on function public.save_draw_generation(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.swap_pool_teams(uuid, uuid) from public, anon;
revoke execute on function public.clear_draw_generation(uuid) from public, anon;
grant execute on function public.save_draw_generation(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.swap_pool_teams(uuid, uuid) to authenticated;
grant execute on function public.clear_draw_generation(uuid) to authenticated;

-- ---------- Fonctions du lot 1 mises à jour ---------------------------------

-- save_draw : enregistre aussi l'activation du lien d'inscription.
create or replace function public.save_draw(p_tournament_id uuid, p_draw_id uuid, p_draw jsonb, p_formats jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_draw_id;
begin
  if v_id is null then
    insert into public.draws (
      tournament_id, name, kind, starts_on, ends_on, team_count, pool_count, qualified_count,
      points_per_win, points_per_draw, points_per_loss, match_minutes, match_margin_minutes, golden_point, registration_link
    ) values (
      p_tournament_id, btrim(p_draw ->> 'name'), (p_draw ->> 'kind')::public.draw_kind,
      (p_draw ->> 'starts_on')::date, (p_draw ->> 'ends_on')::date,
      (p_draw ->> 'team_count')::integer, (p_draw ->> 'pool_count')::integer, (p_draw ->> 'qualified_count')::integer,
      (p_draw ->> 'points_per_win')::integer, (p_draw ->> 'points_per_draw')::integer, (p_draw ->> 'points_per_loss')::integer,
      (p_draw ->> 'match_minutes')::integer, (p_draw ->> 'match_margin_minutes')::integer,
      coalesce((p_draw ->> 'golden_point')::boolean, false),
      coalesce((p_draw ->> 'registration_link')::boolean, false)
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
      golden_point = coalesce((p_draw ->> 'golden_point')::boolean, false),
      registration_link = coalesce((p_draw ->> 'registration_link')::boolean, registration_link)
    where id = v_id and tournament_id = p_tournament_id;
    if not found then
      raise exception 'Tableau introuvable.' using errcode = 'P0002';
    end if;
  end if;

  -- Formats remplacés : la clé étrangère des matchs (draw_id, phase) est vérifiée en fin de transaction.
  set constraints public.matches_phase_format_fkey deferred;
  delete from public.draw_phase_formats where draw_id = v_id;
  insert into public.draw_phase_formats (draw_id, phase, score_format)
  select v_id, key::public.draw_phase, value from jsonb_each(coalesce(p_formats, '{}'::jsonb));

  return v_id;
end;
$$;

-- Têtes de série : équipes confirmées uniquement.
create or replace function public.draw_teams_ranked(p_draw_id uuid)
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
  where t.draw_id = p_draw_id and t.status = 'confirmed'
  order by 4;
$$;
