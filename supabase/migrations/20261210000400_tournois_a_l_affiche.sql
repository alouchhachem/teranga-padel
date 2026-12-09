-- « À l'affiche » : tournois publics en cours et à venir, avec leur affiche, leur nombre de paires
-- et leurs catégories ASPS (P500 H, P100 F…). Ouvert aux visiteurs.
create or replace function public.featured_tournaments(p_limit integer default 6)
returns table (
  id uuid,
  name text,
  city text,
  venue text,
  organizer_name text,
  starts_on date,
  ends_on date,
  public_slug text,
  following boolean,
  live_count integer,
  team_count integer,
  media jsonb,
  categories text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, t.city, t.venue, t.organizer_name, t.starts_on, t.ends_on, t.public_slug,
    exists (select 1 from public.tournament_follows f where f.tournament_id = t.id and f.user_id = (select auth.uid())),
    (select count(*)::integer from public.matches m join public.draws d on d.id = m.draw_id
      where d.tournament_id = t.id and d.teams_public and m.status = 'in_progress'),
    (select count(*)::integer from public.teams tm join public.draws d on d.id = tm.draw_id
      where d.tournament_id = t.id and tm.status = 'confirmed'),
    coalesce(t.media, '{}'::jsonb),
    coalesce((
      select array_agg(rt.category::text || ' ' || rt.gender::text order by rt.category desc, rt.gender)
      from public.ranking_tournaments rt join public.draws d on d.id = rt.draw_id
      where d.tournament_id = t.id
    ), '{}')
  from public.tournaments t
  where t.status = 'published' and t.visibility = 'public' and t.ends_on >= current_date
  order by t.starts_on <= current_date desc, t.starts_on, t.name
  limit greatest(1, least(coalesce(p_limit, 6), 20));
$$;

revoke execute on function public.featured_tournaments(integer) from public;
grant execute on function public.featured_tournaments(integer) to anon, authenticated;
