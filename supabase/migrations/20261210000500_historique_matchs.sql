-- Historique des matchs du joueur connecté (Profil) : matchs terminés des paires où figure le nom de sa
-- fiche ASPS (les paires saisies par un organisateur ne sont pas reliées à un compte : on compare les noms,
-- accents et casse ignorés, comme pour le rattachement).
create or replace function public.my_match_history(p_limit integer default 20)
returns table (
  match_id uuid,
  played_on timestamptz,
  tournament_name text,
  public_slug text,
  sport public.sport,
  draw_name text,
  phase public.draw_phase,
  bracket text,
  slot integer,
  pool_position integer,
  my_side text,
  partner text,
  opponents text,
  score jsonb,
  finish text,
  won boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.player_name_key(rp.full_name) as name_key
    from public.ranked_players rp
    where rp.profile_id = (select auth.uid())
  ),
  my_teams as (
    select distinct tp.team_id
    from public.team_players tp, me
    where public.player_name_key(tp.full_name) = me.name_key
  )
  select m.id,
    coalesce(m.scored_at, m.starts_at, m.updated_at),
    t.name, t.public_slug, t.sport, d.name, m.phase, m.bracket, m.slot, p.position,
    case when m.team_a = mt.team_id then 'a' else 'b' end,
    (select string_agg(tp.full_name, ' / ' order by tp.slot) from public.team_players tp, me
      where tp.team_id = mt.team_id and public.player_name_key(tp.full_name) <> me.name_key),
    (select string_agg(tp.full_name, ' / ' order by tp.slot) from public.team_players tp
      where tp.team_id = case when m.team_a = mt.team_id then m.team_b else m.team_a end),
    m.score, m.finish, m.winner = mt.team_id
  from my_teams mt
  join public.matches m on mt.team_id in (m.team_a, m.team_b)
  join public.draws d on d.id = m.draw_id
  join public.tournaments t on t.id = d.tournament_id
  left join public.pools p on p.id = m.pool_id
  where m.status = 'finished' and t.status = 'published'
  order by coalesce(m.scored_at, m.starts_at, m.updated_at) desc
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke execute on function public.my_match_history(integer) from public, anon;
grant execute on function public.my_match_history(integer) to authenticated;
