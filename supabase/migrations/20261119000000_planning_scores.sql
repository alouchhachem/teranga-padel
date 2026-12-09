-- =============================================================================
-- Lots 3 et 4 : planning, scores, phase finale remplie automatiquement, consolante,
-- scores saisis par les joueurs (option).
--
--   matches : + bracket (main | consolation), finish (played | walkover | retired),
--             started_at, scored_at, scored_by ; court_id / starts_at / duration_minutes (lot 2) servent
--             au planning (duration_minutes null = durée standard du tableau, draws.match_minutes)
--   draw_phase_formats : + bracket (formats propres à la consolante)
--   draws : + consolation (none | first_round_losers | non_qualified)
--   tournaments : + player_score_entry (option « score saisi par les joueurs », désactivée par défaut)
--   match_score_reports : score proposé par une équipe, en attente de confirmation par l'autre
--
-- Choix : les conflits de planning, le placement automatique et le retard sont calculés en TypeScript
-- (@tournois/core, planning.ts) ; la base enregistre les places (`schedule_matches`).
-- Le score est vérifié finement par @tournois/core (scores.ts) ; la base recalcule le vainqueur avec les
-- mêmes règles, classe les poules (`pool_standings`, mêmes critères que standings.ts) et remplit la phase
-- finale après chaque score (`refresh_draw_bracket`) : l'organisateur, un arbitre ou un joueur qui confirme
-- un score obtiennent le même tableau, quel que soit l'appareil.
--
-- Droits :
--   * planning : organisateur et co-organisateurs (RLS des matchs + `schedule_matches`) ;
--   * scores : organisateur, co-organisateurs et arbitres, uniquement par `save_match_result`,
--     `clear_match_result`, `set_match_live` (security definer, rôle vérifié) ;
--   * joueurs : si l'option est active, le compte qui a inscrit une équipe (`teams.registered_by`) propose
--     le score de son match (`report_match_score`) ; le compte de l'équipe adverse confirme ou conteste
--     (`respond_match_score`) ; `my_player_matches` liste ses matchs.
-- =============================================================================

-- ---------- Colonnes ----------------------------------------------------------

alter table public.tournaments
  add column player_score_entry boolean not null default false;
comment on column public.tournaments.player_score_entry is
  'Option : les joueurs saisissent le score de leur match, l''équipe adverse confirme (désactivée par défaut).';

alter table public.draws
  add column consolation text not null default 'none'
    check (consolation in ('none', 'first_round_losers', 'non_qualified'));
comment on column public.draws.consolation is
  'Tableau de consolante : perdants du 1er tour de la phase finale, ou équipes non qualifiées des poules.';

-- Formats par phase : tableau principal ou consolante.
alter table public.draw_phase_formats
  add column bracket text not null default 'main' check (bracket in ('main', 'consolation'));

alter table public.matches drop constraint matches_phase_format_fkey;
alter table public.draw_phase_formats drop constraint draw_phase_formats_pkey;
alter table public.draw_phase_formats add primary key (draw_id, bracket, phase);

alter table public.matches
  add column bracket text not null default 'main' check (bracket in ('main', 'consolation')),
  add column finish text check (finish in ('played', 'walkover', 'retired')),
  add column started_at timestamptz,
  add column scored_at timestamptz,
  add column scored_by uuid references auth.users (id) on delete set null,
  add constraint matches_pool_bracket_check check (pool_id is null or bracket = 'main'),
  add constraint matches_phase_format_fkey foreign key (draw_id, bracket, phase)
    references public.draw_phase_formats (draw_id, bracket, phase) deferrable initially immediate;

drop index public.matches_knockout_slot_unique;
create unique index matches_knockout_slot_unique on public.matches (draw_id, bracket, phase, slot) where pool_id is null;
create index matches_status_idx on public.matches (draw_id, status);

comment on column public.matches.duration_minutes is 'Durée personnalisée (minutes) ; null : durée standard du tableau (draws.match_minutes).';
comment on column public.matches.finish is 'Fin d''un match terminé : played, walkover (forfait, sans score), retired (abandon, score partiel).';

-- Places de phase finale : + perdant d'un match, + n-ième non-qualifié (consolante).
create or replace function public.is_match_source(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and case p ->> 'type'
      when 'pool_rank' then jsonb_typeof(p -> 'pool') = 'number' and jsonb_typeof(p -> 'rank') = 'number'
      when 'best_rank' then jsonb_typeof(p -> 'rank') = 'number' and jsonb_typeof(p -> 'index') = 'number'
      when 'winner' then p ->> 'phase' in ('barrages', 'r64', 'r32', 'r16', 'r8', 'r4', 'r2') and jsonb_typeof(p -> 'slot') = 'number'
      when 'loser' then p ->> 'phase' in ('barrages', 'r64', 'r32', 'r16', 'r8', 'r4', 'r2') and jsonb_typeof(p -> 'slot') = 'number'
      when 'rest' then jsonb_typeof(p -> 'index') = 'number'
      else false
    end
  );
$$;

