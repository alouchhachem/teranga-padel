-- =============================================================================
-- Classement officiel ASPS (Association Sportive Padel Sénégal)
--
-- Guide de la compétition 2026, § IV : deux classements individuels (Messieurs, Dames),
-- glissants sur 12 mois, somme des 7 meilleurs résultats ; à égalité de points, même rang.
--
--  ranked_players       fiche de chaque joueur classé (publique), reliée au plus à un compte
--  ranking_editions     classements publiés (import du PDF ASPS, ou calculés par l'app)
--  ranking_entries      lignes d'un classement publié (rang, points, tournois disputés)
--  ranking_tournaments  tournois homologués qui rapportent des points (catégorie P50..P500)
--  ranking_results      points de chaque joueur dans un tournoi homologué
--  player_claims        demandes de rattachement compte ↔ fiche (homonymes, nom différent)
--  clubs / club_members accès Club : organisateurs de tournois
--  asps_admins          administrateurs de l'association (homologation, validation, publication)
--
-- Lecture : tout est public (anon compris) sauf les demandes de rattachement et les membres des clubs.
-- Écriture : uniquement par les fonctions ci-dessous (security definer) ou par un admin ASPS.
-- =============================================================================

create extension if not exists unaccent with schema extensions;

create type public.ranking_gender as enum ('M', 'F');
create type public.asps_category as enum ('P50', 'P100', 'P250', 'P500');
create type public.ranking_source as enum ('import', 'computed');
create type public.ranking_tournament_status as enum ('draft', 'submitted', 'validated');
create type public.claim_status as enum ('pending', 'approved', 'rejected');
create type public.club_role as enum ('manager', 'staff');

-- ---------- Rôles ------------------------------------------------------------

create table public.asps_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.asps_admins enable row level security;
create policy "Un admin se voit" on public.asps_admins for select to authenticated
  using (user_id = (select auth.uid()));

create function public.is_asps_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.asps_admins where user_id = auth.uid());
$$;

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  city text not null default 'Dakar' check (char_length(btrim(city)) between 2 and 80),
  created_at timestamptz not null default now()
);
alter table public.clubs enable row level security;
create policy "Clubs publics" on public.clubs for select using (true);
create policy "Clubs gérés par l'ASPS" on public.clubs for all to authenticated
  using (public.is_asps_admin()) with check (public.is_asps_admin());

create table public.club_members (
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.club_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create index club_members_user_idx on public.club_members (user_id);
alter table public.club_members enable row level security;

create function public.is_club_member(p_club uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.club_members where club_id = p_club and user_id = auth.uid());
$$;

create policy "Membres visibles par le club et l'ASPS" on public.club_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_club_member(club_id) or public.is_asps_admin());
create policy "Membres gérés par l'ASPS" on public.club_members for all to authenticated
  using (public.is_asps_admin()) with check (public.is_asps_admin());

-- Un tournoi peut être organisé au nom d'un club.
alter table public.tournaments add column club_id uuid references public.clubs (id) on delete set null;
create index tournaments_club_idx on public.tournaments (club_id);

-- ---------- Joueurs classés -------------------------------------------------

-- Clé de rapprochement des noms : sans accents, minuscules, ponctuation → espace, espaces simples.
-- Doit rester identique à normalizePlayerName (packages/core/src/asps/names.ts).
create function public.player_name_key(p_name text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_name, ''))), '[-''’.]', ' ', 'g'),
    '\s+', ' ', 'g'));
$$;

