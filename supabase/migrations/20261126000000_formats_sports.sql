-- Formats et barèmes officiels par sport : barème complet et ordre de départage du classement des poules.
--
-- Migration additive : `draws.standing_rules` (jsonb, vide par défaut). Vide = règles d'origine, inchangées
-- pour les tableaux existants (forfait 0, ni barème au set décisif ni bonus ; points › confrontation directe ›
-- différence de sets / buts › jeux / points (sets) ou buts marqués (chronométré)). Mêmes règles que
-- @tournois/core (standing-rules.ts, standings.ts). Les nouveaux paramètres de format (prolongation en 2 × 15,
-- mort subite, basket 3x3, tie-break en N points, point décisif du format) vivent dans `draw_phase_formats.score_format`
-- (jsonb déjà libre) ; les essais du rugby dans `matches.score.tries`.

alter table public.draws add column standing_rules jsonb;

comment on column public.draws.standing_rules is
  'Barème et départage (StoredStandingRules de @tournois/core) : forfeit, tightWin, tightLoss, offensiveBonus, defensiveBonus, order. Null : règles d''origine.';

-- Réglages valides (mêmes bornes que storedStandingRulesSchema).
create function public.is_standing_rules(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and jsonb_typeof(p -> 'forfeit') = 'number'
    and (p ->> 'forfeit')::numeric = floor((p ->> 'forfeit')::numeric)
    and (p ->> 'forfeit')::numeric between -5 and 10
    and coalesce(jsonb_typeof(p -> 'tightWin'), 'null') in ('null', 'number')
    and coalesce((p ->> 'tightWin')::numeric between 0 and 10 and (p ->> 'tightWin')::numeric = floor((p ->> 'tightWin')::numeric), true)
    and coalesce(jsonb_typeof(p -> 'tightLoss'), 'null') in ('null', 'number')
    and coalesce((p ->> 'tightLoss')::numeric between 0 and 10 and (p ->> 'tightLoss')::numeric = floor((p ->> 'tightLoss')::numeric), true)
    and (
      coalesce(jsonb_typeof(p -> 'offensiveBonus'), 'null') = 'null'
      or (
        jsonb_typeof(p -> 'offensiveBonus') = 'object'
        and p -> 'offensiveBonus' ->> 'kind' in ('try_margin', 'tries')
        and jsonb_typeof(p -> 'offensiveBonus' -> 'value') = 'number'
        and (p -> 'offensiveBonus' ->> 'value')::numeric in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
      )
    )
    and (
      coalesce(jsonb_typeof(p -> 'defensiveBonus'), 'null') = 'null'
      or (
        jsonb_typeof(p -> 'defensiveBonus') = 'object'
        and jsonb_typeof(p -> 'defensiveBonus' -> 'margin') = 'number'
        and (p -> 'defensiveBonus' ->> 'margin')::numeric = floor((p -> 'defensiveBonus' ->> 'margin')::numeric)
        and (p -> 'defensiveBonus' ->> 'margin')::numeric between 1 and 30
      )
    )
    and jsonb_typeof(p -> 'order') = 'array'
    and jsonb_array_length(p -> 'order') between 1 and 9
    and not exists (
      select 1 from jsonb_array_elements(p -> 'order') e
      where jsonb_typeof(e) <> 'string'
        or e #>> '{}' not in ('points', 'wins', 'head_to_head', 'main_diff', 'main_ratio', 'second_diff', 'second_ratio', 'scored', 'tries')
    )
    and (select count(distinct e) = count(*) from jsonb_array_elements(p -> 'order') e)
  );
$$;

alter table public.draws add constraint draws_standing_rules_check check (public.is_standing_rules(standing_rules));

-- Ratio « pour / contre » (FIVB) : sans rien contre, très grand si l'équipe a marqué (standingRatio).
create function public.standing_ratio(p_for integer, p_against integer) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_against > 0 then p_for::numeric / p_against else p_for::numeric * 1000000 end;
$$;

-- ---------- Classements de poule ---------------------------------------------