-- ---------- Score proposé par une équipe (option joueurs) -------------------

create table public.match_score_reports (
  match_id uuid primary key references public.matches (id) on delete cascade,
  -- Équipe qui propose le score
  team_id uuid not null references public.teams (id) on delete cascade,
  reported_by uuid references auth.users (id) on delete set null,
  score jsonb check (score is null or jsonb_typeof(score) = 'object'),
  finish text not null check (finish in ('played', 'walkover', 'retired')),
  winner uuid references public.teams (id) on delete set null,
  -- pending : attend l'équipe adverse ; disputed : contesté (« À traiter »)
  status text not null default 'pending' check (status in ('pending', 'disputed')),
  responded_by uuid references auth.users (id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger match_score_reports_set_updated_at before update on public.match_score_reports
  for each row execute function public.set_updated_at();
comment on table public.match_score_reports is 'Score proposé par un joueur (option du tournoi), en attente de confirmation par l''équipe adverse.';

alter table public.match_score_reports enable row level security;
create policy "Scores proposés : organisation et équipes du match"
  on public.match_score_reports for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id
      and (
        public.is_draw_member(m.draw_id)
        or exists (select 1 from public.teams t where t.id in (m.team_a, m.team_b) and t.registered_by = (select auth.uid()))
      )
  ));
-- Écriture uniquement par les fonctions report_match_score / respond_match_score / save_match_result.
revoke all on public.match_score_reports from anon;
revoke insert, update, delete on public.match_score_reports from authenticated;
grant select on public.match_score_reports to authenticated;

-- ---------- Intégrité --------------------------------------------------------

-- La consolante est figée une fois les poules générées (comme le nombre de poules et de qualifiés).
create function public.protect_draw_consolation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.consolation is distinct from old.consolation and exists (select 1 from public.pools p where p.draw_id = new.id) then
    raise exception 'Les poules sont générées : supprimez-les d''abord pour changer la consolante.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger draws_protect_consolation before update of consolation on public.draws
  for each row execute function public.protect_draw_consolation();

-- ---------- Score : vainqueur et totaux (mêmes règles que @tournois/core) ----

-- Vainqueur d'après le score : 'a', 'b' ou null (égalité, score incomplet).
-- sets : plus de sets gagnés ; buts : plus de buts, puis séance de tirs au but.
create function public.match_score_winner(p_score jsonb) returns text
language sql immutable set search_path = '' as $$
  select case p_score ->> 'kind'
    when 'sets' then (
      select case when sum(case when (s ->> 0)::int > (s ->> 1)::int then 1 else 0 end)
                     > sum(case when (s ->> 1)::int > (s ->> 0)::int then 1 else 0 end) then 'a'
                  when sum(case when (s ->> 1)::int > (s ->> 0)::int then 1 else 0 end)
                     > sum(case when (s ->> 0)::int > (s ->> 1)::int then 1 else 0 end) then 'b' end
      from jsonb_array_elements(coalesce(p_score -> 'sets', '[]'::jsonb)) s
    )
    when 'goals' then case
      when (p_score ->> 'a')::int > (p_score ->> 'b')::int then 'a'
      when (p_score ->> 'b')::int > (p_score ->> 'a')::int then 'b'
      when jsonb_typeof(p_score -> 'shootout') = 'array' and (p_score -> 'shootout' ->> 0)::int > (p_score -> 'shootout' ->> 1)::int then 'a'
      when jsonb_typeof(p_score -> 'shootout') = 'array' and (p_score -> 'shootout' ->> 1)::int > (p_score -> 'shootout' ->> 0)::int then 'b'
    end
  end;
$$;

-- Totaux pour le classement : sets (ou buts) et jeux / points (ou buts) de chaque équipe.
-- Le dernier set d'un score « lastSetPoints » (super tie-break) compte 1-0 en jeux.
create function public.match_score_totals(p_score jsonb, out main_a int, out main_b int, out second_a int, out second_b int)
language sql immutable set search_path = '' as $$
  select
    case when p_score ->> 'kind' = 'goals' then (p_score ->> 'a')::int else coalesce(x.sa, 0) end,
    case when p_score ->> 'kind' = 'goals' then (p_score ->> 'b')::int else coalesce(x.sb, 0) end,
    case when p_score ->> 'kind' = 'goals' then (p_score ->> 'a')::int else coalesce(x.ga, 0) end,
    case when p_score ->> 'kind' = 'goals' then (p_score ->> 'b')::int else coalesce(x.gb, 0) end
  from (
    select
      sum(case when a > b then 1 else 0 end)::int as sa,
      sum(case when b > a then 1 else 0 end)::int as sb,
      sum(case when last and points then (case when a > b then 1 else 0 end) else a end)::int as ga,
      sum(case when last and points then (case when b > a then 1 else 0 end) else b end)::int as gb
    from (
      select (s ->> 0)::int as a, (s ->> 1)::int as b,
        ord = jsonb_array_length(p_score -> 'sets') as last,
        coalesce((p_score ->> 'lastSetPoints')::boolean, false) as points
      from jsonb_array_elements(case when p_score ->> 'kind' = 'sets' then p_score -> 'sets' else '[]'::jsonb end) with ordinality as e (s, ord)
    ) y
  ) x;
