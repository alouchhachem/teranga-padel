-- Statut d'un tournoi pour les joueurs : « Inscription ouverte », « Inscription fermée » ou « Clôturé ».
--  * closed_final (Clôturé) : la date de fin est passée ;
--  * open (Inscription ouverte) : au moins un tableau a ses inscriptions ouvertes et sa date limite n'est pas passée ;
--  * closed (Inscription fermée) : sinon.
-- Places par catégorie : capacité du tableau moins les paires confirmées.
create or replace function public.tournament_registration_status(p_tournament_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when t.ends_on < current_date then 'closed_final'
    when exists (
      select 1 from public.draws d
      where d.tournament_id = t.id and d.registration_open
        and (d.registration_closes_at is null or d.registration_closes_at > now())
    ) then 'open'
    else 'closed'
  end
  from public.tournaments t
  where t.id = p_tournament_id;
$$;

-- Tableaux d'un tournoi pour l'affichage public : catégorie ASPS, capacité, paires confirmées, inscriptions.
create or replace function public.tournament_draw_places(p_tournament_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id,
      'name', d.name,
      'category', rt.category,
      'gender', rt.gender,
      'capacity', d.team_count,
      'confirmed', (select count(*) from public.teams tm where tm.draw_id = d.id and tm.status = 'confirmed'),
      'open', d.registration_open and (d.registration_closes_at is null or d.registration_closes_at > now())
    ) order by rt.category desc nulls last, rt.gender, d.name), '[]'::jsonb)
  from public.draws d
  left join public.ranking_tournaments rt on rt.draw_id = d.id
  where d.tournament_id = p_tournament_id;
$$;

-- Page publique (par lien) : statut, tournoi officiel ASPS et places par tableau.
create or replace function public.public_tournament_status(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', public.tournament_registration_status(t.id),
    'official', exists (select 1 from public.ranking_tournaments rt join public.draws d on d.id = rt.draw_id where d.tournament_id = t.id),
    'draws', public.tournament_draw_places(t.id)
  )
  from public.tournaments t
  where t.public_slug = p_slug and t.status = 'published';
$$;

drop function if exists public.featured_tournaments(integer);
create function public.featured_tournaments(p_limit integer default 6)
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
  categories text[],
  registration_status text,
  draws jsonb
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
    ), '{}'),
    public.tournament_registration_status(t.id),
    public.tournament_draw_places(t.id)
  from public.tournaments t
  where t.status = 'published' and t.visibility = 'public' and t.ends_on >= current_date
  order by t.starts_on <= current_date desc, t.starts_on, t.name
  limit greatest(1, least(coalesce(p_limit, 6), 20));
$$;

-- Recherche : le statut s'ajoute aux résultats.
drop function if exists public.search_public_tournaments(text, public.sport, integer);
create function public.search_public_tournaments(p_query text default null, p_sport public.sport default null, p_limit integer default 30)
returns table (id uuid, name text, sport public.sport, city text, venue text, organizer_name text, starts_on date, ends_on date,
  public_slug text, following boolean, live_count integer, registration_status text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, t.sport, t.city, t.venue, t.organizer_name, t.starts_on, t.ends_on, t.public_slug,
    exists (select 1 from public.tournament_follows f where f.tournament_id = t.id and f.user_id = (select auth.uid())),
    (select count(*)::integer from public.matches m join public.draws d on d.id = m.draw_id
      where d.tournament_id = t.id and d.teams_public and m.status = 'in_progress'),
    public.tournament_registration_status(t.id)
  from public.tournaments t
  where t.status = 'published' and t.visibility = 'public'
    and (p_sport is null or t.sport = p_sport)
    and (
      coalesce(btrim(p_query), '') = ''
      or public.search_text(concat_ws(' ', t.name, t.venue, t.city, t.organizer_name))
        like '%' || public.search_text(btrim(p_query)) || '%'
    )
  order by (t.ends_on < current_date), case when t.ends_on >= current_date then t.starts_on end,
    t.ends_on desc, t.name
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

revoke execute on function public.tournament_registration_status(uuid) from public;
revoke execute on function public.tournament_draw_places(uuid) from public;
revoke execute on function public.public_tournament_status(text) from public;
revoke execute on function public.featured_tournaments(integer) from public;
revoke execute on function public.search_public_tournaments(text, public.sport, integer) from public;
grant execute on function public.tournament_registration_status(uuid) to anon, authenticated;
grant execute on function public.tournament_draw_places(uuid) to anon, authenticated;
grant execute on function public.public_tournament_status(text) to anon, authenticated;
grant execute on function public.featured_tournaments(integer) to anon, authenticated;
grant execute on function public.search_public_tournaments(text, public.sport, integer) to anon, authenticated;
