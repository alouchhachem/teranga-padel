-- Espace club : informations du club, liste de ses tournois, rattachement d'un tournoi créé depuis l'espace club.

alter table public.clubs
  add column address text,
  add column phone text,
  add column email text,
  add column description text;

-- Les membres d'un club voient tous les tournois du club (brouillons compris).
create policy "Tournois du club visibles par ses membres"
  on public.tournaments for select to authenticated
  using (club_id is not null and public.is_club_member(club_id));

-- Clubs du compte connecté, avec son rôle et quelques chiffres.
create or replace function public.my_clubs()
returns table (
  id uuid, name text, city text, address text, phone text, email text, description text,
  role public.club_role, member_count integer, tournament_count integer, official_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.city, c.address, c.phone, c.email, c.description, m.role,
    (select count(*)::integer from public.club_members x where x.club_id = c.id),
    (select count(*)::integer from public.tournaments t where t.club_id = c.id),
    (select count(distinct d.tournament_id)::integer from public.ranking_tournaments rt join public.draws d on d.id = rt.draw_id
      join public.tournaments t on t.id = d.tournament_id where t.club_id = c.id)
  from public.club_members m
  join public.clubs c on c.id = m.club_id
  where m.user_id = (select auth.uid())
  order by m.created_at, c.name;
$$;

-- Membres d'un club (noms affichés des comptes), pour ses membres.
create or replace function public.club_member_list(p_club uuid)
returns table (user_id uuid, display_name text, role public.club_role, is_me boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_club_member(p_club) then
    raise exception 'Réservé aux membres du club.' using errcode = '42501';
  end if;
  return query
    select m.user_id, coalesce(p.display_name, '—'), m.role, m.user_id = (select auth.uid())
    from public.club_members m
    left join public.profiles p on p.id = m.user_id
    where m.club_id = p_club
    order by m.role, p.display_name;
end;
$$;

-- Tournois d'un club : brouillons et publiés, avec statut, affiche et places par tableau.
create or replace function public.club_tournaments(p_club uuid)
returns table (
  id uuid, name text, starts_on date, ends_on date, venue text, city text, status public.tournament_status,
  public_slug text, media jsonb, registration_status text, official boolean, team_count integer, draws jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_club_member(p_club) then
    raise exception 'Réservé aux membres du club.' using errcode = '42501';
  end if;
  return query
    select t.id, t.name, t.starts_on, t.ends_on, t.venue, t.city, t.status, t.public_slug, coalesce(t.media, '{}'::jsonb),
      public.tournament_registration_status(t.id),
      exists (select 1 from public.ranking_tournaments rt join public.draws d on d.id = rt.draw_id where d.tournament_id = t.id),
      (select count(*)::integer from public.teams tm join public.draws d on d.id = tm.draw_id
        where d.tournament_id = t.id and tm.status = 'confirmed'),
      public.tournament_draw_places(t.id)
    from public.tournaments t
    where t.club_id = p_club
    order by (t.ends_on < current_date), case when t.ends_on >= current_date then t.starts_on end, t.ends_on desc, t.name;
end;
$$;

-- Informations du club, modifiables par ses gérants.
create or replace function public.update_club(
  p_club uuid, p_name text, p_city text, p_address text, p_phone text, p_email text, p_description text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.club_members where club_id = p_club and user_id = (select auth.uid()) and role = 'manager') then
    raise exception 'Seuls les gérants du club peuvent modifier ses informations.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'Le nom du club est obligatoire.' using errcode = '23514';
  end if;
  update public.clubs set
    name = btrim(p_name),
    city = nullif(btrim(coalesce(p_city, '')), ''),
    address = nullif(btrim(coalesce(p_address, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''),
    email = nullif(btrim(coalesce(p_email, '')), ''),
    description = nullif(btrim(coalesce(p_description, '')), '')
  where id = p_club;
end;
$$;

-- Tournoi créé depuis l'espace club : rattaché au club (organisateur du tournoi et membre du club).
create or replace function public.assign_tournament_club(p_tournament uuid, p_club uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_club_member(p_club) then
    raise exception 'Réservé aux membres du club.' using errcode = '42501';
  end if;
  update public.tournaments set club_id = p_club
  where id = p_tournament and owner_id = (select auth.uid());
  if not found then
    raise exception 'Vous ne pouvez pas modifier ce tournoi.' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.my_clubs() from public, anon;
revoke execute on function public.club_member_list(uuid) from public, anon;
revoke execute on function public.club_tournaments(uuid) from public, anon;
revoke execute on function public.update_club(uuid, text, text, text, text, text, text) from public, anon;
revoke execute on function public.assign_tournament_club(uuid, uuid) from public, anon;
grant execute on function public.my_clubs() to authenticated;
grant execute on function public.club_member_list(uuid) to authenticated;
grant execute on function public.club_tournaments(uuid) to authenticated;
grant execute on function public.update_club(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.assign_tournament_club(uuid, uuid) to authenticated;
