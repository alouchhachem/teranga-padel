-- =============================================================================
-- Rattachement compte ↔ fiche du classement, plus souple :
--  1. automatique si le nom du profil correspond exactement à une fiche, ou si TOUS ses mots
--     (au moins 2) se retrouvent dans une seule fiche libre (« alouch hachem » → « Ali Alouch Hachem ») ;
--  2. sinon l'app propose des noms du classement (suggest_ranked_players) et le joueur choisit sa fiche
--     (link_my_player_choice) : relié tout de suite si la fiche partage au moins 2 mots avec son nom,
--     sinon une demande part en validation à l'ASPS (on ne prend pas la fiche d'un autre en un clic).
-- =============================================================================

-- Mots d'un nom normalisé (clé de rapprochement découpée).
create function public.player_name_tokens(p_name text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_remove(string_to_array(public.player_name_key(p_name), ' '), ''), '{}');
$$;

-- Nombre de mots communs entre deux noms.
create function public.player_name_overlap(a text, b text) returns integer
language sql immutable parallel safe set search_path = '' as $$
  select count(*)::integer from (
    select unnest(public.player_name_tokens(a)) intersect select unnest(public.player_name_tokens(b))
  ) s;
$$;

create or replace function public.link_player_by_name(p_profile uuid, p_full_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := public.player_name_key(p_full_name);
  v_tokens text[] := public.player_name_tokens(p_full_name);
  v_count integer;
  v_player public.ranked_players;
begin
  if exists (select 1 from public.ranked_players where profile_id = p_profile) then
    return 'already_linked';
  end if;
  -- 1. Nom identique.
  select count(*) into v_count from public.ranked_players where name_key = v_key;
  if v_count > 1 then return 'ambiguous'; end if;
  if v_count = 1 then
    select * into v_player from public.ranked_players where name_key = v_key;
  -- 2. Tous les mots du profil (au moins 2) dans une seule fiche.
  elsif cardinality(v_tokens) >= 2 then
    select count(*) into v_count from public.ranked_players
    where public.player_name_tokens(full_name) @> v_tokens;
    if v_count > 1 then return 'ambiguous'; end if;
    if v_count = 0 then return 'not_found'; end if;
    select * into v_player from public.ranked_players where public.player_name_tokens(full_name) @> v_tokens;
  else
    return 'not_found';
  end if;
  if v_player.profile_id is not null then return 'taken'; end if;
  update public.ranked_players set profile_id = p_profile, linked_at = now() where id = v_player.id;
  return 'linked';
end;
$$;
revoke execute on function public.link_player_by_name(uuid, text) from public, anon, authenticated;

-- Noms proposés au joueur connecté : fiches partageant des mots avec la recherche (ou, sans recherche,
-- avec le nom de son profil), les plus proches d'abord. Une recherche partielle (« alou ») marche aussi.
create function public.suggest_ranked_players(p_query text default null)
returns table (player_id uuid, full_name text, sex public.ranking_gender, rank integer, points integer, linked boolean, score integer)
language sql stable security definer set search_path = '' as $$
  with q as (
    select public.player_name_tokens(coalesce(nullif(btrim(p_query), ''),
             (select display_name from public.profiles where id = auth.uid()))) as tokens
  ),
  scored as (
    select p.id, p.full_name, p.sex, p.profile_id is not null as linked,
           (select count(*) from unnest(q.tokens) t
             where exists (select 1 from unnest(public.player_name_tokens(p.full_name)) n
                           where n = t or (char_length(t) >= 3 and n like t || '%')))::integer as score
    from public.ranked_players p, q
    where auth.uid() is not null
  )
  select s.id, s.full_name, s.sex, c.rank, c.points, s.linked, s.score
  from scored s
  left join public.current_ranking c on c.player_id = s.id and c.gender = s.sex
  where s.score > 0
  order by s.score desc, s.linked, c.rank nulls last, s.full_name
  limit 10;
$$;
revoke execute on function public.suggest_ranked_players(text) from public, anon;

-- Le joueur choisit sa fiche dans les propositions.
-- Retourne linked | pending (demande envoyée à l'ASPS) | taken | already_linked.
create function public.link_my_player_choice(p_player uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_player public.ranked_players;
begin
  if v_uid is null then raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.'; end if;
  if exists (select 1 from public.ranked_players where profile_id = v_uid) then return 'already_linked'; end if;
  select * into v_player from public.ranked_players where id = p_player;
  if v_player.id is null then raise exception 'Fiche introuvable.'; end if;
  if v_player.profile_id is not null then return 'taken'; end if;
  select display_name into v_name from public.profiles where id = v_uid;
  if public.player_name_key(v_name) = v_player.name_key or public.player_name_overlap(v_name, v_player.full_name) >= 2 then
    update public.ranked_players set profile_id = v_uid, linked_at = now() where id = v_player.id and profile_id is null;
    return 'linked';
  end if;
  -- Nom trop différent : demande à l'ASPS (une seule en attente par compte, la nouvelle remplace l'ancienne).
  delete from public.player_claims where profile_id = v_uid and status = 'pending';
  insert into public.player_claims (profile_id, player_id) values (v_uid, v_player.id);
  return 'pending';
end;
$$;
revoke execute on function public.link_my_player_choice(uuid) from public, anon;

-- Comptes déjà créés : nouvelle tentative avec la règle élargie.
do $$
declare r record;
begin
  for r in select p.id, p.display_name from public.profiles p
           where not exists (select 1 from public.ranked_players rp where rp.profile_id = p.id) loop
    perform public.link_player_by_name(r.id, r.display_name);
  end loop;
end;
$$;