$$;

-- ---------- Classements de poule ---------------------------------------------

-- Classement de toutes les poules d'un tableau (critères : voir @tournois/core, standings.ts) :
-- points, confrontation directe entre équipes à égalité de points, différence de sets / buts,
-- différence de jeux / points (sets) ou buts marqués (chronométré), tête de série, ordre dans la poule.
-- `cross_index` : rang de l'équipe parmi celles de même place des autres poules (moyennes par match).
create function public.pool_standings(p_draw_id uuid)
returns table (
  pool_id uuid, pool_position integer, team_id uuid, rank integer, played integer, points integer,
  main_diff integer, second_key integer, ts integer, cross_index integer, pool_complete boolean
)
language sql stable security definer set search_path = '' as $$
  with d as (select * from public.draws where id = p_draw_id),
  fin as (
    select m.* from public.matches m
    where m.draw_id = p_draw_id and m.pool_id is not null and m.status = 'finished' and m.team_a is not null and m.team_b is not null
  ),
  scoring as (select coalesce((select f.score ->> 'kind' from fin f where f.score is not null order by f.number limit 1), 'sets') as kind),
  side as (
    select f.id, f.pool_id, f.team_a as team, f.team_b as opp, f.winner, f.finish, t.main_a as mf, t.main_b as ma, t.second_a as sf, t.second_b as sa
    from fin f cross join lateral public.match_score_totals(f.score) t
    union all
    select f.id, f.pool_id, f.team_b, f.team_a, f.winner, f.finish, t.main_b, t.main_a, t.second_b, t.second_a
    from fin f cross join lateral public.match_score_totals(f.score) t
  ),
  pts as (
    select s.*, case
      when s.winner is null then d.points_per_draw
      when s.winner = s.team then d.points_per_win
      when s.finish = 'walkover' then 0
      else d.points_per_loss end as p
    from side s cross join d
  ),
  seeds as (select r.team_id, r.ts from public.draw_teams_ranked(p_draw_id) r),
  agg as (
    select pt.pool_id, po.position as pool_position, pt.team_id, pt.position as team_position,
      count(p.id)::int as played,
      coalesce(sum(p.p), 0)::int as points,
      coalesce(sum(p.mf - p.ma), 0)::int as main_diff,
      coalesce(sum(p.sf - p.sa), 0)::int as second_diff,
      coalesce(sum(p.sf), 0)::int as second_for
    from public.pool_teams pt
    join public.pools po on po.id = pt.pool_id and po.draw_id = p_draw_id
    left join pts p on p.team = pt.team_id and p.pool_id = pt.pool_id
    group by pt.pool_id, po.position, pt.team_id, pt.position
  ),
  h2h as (
    select p.team, sum(p.p)::int as h
    from pts p
    join agg a1 on a1.team_id = p.team
    join agg a2 on a2.team_id = p.opp
    where a1.points = a2.points
    group by p.team
  ),
  ranked as (
    select a.*, coalesce(h.h, 0) as head_to_head,
      case when (select kind from scoring) = 'goals' then a.second_for else a.second_diff end as second_key,
      coalesce(s.ts, 2147483647) as ts,
      not exists (
        select 1 from public.matches m
        where m.pool_id = a.pool_id and m.status not in ('finished', 'cancelled')
      ) and exists (select 1 from public.matches m where m.pool_id = a.pool_id) as pool_complete
    from agg a
    left join h2h h on h.team = a.team_id
    left join seeds s on s.team_id = a.team_id
  ),
  in_pool as (
    select r.*, (row_number() over (
      partition by r.pool_id
      order by r.points desc, r.head_to_head desc, r.main_diff desc, r.second_key desc, r.ts asc, r.team_position asc
    ))::int as rank
    from ranked r
  )
  select i.pool_id, i.pool_position, i.team_id, i.rank, i.played, i.points, i.main_diff, i.second_key, i.ts,
    (row_number() over (
      partition by i.rank
      order by coalesce(i.points::numeric / nullif(i.played, 0), 0) desc,
        coalesce(i.main_diff::numeric / nullif(i.played, 0), 0) desc,
        coalesce(i.second_key::numeric / nullif(i.played, 0), 0) desc,
        i.ts asc, i.pool_position asc
    ))::int as cross_index,
    i.pool_complete
  from in_pool i;
$$;
revoke execute on function public.pool_standings(uuid) from public, anon, authenticated;