-- Classement de toutes les poules d'un tableau (critères : voir @tournois/core, standings.ts) :
-- points d'un match selon le barème (forfait, set décisif FIVB, bonus offensif et défensif du rugby),
-- critères dans l'ordre du tableau (points, victoires, confrontation directe — points obtenus contre les équipes
-- au même nombre de points —, différence et ratio de sets / buts, différence et ratio de jeux / points,
-- jeux / buts marqués, essais), puis tête de série, puis ordre dans la poule.
-- `cross_index` : rang de l'équipe parmi celles de même place des autres poules (mêmes critères sans la
-- confrontation directe, en moyenne par match, les ratios tels quels ; puis tête de série, ordre des poules).
create or replace function public.pool_standings(p_draw_id uuid)
returns table (
  pool_id uuid, pool_position integer, team_id uuid, rank integer, played integer, points integer,
  main_diff integer, second_key integer, ts integer, cross_index integer, pool_complete boolean
)
language sql stable security definer set search_path = '' as $$
  with d as (
    select dr.*, t.sport from public.draws dr join public.tournaments t on t.id = dr.tournament_id where dr.id = p_draw_id
  ),
  r as (
    select
      d.points_per_win as win, d.points_per_draw as draw, d.points_per_loss as loss,
      coalesce((d.standing_rules ->> 'forfeit')::int, 0) as forfeit,
      (d.standing_rules ->> 'tightWin')::int as tight_win,
      (d.standing_rules ->> 'tightLoss')::int as tight_loss,
      d.standing_rules -> 'offensiveBonus' ->> 'kind' as off_kind,
      (d.standing_rules -> 'offensiveBonus' ->> 'value')::int as off_value,
      (d.standing_rules -> 'defensiveBonus' ->> 'margin')::int as def_margin,
      -- Critères retenus (ceux du sport seulement, comme standingRulesOf).
      coalesce((
        select jsonb_agg(c.v order by c.o)
        from jsonb_array_elements_text(d.standing_rules -> 'order') with ordinality c (v, o)
        where (c.v <> 'tries' or d.sport = 'rugby')
          and (d.sport in ('tennis', 'padel', 'volleyball') or c.v not in ('main_ratio', 'second_diff', 'second_ratio'))
      ), case when d.sport in ('tennis', 'padel', 'volleyball') then '["points", "head_to_head", "main_diff", "second_diff"]'::jsonb
              else '["points", "head_to_head", "main_diff", "scored"]'::jsonb end) as crit
    from d
  ),
  fin as (
    select m.* from public.matches m
    where m.draw_id = p_draw_id and m.pool_id is not null and m.status = 'finished' and m.team_a is not null and m.team_b is not null
  ),
  scoring as (select coalesce((select f.score ->> 'kind' from fin f where f.score is not null order by f.number limit 1), 'sets') as kind),
  side as (
    select f.id, f.pool_id, f.team_a as team, f.team_b as opp, f.winner, f.finish, f.score,
      t.main_a as mf, t.main_b as ma, t.second_a as sf, t.second_b as sa,
      case when jsonb_typeof(f.score -> 'tries') = 'array' then (f.score -> 'tries' ->> 0)::int end as tf,
      case when jsonb_typeof(f.score -> 'tries') = 'array' then (f.score -> 'tries' ->> 1)::int end as ta
    from fin f cross join lateral public.match_score_totals(f.score) t
    union all
    select f.id, f.pool_id, f.team_b, f.team_a, f.winner, f.finish, f.score,
      t.main_b, t.main_a, t.second_b, t.second_a,
      case when jsonb_typeof(f.score -> 'tries') = 'array' then (f.score -> 'tries' ->> 1)::int end,
      case when jsonb_typeof(f.score -> 'tries') = 'array' then (f.score -> 'tries' ->> 0)::int end
    from fin f cross join lateral public.match_score_totals(f.score) t
  ),
  flags as (
    select s.*,
      -- Match au set décisif (FIVB) : le perdant a gagné un set de moins que le vainqueur, au moins un.
      (coalesce(s.finish, 'played') <> 'walkover' and s.score ->> 'kind' = 'sets' and abs(s.mf - s.ma) = 1 and least(s.mf, s.ma) >= 1) as tight,
      (case when s.finish = 'played' and s.score ->> 'kind' = 'goals' and r.off_kind is not null and s.tf is not null
              and (case r.off_kind when 'try_margin' then s.tf - s.ta >= r.off_value else s.tf >= r.off_value end) then 1 else 0 end)
      + (case when s.finish = 'played' and s.score ->> 'kind' = 'goals' and r.def_margin is not null
              and s.winner is not null and s.winner <> s.team and s.ma - s.mf <= r.def_margin then 1 else 0 end) as bonus
    from side s cross join r
  ),
  pts as (
    select f.*, case
      when f.winner is null then r.draw
      when f.winner = f.team then case when f.tight and r.tight_win is not null then r.tight_win else r.win end
      when f.finish = 'walkover' then r.forfeit
      else case when f.tight and r.tight_loss is not null then r.tight_loss else r.loss end
    end + f.bonus as p
    from flags f cross join r
  ),
  seeds as (select x.team_id, x.ts from public.draw_teams_ranked(p_draw_id) x),
  agg as (
    select pt.pool_id, po.position as pool_position, pt.team_id, pt.position as team_position,
      count(p.id)::int as played,
      coalesce(sum(p.p), 0)::int as points,
      count(p.id) filter (where p.winner = p.team)::int as wins,
      coalesce(sum(p.mf), 0)::int as main_for,
      coalesce(sum(p.ma), 0)::int as main_against,
      coalesce(sum(p.sf), 0)::int as second_for,
      coalesce(sum(p.sa), 0)::int as second_against,
      coalesce(sum(p.tf), 0)::int as tries_for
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
      coalesce(s.ts, 2147483647) as ts,
      not exists (
        select 1 from public.matches m
        where m.pool_id = a.pool_id and m.status not in ('finished', 'cancelled')
      ) and exists (select 1 from public.matches m where m.pool_id = a.pool_id) as pool_complete
    from agg a
    left join h2h h on h.team = a.team_id
    left join seeds s on s.team_id = a.team_id
  ),
  keyed as (
    select k.*,
      array(
        select case c.v
          when 'points' then k.points::numeric
          when 'wins' then k.wins::numeric
          when 'head_to_head' then k.head_to_head::numeric
          when 'main_diff' then (k.main_for - k.main_against)::numeric
          when 'main_ratio' then public.standing_ratio(k.main_for, k.main_against)
          when 'second_diff' then (k.second_for - k.second_against)::numeric
          when 'second_ratio' then public.standing_ratio(k.second_for, k.second_against)
          when 'scored' then k.second_for::numeric
          when 'tries' then k.tries_for::numeric
        end
        from jsonb_array_elements_text((select crit from r)) with ordinality c (v, o) order by c.o
      ) as keys,
      array(
        select case c.v
          when 'points' then coalesce(k.points::numeric / nullif(k.played, 0), 0)
          when 'wins' then coalesce(k.wins::numeric / nullif(k.played, 0), 0)
          when 'main_diff' then coalesce((k.main_for - k.main_against)::numeric / nullif(k.played, 0), 0)
          when 'main_ratio' then public.standing_ratio(k.main_for, k.main_against)
          when 'second_diff' then coalesce((k.second_for - k.second_against)::numeric / nullif(k.played, 0), 0)
          when 'second_ratio' then public.standing_ratio(k.second_for, k.second_against)
          when 'scored' then coalesce(k.second_for::numeric / nullif(k.played, 0), 0)
          when 'tries' then coalesce(k.tries_for::numeric / nullif(k.played, 0), 0)
        end
        from jsonb_array_elements_text((select crit from r)) with ordinality c (v, o)
        where c.v <> 'head_to_head'
        order by c.o
      ) as cross_keys
    from ranked k
  ),
  in_pool as (
    select k.*, (row_number() over (partition by k.pool_id order by k.keys desc, k.ts asc, k.team_position asc))::int as rank
    from keyed k
  )
  select i.pool_id, i.pool_position, i.team_id, i.rank, i.played, i.points, i.main_for - i.main_against,
    (case when (select kind from scoring) = 'goals' then i.second_for else i.second_for - i.second_against end)::int,
    i.ts,
    (row_number() over (partition by i.rank order by i.cross_keys desc, i.ts asc, i.pool_position asc))::int as cross_index,
    i.pool_complete
  from in_pool i;