create table public.ranked_players (
  id uuid primary key default gen_random_uuid(),
  -- Sexe du joueur. Une joueuse peut aussi figurer au classement Messieurs (tournois masculins, guide § I.2) :
  -- une seule fiche par personne, présente dans un ou deux classements.
  sex public.ranking_gender not null,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
  name_key text generated always as (public.player_name_key(full_name)) stored,
  -- Compte relié (un compte = une fiche au plus).
  profile_id uuid unique references public.profiles (id) on delete set null,
  linked_at timestamptz,
  club text check (club is null or char_length(club) <= 80),
  -- Licence ASPS de l'année en cours (guide § I.1) ; sans licence, le joueur reste listé à 0 point.
  license_season integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ranked_players_name_key_idx on public.ranked_players (name_key);
create index ranked_players_sex_idx on public.ranked_players (sex);
create trigger ranked_players_set_updated_at before update on public.ranked_players
  for each row execute function public.set_updated_at();

alter table public.ranked_players enable row level security;
create policy "Joueurs classés publics" on public.ranked_players for select using (true);
create policy "Joueurs gérés par l'ASPS" on public.ranked_players for all to authenticated
  using (public.is_asps_admin()) with check (public.is_asps_admin());

-- ---------- Classements publiés ---------------------------------------------

create table public.ranking_editions (
  id uuid primary key default gen_random_uuid(),
  gender public.ranking_gender not null,
  -- Date d'arrêté : la fenêtre de 12 mois se termine ce jour-là (inclus).
  as_of date not null,
  label text not null check (char_length(btrim(label)) between 2 and 120),
  source public.ranking_source not null,
  notes text check (notes is null or char_length(notes) <= 2000),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null
);
create index ranking_editions_gender_idx on public.ranking_editions (gender, published_at desc);
alter table public.ranking_editions enable row level security;
create policy "Classements publiés publics" on public.ranking_editions for select using (true);

create table public.ranking_entries (
  edition_id uuid not null references public.ranking_editions (id) on delete cascade,
  player_id uuid not null references public.ranked_players (id) on delete cascade,
  rank integer not null check (rank >= 1),
  points integer not null check (points >= 0),
  tournaments_played integer not null default 0 check (tournaments_played >= 0),
  primary key (edition_id, player_id)
);
create index ranking_entries_player_idx on public.ranking_entries (player_id);
alter table public.ranking_entries enable row level security;
create policy "Lignes de classement publiques" on public.ranking_entries for select using (true);

-- ---------- Tournois homologués et résultats --------------------------------

create table public.ranking_tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  category public.asps_category not null,
  gender public.ranking_gender not null,
  starts_on date not null,
  ends_on date not null,
  -- Nombre de paires classées : choisit la colonne du barème.
  pairs_count integer not null check (pairs_count between 4 and 128),
  club_id uuid references public.clubs (id) on delete set null,
  -- Tableau de l'app d'où viennent les résultats (null : tournoi saisi ou importé à la main).
  draw_id uuid unique references public.draws (id) on delete set null,
  status public.ranking_tournament_status not null default 'draft',
  submitted_at timestamptz,
  validated_at timestamptz,
  validated_by uuid references auth.users (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint ranking_tournaments_dates_check check (ends_on >= starts_on),
  -- Le P500 se joue à partir de 9 paires (pas de colonne 4-8 dans le barème) et n'existe pas chez les dames.
  constraint ranking_tournaments_p500_check check (category <> 'P500' or (pairs_count >= 9 and gender = 'M'))
);
create index ranking_tournaments_ends_idx on public.ranking_tournaments (gender, ends_on);
alter table public.ranking_tournaments enable row level security;
create policy "Tournois validés publics, le reste au club et à l'ASPS" on public.ranking_tournaments for select
  using (status = 'validated' or public.is_asps_admin() or (club_id is not null and public.is_club_member(club_id)));
create policy "Tournois gérés par l'ASPS" on public.ranking_tournaments for all to authenticated
  using (public.is_asps_admin()) with check (public.is_asps_admin());
create policy "Un club prépare ses tournois" on public.ranking_tournaments for insert to authenticated
  with check (club_id is not null and public.is_club_member(club_id) and status = 'draft');
create policy "Un club modifie ses brouillons" on public.ranking_tournaments for update to authenticated
  using (club_id is not null and public.is_club_member(club_id) and status = 'draft')
  with check (club_id is not null and public.is_club_member(club_id) and status in ('draft', 'submitted'));

create table public.ranking_results (
  tournament_id uuid not null references public.ranking_tournaments (id) on delete cascade,
  player_id uuid not null references public.ranked_players (id) on delete cascade,
  -- Place finale partagée (ex. 5 à 8 pour les perdants de quarts) ; une place unique : from = to.
  rank_from integer not null check (rank_from >= 1),
  rank_to integer not null,
  points integer not null check (points >= 0),
  primary key (tournament_id, player_id),
  constraint ranking_results_rank_check check (rank_to >= rank_from)
);
create index ranking_results_player_idx on public.ranking_results (player_id);
alter table public.ranking_results enable row level security;
create policy "Résultats suivent la visibilité du tournoi" on public.ranking_results for select
  using (exists (select 1 from public.ranking_tournaments t where t.id = tournament_id));
create policy "Résultats gérés par l'ASPS" on public.ranking_results for all to authenticated
  using (public.is_asps_admin()) with check (public.is_asps_admin());
create policy "Un club saisit les résultats de ses brouillons" on public.ranking_results for all to authenticated
  using (exists (select 1 from public.ranking_tournaments t
                 where t.id = tournament_id and t.status = 'draft' and t.club_id is not null and public.is_club_member(t.club_id)))
  with check (exists (select 1 from public.ranking_tournaments t
                 where t.id = tournament_id and t.status = 'draft' and t.club_id is not null and public.is_club_member(t.club_id)));

-- ---------- Barème officiel 2026 --------------------------------------------
-- Même données que packages/core/src/asps/bareme-2026.ts (vérifié par le test supabase/tests/classement_asps.sql).

create table public.asps_points_scale (
  category public.asps_category not null,
  band integer not null check (band between 0 and 6),   -- 0 : 4-8 paires … 6 : 29 paires et plus
  rank integer not null check (rank >= 1),              -- dernière ligne de la colonne 6 : rang 32 et au-delà
  points integer not null check (points >= 0),
  primary key (category, band, rank)
);
alter table public.asps_points_scale enable row level security;
create policy "Barème public" on public.asps_points_scale for select using (true);

create function public.asps_pair_band(p_pairs integer) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_pairs < 4 then null
    when p_pairs <= 8 then 0 when p_pairs <= 12 then 1 when p_pairs <= 16 then 2
    when p_pairs <= 20 then 3 when p_pairs <= 24 then 4 when p_pairs <= 28 then 5
    else 6 end;
$$;

-- Points d'une place (ex æquo : on passe la place la plus basse du groupe, guide § I.3).
create function public.asps_points(p_category public.asps_category, p_pairs integer, p_rank integer) returns integer
language sql stable set search_path = '' as $$
  select s.points from public.asps_points_scale s
  where s.category = p_category and s.band = public.asps_pair_band(p_pairs)
    and p_rank between 1 and p_pairs
    and s.rank = least(p_rank, (select max(rank) from public.asps_points_scale m
                                where m.category = p_category and m.band = s.band));
$$;

-- Les points d'un résultat sont toujours recalculés depuis le barème (jamais saisis à la main).
create function public.ranking_results_set_points() returns trigger
language plpgsql set search_path = '' as $$
declare
  t public.ranking_tournaments;
begin
  select * into t from public.ranking_tournaments where id = new.tournament_id;
  if new.rank_to > t.pairs_count then
    raise exception 'Place % hors du tournoi (% paires).', new.rank_to, t.pairs_count;
  end if;
  if t.gender = 'F' and (select sex from public.ranked_players where id = new.player_id) <> 'F' then
    raise exception 'Un tournoi dames ne compte que des joueuses.';
  end if;
  new.points := coalesce(public.asps_points(t.category, t.pairs_count, new.rank_to), 0);
  return new;
end;
$$;
create trigger ranking_results_points before insert or update on public.ranking_results
  for each row execute function public.ranking_results_set_points();

-- ---------- Calcul du classement --------------------------------------------

-- Classement calculé à une date d'arrêté : 7 meilleurs résultats des tournois validés terminés
-- dans les 12 mois (fin de tournoi ≥ arrêté − 12 mois, ≤ arrêté). Y figurent : tous les joueurs du sexe du
-- classement, plus les joueuses déjà classées chez les messieurs ou ayant un résultat dans un tournoi messieurs.
create function public.compute_ranking(p_gender public.ranking_gender, p_as_of date)
returns table (player_id uuid, rank integer, points integer, tournaments_played integer)
language sql stable security definer set search_path = '' as $$
  with window_results as (
    select r.player_id, r.points, t.ends_on,
           row_number() over (partition by r.player_id order by r.points desc, t.ends_on desc) as n
    from public.ranking_results r
    join public.ranking_tournaments t on t.id = r.tournament_id
    where t.status = 'validated' and t.gender = p_gender
      and t.ends_on > (p_as_of - interval '12 months')::date - 1
      and t.ends_on <= p_as_of
  ),
  totals as (
    select p.id as player_id,
           coalesce(sum(w.points) filter (where w.n <= 7), 0)::integer as points,
           count(w.player_id)::integer as tournaments_played
    from public.ranked_players p
    left join window_results w on w.player_id = p.id
    where p.sex = p_gender
       or exists (select 1 from public.ranking_results r2 join public.ranking_tournaments t2 on t2.id = r2.tournament_id
                  where r2.player_id = p.id and t2.gender = p_gender and t2.status = 'validated')
       or exists (select 1 from public.ranking_entries e2 join public.ranking_editions ed on ed.id = e2.edition_id
                  where e2.player_id = p.id and ed.gender = p_gender)
    group by p.id
  )
  select player_id, (rank() over (order by points desc))::integer, points, tournaments_played
  from totals;
$$;

-- Publie un classement calculé (admin ASPS, ou automatiquement à la validation d'un tournoi).
create function public.publish_computed_ranking(p_gender public.ranking_gender, p_as_of date, p_label text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_edition uuid;
begin
  if not public.is_asps_admin() then
    raise exception 'Réservé à l''ASPS.';
  end if;
  insert into public.ranking_editions (gender, as_of, label, source, published_by)
  values (p_gender, p_as_of, p_label, 'computed', auth.uid())
  returning id into v_edition;
  insert into public.ranking_entries (edition_id, player_id, rank, points, tournaments_played)
  select v_edition, c.player_id, c.rank, c.points, c.tournaments_played
  from public.compute_ranking(p_gender, p_as_of) c;
  return v_edition;
end;
$$;

-- Le club envoie ses résultats à l'ASPS.
create function public.submit_ranking_tournament(p_tournament uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.ranking_tournaments set status = 'submitted', submitted_at = now()
  where id = p_tournament and status = 'draft'
    and (public.is_asps_admin() or (club_id is not null and public.is_club_member(club_id)));
  if not found then
    raise exception 'Tournoi introuvable ou déjà envoyé.';
  end if;
end;
$$;

-- L'ASPS valide les résultats : le classement de ce genre est recalculé et publié aussitôt.
create function public.validate_ranking_tournament(p_tournament uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.ranking_tournaments;
  v_as_of date := (now() at time zone 'Africa/Dakar')::date;
begin
  if not public.is_asps_admin() then
    raise exception 'Réservé à l''ASPS.';
  end if;
  update public.ranking_tournaments
  set status = 'validated', validated_at = now(), validated_by = auth.uid()
  where id = p_tournament and status <> 'validated'
  returning * into t;
  if t.id is null then
    raise exception 'Tournoi introuvable ou déjà validé.';
  end if;
  return public.publish_computed_ranking(
    t.gender, greatest(v_as_of, t.ends_on),
    format('Après %s · arrêté au %s', t.name, to_char(greatest(v_as_of, t.ends_on), 'DD/MM/YYYY')));
end;
$$;

-- Dernier classement publié de chaque genre, avec l'évolution depuis le précédent (page publique).
create view public.current_ranking with (security_invoker = true) as
with latest as (
  select distinct on (gender) id, gender, as_of, label, published_at
  from public.ranking_editions order by gender, published_at desc
),
previous as (
  select distinct on (e.gender) e.id, e.gender
  from public.ranking_editions e join latest l on l.gender = e.gender and e.published_at < l.published_at
  order by e.gender, e.published_at desc
)
select l.gender, l.id as edition_id, l.as_of, l.label, e.player_id, p.full_name, p.sex, p.club,
       (p.profile_id is not null) as has_account,
       e.rank, e.points, e.tournaments_played,
       pe.rank as previous_rank, pe.points as previous_points
from latest l
join public.ranking_entries e on e.edition_id = l.id
join public.ranked_players p on p.id = e.player_id
left join previous pr on pr.gender = l.gender
left join public.ranking_entries pe on pe.edition_id = pr.id and pe.player_id = e.player_id;

grant select on public.current_ranking to anon, authenticated;

-- ---------- Rattachement compte ↔ fiche -------------------------------------

create table public.player_claims (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  player_id uuid not null references public.ranked_players (id) on delete cascade,
  status public.claim_status not null default 'pending',
  message text check (message is null or char_length(message) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);
create unique index player_claims_pending_unique on public.player_claims (profile_id) where status = 'pending';
alter table public.player_claims enable row level security;
create policy "Ses demandes, ou toutes pour l'ASPS" on public.player_claims for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_asps_admin());

-- Rattache automatiquement un compte à sa fiche si son nom correspond à une seule fiche libre.
-- Retourne : linked | already_linked (compte déjà relié) | taken (fiche reliée à un autre compte)
--            | ambiguous (homonymes) | not_found.
create function public.link_player_by_name(p_profile uuid, p_full_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := public.player_name_key(p_full_name);
  v_count integer;
  v_player public.ranked_players;
begin
  if exists (select 1 from public.ranked_players where profile_id = p_profile) then
    return 'already_linked';
  end if;
  select count(*) into v_count from public.ranked_players where name_key = v_key;
  if v_count = 0 then return 'not_found'; end if;
  if v_count > 1 then return 'ambiguous'; end if;
  select * into v_player from public.ranked_players where name_key = v_key;
  if v_player.profile_id is not null then return 'taken'; end if;
  update public.ranked_players set profile_id = p_profile, linked_at = now() where id = v_player.id;
  return 'linked';
end;
$$;
revoke execute on function public.link_player_by_name(uuid, text) from public, anon, authenticated;

-- Appelé par l'app (après inscription ou changement de nom) pour le compte connecté.
create function public.link_my_player(p_full_name text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.'; end if;
  return public.link_player_by_name(
    v_uid, coalesce(p_full_name, (select display_name from public.profiles where id = v_uid)));
end;
$$;

-- À l'inscription : tentative automatique avec le nom saisi.
create function public.profiles_auto_link_player() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.link_player_by_name(new.id, new.display_name);
  return new;
end;
$$;
create trigger profiles_auto_link_player after insert on public.profiles
  for each row execute function public.profiles_auto_link_player();

-- Demande manuelle (homonymes, nom saisi autrement) : validée par l'ASPS.
create function public.claim_player(p_player uuid, p_message text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.'; end if;
  if exists (select 1 from public.ranked_players where profile_id = v_uid) then
    raise exception 'Votre compte est déjà relié à une fiche du classement.';
  end if;
  if exists (select 1 from public.ranked_players where id = p_player and profile_id is not null) then
    raise exception 'Cette fiche est déjà reliée à un compte.';
  end if;
  insert into public.player_claims (profile_id, player_id, message)
  values (v_uid, p_player, nullif(btrim(p_message), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.resolve_player_claim(p_claim uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.player_claims;
begin
  if not public.is_asps_admin() then raise exception 'Réservé à l''ASPS.'; end if;
  update public.player_claims
  set status = case when p_approve then 'approved'::public.claim_status else 'rejected'::public.claim_status end,
      resolved_at = now(), resolved_by = auth.uid()
  where id = p_claim and status = 'pending'
  returning * into c;
  if c.id is null then raise exception 'Demande introuvable ou déjà traitée.'; end if;
  if p_approve then
    update public.ranked_players set profile_id = c.profile_id, linked_at = now()
    where id = c.player_id and profile_id is null;
    if not found then raise exception 'Cette fiche est déjà reliée à un compte.'; end if;
  end if;
end;
$$;

-- Fonctions réservées aux comptes connectés (le calcul reste public).
revoke execute on function public.publish_computed_ranking(public.ranking_gender, date, text) from public, anon;
revoke execute on function public.submit_ranking_tournament(uuid) from public, anon;
revoke execute on function public.validate_ranking_tournament(uuid) from public, anon;
revoke execute on function public.link_my_player(text) from public, anon;
revoke execute on function public.claim_player(uuid, text) from public, anon;
revoke execute on function public.resolve_player_claim(uuid, boolean) from public, anon;
revoke execute on function public.profiles_auto_link_player() from public, anon, authenticated;