-- Équipe d'une place de phase finale, d'après les résultats (null : pas encore connue).
create function public.resolve_match_source(p_draw_id uuid, p_source jsonb, p_bracket text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.draws%rowtype;
  v_pools integer;
  v_per_pool integer;
  v_best integer;
  v_all_complete boolean;
  v_team uuid;
  m public.matches%rowtype;
begin
  if p_source is null then
    return null;
  end if;
  select * into d from public.draws where id = p_draw_id;
  case p_source ->> 'type'
    when 'pool_rank' then
      select s.team_id into v_team from public.pool_standings(p_draw_id) s
      where s.pool_position = (p_source ->> 'pool')::int and s.rank = (p_source ->> 'rank')::int and s.pool_complete;
      return v_team;
    when 'winner', 'loser' then
      select * into m from public.matches x
      where x.draw_id = p_draw_id and x.pool_id is null
        and x.bracket = case when p_source ->> 'type' = 'loser' then 'main' else p_bracket end
        and x.phase = (p_source ->> 'phase')::public.draw_phase and x.slot = (p_source ->> 'slot')::int;
      if m.id is null or m.status <> 'finished' or m.winner is null then
        return null;
      end if;
      if p_source ->> 'type' = 'winner' then
        return m.winner;
      end if;
      return case when m.winner = m.team_a then m.team_b else m.team_a end;
    else
      -- best_rank / rest : toutes les poules doivent être terminées.
      select count(*) into v_pools from public.pools where draw_id = p_draw_id;
      select v_pools > 0 and bool_and(s.pool_complete) into v_all_complete from public.pool_standings(p_draw_id) s;
      if not coalesce(v_all_complete, false) then
        return null;
      end if;
      v_per_pool := d.qualified_count / v_pools;
      v_best := d.qualified_count - v_per_pool * v_pools;
      if p_source ->> 'type' = 'best_rank' then
        select s.team_id into v_team from public.pool_standings(p_draw_id) s
        where s.rank = (p_source ->> 'rank')::int and s.cross_index = (p_source ->> 'index')::int;
        return v_team;
      end if;
      select s.team_id into v_team from public.pool_standings(p_draw_id) s
      where s.rank > v_per_pool and not (s.rank = v_per_pool + 1 and s.cross_index <= v_best)
      order by s.rank, s.cross_index
      offset (p_source ->> 'index')::int - 1 limit 1;
      return v_team;
  end case;
end;
$$;
revoke execute on function public.resolve_match_source(uuid, jsonb, text) from public, anon, authenticated;

-- Remplit les places de la phase finale (et de la consolante) d'après les résultats, tour par tour.
-- Une place qui changerait dans un match déjà commencé bloque tout (la transaction est annulée).
create function public.refresh_draw_bracket(p_draw_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  v_a uuid;
  v_b uuid;
begin
  for m in
    select * from public.matches
    where draw_id = p_draw_id and pool_id is null
    order by array_position(array['barrages', 'r64', 'r32', 'r16', 'r8', 'r4', 'r2']::text[], phase::text),
      case bracket when 'main' then 0 else 1 end, slot
  loop
    v_a := public.resolve_match_source(p_draw_id, m.source_a, m.bracket);
    v_b := public.resolve_match_source(p_draw_id, m.source_b, m.bracket);
    if v_a is not distinct from m.team_a and v_b is not distinct from m.team_b then
      continue;
    end if;
    if m.status <> 'scheduled' or m.score is not null or m.winner is not null then
      raise exception 'Correction impossible : le match n°% (suivant dans le tableau) a déjà commencé. Effacez d''abord son score.', m.number
        using errcode = '23514';
    end if;
    -- Une même équipe ne peut pas occuper deux places (résultat partiel) : la place reste vide.
    if v_a is not null and v_a = v_b then
      v_b := null;
    end if;
    update public.matches set team_a = v_a, team_b = v_b where id = m.id;
  end loop;
end;
$$;
revoke execute on function public.refresh_draw_bracket(uuid) from public, anon, authenticated;

-- Vérifie un résultat et renvoie le vainqueur (null : match nul de poule permis).
create function public.check_match_result(p_match_id uuid, p_score jsonb, p_finish text, p_winner uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  v_sport public.sport;
  v_format jsonb;
  v_side text;
  v_winner uuid;
begin
  select * into m from public.matches where id = p_match_id;
  if m.id is null then
    raise exception 'Match introuvable.' using errcode = 'P0002';
  end if;
  if m.team_a is null or m.team_b is null then
    raise exception 'Les deux équipes du match ne sont pas encore connues.' using errcode = '23514';
  end if;
  if p_finish is null or p_finish not in ('played', 'walkover', 'retired') then
    raise exception 'Score invalide.' using errcode = '22023';
  end if;
  if p_winner is not null and p_winner not in (m.team_a, m.team_b) then
    raise exception 'Le vainqueur doit être l''une des deux équipes du match.' using errcode = '23514';
  end if;
  if p_finish <> 'played' then
    if p_winner is null then
      raise exception 'Choisissez le vainqueur du match.' using errcode = '23514';
    end if;
    return p_winner;
  end if;

  select t.sport into v_sport from public.draws d join public.tournaments t on t.id = d.tournament_id where d.id = m.draw_id;
  select score_format into v_format from public.draw_phase_formats where draw_id = m.draw_id and bracket = m.bracket and phase = m.phase;
  if p_score is null or jsonb_typeof(p_score) <> 'object' or p_score ->> 'kind' is null
     or (p_score ->> 'kind' = 'goals') <> (v_format ->> 'type' = 'timed')
     or (p_score ->> 'kind' = 'sets' and (jsonb_typeof(p_score -> 'sets') <> 'array' or jsonb_array_length(p_score -> 'sets') = 0))
     or (p_score ->> 'kind' = 'goals' and (jsonb_typeof(p_score -> 'a') <> 'number' or jsonb_typeof(p_score -> 'b') <> 'number')) then
    raise exception 'Score invalide.' using errcode = '22023';
  end if;
  v_side := public.match_score_winner(p_score);
  if v_side is null then
    if m.phase = 'poules' and v_sport in ('football', 'handball', 'rugby') then
      return null;
    end if;
    if m.phase <> 'poules' and p_winner is not null and v_format ->> 'type' = 'timed' then
      return p_winner;
    end if;
    raise exception 'Il faut un vainqueur : complétez le score ou le départage.' using errcode = '23514';
  end if;
  v_winner := case v_side when 'a' then m.team_a else m.team_b end;
  if p_winner is not null and p_winner <> v_winner then
    raise exception 'Le vainqueur ne correspond pas au score.' using errcode = '23514';
  end if;
  return v_winner;
end;
$$;
revoke execute on function public.check_match_result(uuid, jsonb, text, uuid) from public, anon, authenticated;

-- Enregistre un résultat (match terminé) puis remplit la phase finale.
create function public.apply_match_result(p_match_id uuid, p_score jsonb, p_finish text, p_winner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_winner uuid;
  v_draw uuid;
begin
  v_winner := public.check_match_result(p_match_id, p_score, p_finish, p_winner);
  update public.matches set
    score = case when p_finish = 'walkover' then null else p_score end,
    winner = v_winner,
    finish = p_finish,
    status = 'finished',
    started_at = coalesce(started_at, now()),
    scored_at = now(),
    scored_by = (select auth.uid())
  where id = p_match_id
  returning draw_id into v_draw;
  delete from public.match_score_reports where match_id = p_match_id;
  perform public.refresh_draw_bracket(v_draw);
end;
$$;
revoke execute on function public.apply_match_result(uuid, jsonb, text, uuid) from public, anon, authenticated;

-- L'utilisateur peut saisir les scores de ce match : organisateur, co-organisateur ou arbitre.
create function public.can_score_match(p_match_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m join public.draws d on d.id = m.draw_id
    where m.id = p_match_id
      and public.is_tournament_member(d.tournament_id, array['organizer', 'co_organizer', 'referee']::public.member_role[])
  );
$$;
revoke execute on function public.can_score_match(uuid) from public;
grant execute on function public.can_score_match(uuid) to authenticated;

-- ---------- Fonctions métier : scores ---------------------------------------

-- Score final (ou correction) : organisateur, co-organisateurs, arbitres.
-- p_finish : played | walkover | retired ; p_winner : obligatoire pour un forfait / abandon, ou pour
-- désigner l'équipe qualifiée d'une égalité sans départage en phase finale.
create function public.save_match_result(p_match_id uuid, p_score jsonb, p_finish text, p_winner uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_score_match(p_match_id) then
    raise exception 'Vous ne pouvez pas saisir le score de ce match.' using errcode = '42501';
  end if;
  perform 1 from public.matches where id = p_match_id for update;
  perform public.apply_match_result(p_match_id, p_score, p_finish, p_winner);
end;
$$;

-- Efface le score (retour « à venir ») ; la phase finale est recalculée.
create function public.clear_match_result(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_draw uuid;
begin
  if not public.can_score_match(p_match_id) then
    raise exception 'Vous ne pouvez pas saisir le score de ce match.' using errcode = '42501';
  end if;
  update public.matches set score = null, winner = null, finish = null, status = 'scheduled',
    started_at = null, scored_at = null, scored_by = null
  where id = p_match_id
  returning draw_id into v_draw;
  delete from public.match_score_reports where match_id = p_match_id;
  perform public.refresh_draw_bracket(v_draw);
end;
$$;

-- Match en cours (bouton LIVE, en attendant le score point par point du lot 5) ou retour « à venir ».
create function public.set_match_live(p_match_id uuid, p_live boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
begin
  if not public.can_score_match(p_match_id) then
    raise exception 'Vous ne pouvez pas saisir le score de ce match.' using errcode = '42501';
  end if;
  select * into m from public.matches where id = p_match_id for update;
  if m.status = 'finished' then
    raise exception 'Ce match est terminé : corrigez ou effacez son score.' using errcode = '23514';
  end if;
  if p_live and (m.team_a is null or m.team_b is null) then
    raise exception 'Les deux équipes du match ne sont pas encore connues.' using errcode = '23514';
  end if;
  update public.matches set
    status = case when p_live then 'in_progress' else 'scheduled' end::public.match_status,
    started_at = case when p_live then coalesce(started_at, now()) end
  where id = p_match_id;
end;
$$;

-- ---------- Fonctions métier : planning --------------------------------------

-- Place, déplace ou retire des matchs (placement manuel, automatique, retard) en une transaction.
-- p_items : [{ "match_id": uuid, "court_id": uuid | null, "starts_at": timestamptz | null,
--              "duration_minutes"?: int | null }] — sans la clé duration_minutes, la durée est conservée.
create function public.schedule_matches(p_tournament_id uuid, p_items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_item jsonb;
  v_court uuid;
  v_start timestamptz;
  v_count integer := 0;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas modifier le planning de ce tournoi.' using errcode = '42501';
  end if;
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_court := nullif(v_item ->> 'court_id', '')::uuid;
    v_start := nullif(v_item ->> 'starts_at', '')::timestamptz;
    if (v_court is null) <> (v_start is null) then
      raise exception 'Choisissez un terrain et une heure de début.' using errcode = '23514';
    end if;
    if v_court is not null and not exists (select 1 from public.courts c where c.id = v_court and c.tournament_id = p_tournament_id) then
      raise exception 'Terrain introuvable.' using errcode = 'P0002';
    end if;
    update public.matches m set
      court_id = v_court,
      starts_at = v_start,
      duration_minutes = case when v_item ? 'duration_minutes' then nullif(v_item ->> 'duration_minutes', '')::integer else m.duration_minutes end
    from public.draws d
    where m.id = (v_item ->> 'match_id')::uuid and d.id = m.draw_id and d.tournament_id = p_tournament_id;
    if not found then
      raise exception 'Match introuvable.' using errcode = 'P0002';
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------- Fonctions métier : scores saisis par les joueurs ----------------

-- Équipe du match inscrite par l'utilisateur courant (null s'il ne joue pas ce match).
create function public.my_team_in_match(p_match_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select t.id from public.matches m join public.teams t on t.id in (m.team_a, m.team_b)
  where m.id = p_match_id and t.registered_by = (select auth.uid())
  order by (t.id = m.team_a) desc
  limit 1;
$$;
revoke execute on function public.my_team_in_match(uuid) from public, anon;
grant execute on function public.my_team_in_match(uuid) to authenticated;

-- Un joueur propose le score de son match (option du tournoi activée) ; l'équipe adverse confirmera.
create function public.report_match_score(p_match_id uuid, p_score jsonb, p_finish text, p_winner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  m public.matches%rowtype;
  v_enabled boolean;
  v_team uuid;
  v_winner uuid;
  r public.match_score_reports%rowtype;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour saisir un score.' using errcode = '42501';
  end if;
  select * into m from public.matches where id = p_match_id for update;
  if m.id is null then
    raise exception 'Match introuvable.' using errcode = 'P0002';
  end if;
  select t.player_score_entry into v_enabled from public.draws d join public.tournaments t on t.id = d.tournament_id where d.id = m.draw_id;
  if not coalesce(v_enabled, false) then
    raise exception 'La saisie des scores par les joueurs n''est pas activée pour ce tournoi.' using errcode = '42501';
  end if;
  v_team := public.my_team_in_match(p_match_id);
  if v_team is null then
    raise exception 'Vous ne jouez pas ce match.' using errcode = '42501';
  end if;
  if m.status = 'finished' then
    raise exception 'Ce match a déjà un score.' using errcode = '23514';
  end if;
  select * into r from public.match_score_reports where match_id = p_match_id;
  if r.match_id is not null and r.team_id <> v_team and r.status = 'pending' then
    raise exception 'Votre adversaire a déjà saisi un score : confirmez-le ou contestez-le.' using errcode = '23514';
  end if;
  v_winner := public.check_match_result(p_match_id, p_score, p_finish, p_winner);
  insert into public.match_score_reports (match_id, team_id, reported_by, score, finish, winner, status, responded_by, responded_at)
  values (p_match_id, v_team, v_uid, case when p_finish = 'walkover' then null else p_score end, p_finish, v_winner, 'pending', null, null)
  on conflict (match_id) do update set
    team_id = excluded.team_id, reported_by = excluded.reported_by, score = excluded.score, finish = excluded.finish,
    winner = excluded.winner, status = 'pending', responded_by = null, responded_at = null;
end;
$$;

-- L'équipe adverse confirme (le score devient officiel, la phase finale se remplit) ou conteste
-- (le match apparaît dans « À traiter » ; l'organisateur tranche).
create function public.respond_match_score(p_match_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.match_score_reports%rowtype;
  m public.matches%rowtype;
  v_team uuid;
begin
  select * into m from public.matches where id = p_match_id for update;
  select * into r from public.match_score_reports where match_id = p_match_id;
  if r.match_id is null then
    raise exception 'Aucun score à confirmer pour ce match.' using errcode = 'P0002';
  end if;
  select t.id into v_team from public.teams t
  where t.id in (m.team_a, m.team_b) and t.id <> r.team_id and t.registered_by = (select auth.uid());
  if v_team is null then
    raise exception 'Seule l''équipe adverse peut confirmer ce score.' using errcode = '42501';
  end if;
  if p_accept then
    perform public.apply_match_result(p_match_id, coalesce(r.score, '{}'::jsonb), r.finish, r.winner);
  else
    update public.match_score_reports set status = 'disputed', responded_by = (select auth.uid()), responded_at = now()
    where match_id = p_match_id;
  end if;
end;
$$;

-- Matchs des équipes inscrites par l'utilisateur courant (écran « Mes matchs à valider »).
create function public.my_player_matches() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'starts_at' nulls last, x ->> 'number'), '[]'::jsonb) from (
    select jsonb_build_object(
      'match_id', m.id, 'number', m.number, 'phase', m.phase, 'bracket', m.bracket, 'slot', m.slot,
      'pool_position', po.position, 'round', m.round,
      'status', m.status, 'finish', m.finish, 'score', m.score, 'winner', m.winner,
      'starts_at', m.starts_at, 'court', c.name,
      'team_a', m.team_a, 'team_b', m.team_b,
      'team_a_name', (select coalesce(nullif(btrim(ta.name), ''), string_agg(p.full_name, ' / ' order by p.slot))
                      from public.teams ta left join public.team_players p on p.team_id = ta.id where ta.id = m.team_a group by ta.name),
      'team_b_name', (select coalesce(nullif(btrim(tb.name), ''), string_agg(p.full_name, ' / ' order by p.slot))
                      from public.teams tb left join public.team_players p on p.team_id = tb.id where tb.id = m.team_b group by tb.name),
      'my_team', mine.id,
      'tournament', jsonb_build_object('id', t.id, 'name', t.name, 'sport', t.sport, 'player_score_entry', t.player_score_entry),
      'draw', jsonb_build_object('id', d.id, 'name', d.name),
      'format', f.score_format,
      'report', (select jsonb_build_object('team_id', r.team_id, 'status', r.status, 'score', r.score, 'finish', r.finish, 'winner', r.winner)
                 from public.match_score_reports r where r.match_id = m.id)
    ) as x
    from public.teams mine
    join public.matches m on mine.id in (m.team_a, m.team_b)
    join public.draws d on d.id = m.draw_id
    join public.tournaments t on t.id = d.tournament_id
    left join public.pools po on po.id = m.pool_id
    left join public.courts c on c.id = m.court_id
    left join public.draw_phase_formats f on f.draw_id = m.draw_id and f.bracket = m.bracket and f.phase = m.phase
    where mine.registered_by = (select auth.uid()) and mine.status = 'confirmed' and m.status <> 'cancelled'
      and m.team_a is not null and m.team_b is not null
  ) q;
$$;

revoke execute on function public.save_match_result(uuid, jsonb, text, uuid) from public, anon;
revoke execute on function public.clear_match_result(uuid) from public, anon;
revoke execute on function public.set_match_live(uuid, boolean) from public, anon;
revoke execute on function public.schedule_matches(uuid, jsonb) from public, anon;
revoke execute on function public.report_match_score(uuid, jsonb, text, uuid) from public, anon;
revoke execute on function public.respond_match_score(uuid, boolean) from public, anon;
revoke execute on function public.my_player_matches() from public, anon;
grant execute on function public.save_match_result(uuid, jsonb, text, uuid) to authenticated;
grant execute on function public.clear_match_result(uuid) to authenticated;
grant execute on function public.set_match_live(uuid, boolean) to authenticated;
grant execute on function public.schedule_matches(uuid, jsonb) to authenticated;
grant execute on function public.report_match_score(uuid, jsonb, text, uuid) to authenticated;
grant execute on function public.respond_match_score(uuid, boolean) to authenticated;
grant execute on function public.my_player_matches() to authenticated;
grant execute on function public.match_score_winner(jsonb) to anon, authenticated;

-- ---------- Fonctions du lot 2 mises à jour ---------------------------------

-- save_draw : + consolante (colonne et formats p_draw.consolation_formats).
create or replace function public.save_draw(p_tournament_id uuid, p_draw_id uuid, p_draw jsonb, p_formats jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_draw_id;
begin
  if v_id is null then
    insert into public.draws (
      tournament_id, name, kind, starts_on, ends_on, team_count, pool_count, qualified_count,
      points_per_win, points_per_draw, points_per_loss, match_minutes, match_margin_minutes, golden_point,
      registration_link, consolation
    ) values (
      p_tournament_id, btrim(p_draw ->> 'name'), (p_draw ->> 'kind')::public.draw_kind,
      (p_draw ->> 'starts_on')::date, (p_draw ->> 'ends_on')::date,
      (p_draw ->> 'team_count')::integer, (p_draw ->> 'pool_count')::integer, (p_draw ->> 'qualified_count')::integer,
      (p_draw ->> 'points_per_win')::integer, (p_draw ->> 'points_per_draw')::integer, (p_draw ->> 'points_per_loss')::integer,
      (p_draw ->> 'match_minutes')::integer, (p_draw ->> 'match_margin_minutes')::integer,
      coalesce((p_draw ->> 'golden_point')::boolean, false),
      coalesce((p_draw ->> 'registration_link')::boolean, false),
      coalesce(p_draw ->> 'consolation', 'none')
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
      registration_link = coalesce((p_draw ->> 'registration_link')::boolean, registration_link),
      consolation = coalesce(p_draw ->> 'consolation', consolation)
    where id = v_id and tournament_id = p_tournament_id;
    if not found then
      raise exception 'Tableau introuvable.' using errcode = 'P0002';
    end if;
  end if;

  -- Formats remplacés : la clé étrangère des matchs (draw_id, bracket, phase) est vérifiée en fin de transaction.
  set constraints public.matches_phase_format_fkey deferred;
  -- Formats de consolante absents de la requête : on garde ceux qui existent (matchs déjà générés).
  delete from public.draw_phase_formats
  where draw_id = v_id and (bracket = 'main' or jsonb_typeof(p_draw -> 'consolation_formats') = 'object');
  insert into public.draw_phase_formats (draw_id, bracket, phase, score_format)
  select v_id, 'main', key::public.draw_phase, value from jsonb_each(coalesce(p_formats, '{}'::jsonb));
  if jsonb_typeof(p_draw -> 'consolation_formats') = 'object' then
    insert into public.draw_phase_formats (draw_id, bracket, phase, score_format)
    select v_id, 'consolation', key::public.draw_phase, value from jsonb_each(p_draw -> 'consolation_formats');
  end if;

  return v_id;
end;
$$;

-- save_draw_generation : + matchs de la consolante (bracket « consolation »).
create or replace function public.save_draw_generation(p_draw_id uuid, p_pools jsonb, p_matches jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  d public.draws%rowtype;
  v_pool_ids uuid[] := '{}';
  v_id uuid;
  v_pool jsonb;
  v_index integer := 0;
  v_teams integer;
  v_size integer;
  v_bracket integer := 1;
  v_consolation integer := 0;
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
  if (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'phase' <> 'poules' and coalesce(m ->> 'bracket', 'main') = 'main'
        and m -> 'source_a' is not null and m -> 'source_b' is not null) <> d.qualified_count - 1
     or (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'phase' <> 'poules' and coalesce(m ->> 'bracket', 'main') = 'main') <> d.qualified_count - 1 then
    raise exception 'Structure de la phase finale incomplète.' using errcode = '23514';
  end if;
  -- Consolante : (équipes - 1) matchs, selon l'option du tableau.
  while v_bracket * 2 <= d.qualified_count and v_bracket < 64 loop
    v_bracket := v_bracket * 2;
  end loop;
  if d.consolation = 'first_round_losers' and v_bracket / 2 >= 2 then
    v_consolation := v_bracket / 2 - 1;
  elsif d.consolation = 'non_qualified' and v_teams - d.qualified_count >= 2 then
    v_consolation := v_teams - d.qualified_count - 1;
  end if;
  if (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'bracket' = 'consolation'
        and m ->> 'phase' <> 'poules' and m -> 'source_a' is not null and m -> 'source_b' is not null) <> v_consolation
     or (select count(*) from jsonb_array_elements(p_matches) m where m ->> 'bracket' = 'consolation') <> v_consolation then
    raise exception 'Structure de la consolante incomplète.' using errcode = '23514';
  end if;

  -- Formats de consolante manquants (effectif différent de celui prévu) : format de la même phase.
  insert into public.draw_phase_formats (draw_id, bracket, phase, score_format)
  select distinct on (ph) p_draw_id, 'consolation', ph, coalesce(
      (select f.score_format from public.draw_phase_formats f where f.draw_id = p_draw_id and f.bracket = 'consolation' order by f.phase desc limit 1),
      (select f.score_format from public.draw_phase_formats f where f.draw_id = p_draw_id and f.bracket = 'main' and f.phase = ph),
      (select f.score_format from public.draw_phase_formats f where f.draw_id = p_draw_id and f.bracket = 'main' and f.phase <> 'poules' order by f.phase desc limit 1))
  from (select (m ->> 'phase')::public.draw_phase as ph from jsonb_array_elements(p_matches) m where m ->> 'bracket' = 'consolation') x
  where not exists (select 1 from public.draw_phase_formats f where f.draw_id = p_draw_id and f.bracket = 'consolation' and f.phase = x.ph);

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

  insert into public.matches (draw_id, phase, bracket, pool_id, round, slot, number, team_a, team_b, source_a, source_b)
  select p_draw_id, (m ->> 'phase')::public.draw_phase, coalesce(m ->> 'bracket', 'main'),
    case when m ->> 'pool' is null then null else v_pool_ids[(m ->> 'pool')::integer + 1] end,
    (m ->> 'round')::integer, (m ->> 'slot')::integer, (m ->> 'number')::integer,
    (m ->> 'team_a')::uuid, (m ->> 'team_b')::uuid,
    case when jsonb_typeof(m -> 'source_a') = 'object' then m -> 'source_a' end,
    case when jsonb_typeof(m -> 'source_b') = 'object' then m -> 'source_b' end
  from jsonb_array_elements(p_matches) m;
end;
$$;