$$;
revoke execute on function public.pool_standings(uuid) from public, anon, authenticated;

-- ---------- Enregistrement du tableau : + barème et départage ------------------

create or replace function public.save_draw(p_tournament_id uuid, p_draw_id uuid, p_draw jsonb, p_formats jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_draw_id;
  v_rules jsonb := case when jsonb_typeof(p_draw -> 'standing_rules') = 'object' then p_draw -> 'standing_rules' end;
begin
  if v_id is null then
    insert into public.draws (
      tournament_id, name, kind, starts_on, ends_on, team_count, pool_count, qualified_count,
      points_per_win, points_per_draw, points_per_loss, match_minutes, match_margin_minutes, golden_point,
      registration_link, consolation, standing_rules
    ) values (
      p_tournament_id, btrim(p_draw ->> 'name'), (p_draw ->> 'kind')::public.draw_kind,
      (p_draw ->> 'starts_on')::date, (p_draw ->> 'ends_on')::date,
      (p_draw ->> 'team_count')::integer, (p_draw ->> 'pool_count')::integer, (p_draw ->> 'qualified_count')::integer,
      (p_draw ->> 'points_per_win')::integer, (p_draw ->> 'points_per_draw')::integer, (p_draw ->> 'points_per_loss')::integer,
      (p_draw ->> 'match_minutes')::integer, (p_draw ->> 'match_margin_minutes')::integer,
      coalesce((p_draw ->> 'golden_point')::boolean, false),
      coalesce((p_draw ->> 'registration_link')::boolean, false),
      coalesce(p_draw ->> 'consolation', 'none'),
      v_rules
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
      consolation = coalesce(p_draw ->> 'consolation', consolation),
      -- Clé absente (anciens clients) : réglages gardés ; null : règles d'origine.
      standing_rules = case when p_draw ? 'standing_rules' then v_rules else standing_rules end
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

-- ---------- Écran TV et page publique : + barème du tableau --------------------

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
      'player_score_entry', t.player_score_entry, 'display_settings', t.display_settings,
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
      'player_score_entry', t.player_score_entry, 'public_page', t.public_page,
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
