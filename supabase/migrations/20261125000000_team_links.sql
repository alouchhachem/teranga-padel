-- =============================================================================
-- Lot 8 : équipe d'organisation par lien (sans compte).
--
--   tournament_links      : deux liens par tournoi (arbitre, co-organisateur), actifs ou coupés, régénérables,
--                           code à 4 chiffres en option pour le lien co-organisateur. Aucun accès direct.
--   team_link_attempts    : essais de code manqués (limite contre les essais répétés). Aucun accès direct.
--   tournament_members    : + display_name (prénom donné à l'arrivée), joined_via_link, joined_at, link_id, device.
--   match_authors         : qui a saisi le score / le dernier point LIVE (prénom), lu par l'équipe d'organisation.
--   private.link_secret   : clé secrète des liens (schéma non exposé aux API).
--
-- Choix de sécurité :
--   * Arrivée sans compte : l'appareil ouvre une session ANONYME Supabase (signInAnonymously), puis appelle
--     `join_tournament_by_link(code, prénom, code à 4 chiffres, appareil)` (security definer) qui vérifie le lien
--     (actif, tournoi pas fini depuis plus d'un jour, bon code) et ajoute le membre avec le rôle du lien.
--   * Jetons jamais stockés en clair : la base garde l'empreinte SHA-256 du lien (recherche) et un « nonce ».
--     Le lien et le code affichés à l'organisateur sont RECALCULÉS (SHA-256 de la clé secrète + lien + nonce) :
--     une copie de la table des liens ne donne ni les liens ni les codes. Régénérer = nouveau nonce.
--   * Accès des personnes entrées par lien coupé le lendemain de la fin du tournoi (heure de Paris), dans
--     `is_tournament_member` (toutes les règles RLS et fonctions en dépendent). Retirer = supprimer la ligne
--     membre : toutes ses sessions perdent l'accès à la requête suivante.
--   * Code à 4 chiffres : 5 essais manqués par lien et par appareil (compte anonyme) ou par adresse IP en
--     15 minutes, et 20 par lien au total, puis blocage jusqu'à ce que les essais sortent de la fenêtre.
--   * Un compte anonyme n'a AUCUN autre droit : création de tournoi, suivi, pronostics, inscriptions,
--     propositions de score et suggestions sont refusés en base (déclencheurs et règle restrictive).
-- =============================================================================

-- ---------- Membres entrés par lien ----------------------------------------------------------------------

alter table public.tournament_members
  add column display_name text check (display_name is null or char_length(btrim(display_name)) between 1 and 40),
  add column joined_via_link boolean not null default false,
  add column joined_at timestamptz,
  add column link_id uuid,
  add column device text check (device is null or device in ('phone', 'computer'));

comment on column public.tournament_members.display_name is 'Prénom donné à l''arrivée par lien (historique des scores).';
comment on column public.tournament_members.joined_via_link is 'Entré par un lien d''équipe : accès coupé le lendemain de la fin du tournoi.';

-- Compte anonyme (session ouverte sans compte par un lien d'équipe) : claim `is_anonymous` du jeton.
create function public.is_anonymous_user() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
$$;
grant execute on function public.is_anonymous_user() to anon, authenticated;

-- Un lien d'équipe (et l'accès qu'il a donné) vaut jusqu'au lendemain de la fin du tournoi, heure de Paris.
create function public.link_access_open(p_ends_on date) returns boolean
language sql stable set search_path = '' as $$
  select (now() at time zone 'Africa/Dakar')::date <= p_ends_on + 1;
$$;
grant execute on function public.link_access_open(date) to anon, authenticated;

-- Membre du tournoi : comme avant, sauf qu'une personne entrée par lien perd l'accès après la fin du tournoi.
create or replace function public.is_tournament_member(p_tournament_id uuid, p_roles public.member_role[] default null)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournament_members m
    where m.tournament_id = p_tournament_id
      and m.user_id = (select auth.uid())
      and (p_roles is null or m.role = any (p_roles))
      and (
        not m.joined_via_link
        or exists (select 1 from public.tournaments t where t.id = m.tournament_id and public.link_access_open(t.ends_on))
      )
  );
$$;

-- Sa propre ligne n'est plus lisible une fois l'accès par lien expiré (le rôle n'apparaît plus dans l'app).
drop policy "Membres visibles par les membres" on public.tournament_members;
create policy "Membres visibles par les membres"
  on public.tournament_members for select to authenticated
  using ((user_id = (select auth.uid()) and not joined_via_link) or public.is_tournament_member(tournament_id));

-- ---------- Liens ------------------------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

-- Clé secrète des liens (une ligne), lue seulement par les fonctions security definer.
create table private.link_secret (
  id integer primary key default 1 check (id = 1),
  secret bytea not null
);
insert into private.link_secret (secret)
values (decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'));
revoke all on private.link_secret from public, anon, authenticated;

create table public.tournament_links (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  role public.member_role not null check (role in ('co_organizer', 'referee')),
  enabled boolean not null default true,
  -- Empreinte SHA-256 du code du lien (recherche à l'arrivée) ; le code lui-même n'est jamais stocké.
  token_hash text not null unique,
  token_nonce uuid not null default gen_random_uuid(),
  -- Code à 4 chiffres (co-organisateur seulement), recalculé à partir de pin_nonce.
  pin_required boolean not null default false,
  pin_nonce uuid not null default gen_random_uuid(),
  regenerated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tournament_links_role_unique unique (tournament_id, role),
  constraint tournament_links_pin_check check (not pin_required or role = 'co_organizer')
);
create trigger tournament_links_set_updated_at before update on public.tournament_links
  for each row execute function public.set_updated_at();
comment on table public.tournament_links is
  'Liens d''équipe (arbitre, co-organisateur) : empreinte du code, nonces ; lus et écrits par des fonctions seulement.';

alter table public.tournament_members
  add constraint tournament_members_link_fkey foreign key (link_id) references public.tournament_links (id) on delete set null;

alter table public.tournament_links enable row level security;
revoke all on public.tournament_links from anon, authenticated;

create table public.team_link_attempts (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.tournament_links (id) on delete cascade,
  actor text not null,
  created_at timestamptz not null default now()
);
create index team_link_attempts_idx on public.team_link_attempts (link_id, created_at);
comment on table public.team_link_attempts is 'Codes à 4 chiffres manqués (limite des essais), sans accès direct.';
alter table public.team_link_attempts enable row level security;
revoke all on public.team_link_attempts from anon, authenticated;

-- Alphabet des codes de lien : sans 0/O ni 1/I (32 caractères, lecture et dictée faciles).
create function public.link_code(p_link_id uuid, p_nonce uuid) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(h, i) % 32) + 1, 1), '' order by i)
  from (
    select sha256(s.secret || convert_to(p_link_id::text || ':' || p_nonce::text || ':link', 'UTF8')) as h
    from private.link_secret s
  ) x, generate_series(0, 7) i;
$$;

create function public.link_pin(p_link_id uuid, p_nonce uuid) returns text
language sql stable security definer set search_path = '' as $$
  select lpad((((get_byte(h, 0)::bigint << 24) + (get_byte(h, 1) << 16) + (get_byte(h, 2) << 8) + get_byte(h, 3)) % 10000)::text, 4, '0')
  from (
    select sha256(s.secret || convert_to(p_link_id::text || ':' || p_nonce::text || ':pin', 'UTF8')) as h
    from private.link_secret s
  ) x;
$$;

-- Empreinte d'un code saisi (majuscules, sans tiret ni espace).
create function public.link_code_hash(p_code text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to('tournaone-link:' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
$$;

revoke execute on function public.link_code(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.link_pin(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.link_code_hash(text) from public, anon, authenticated;

-- Nouveau code pour un lien (création ou régénération) : nouveau nonce, empreinte unique.
create function public.renew_link_token(p_link_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_nonce uuid;
begin
  loop
    v_nonce := gen_random_uuid();
    begin
      update public.tournament_links
      set token_nonce = v_nonce, token_hash = public.link_code_hash(public.link_code(p_link_id, v_nonce))
      where id = p_link_id;
      return;
    exception when unique_violation then
      -- Collision (improbable) avec un autre lien : nouveau nonce.
    end;
  end loop;
end;
$$;
revoke execute on function public.renew_link_token(uuid) from public, anon, authenticated;

-- Les deux liens du tournoi existent (créés à la première ouverture de « Équipe d'organisation »).
create function public.ensure_team_links(p_tournament_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.member_role;
  v_id uuid;
begin
  foreach v_role in array array['referee', 'co_organizer']::public.member_role[] loop
    if not exists (select 1 from public.tournament_links l where l.tournament_id = p_tournament_id and l.role = v_role) then
      v_id := gen_random_uuid();
      insert into public.tournament_links (id, tournament_id, role, pin_required, token_hash)
      values (v_id, p_tournament_id, v_role, v_role = 'co_organizer', 'pending:' || v_id::text)
      on conflict (tournament_id, role) do nothing;
      if found then
        perform public.renew_link_token(v_id);
      end if;
    end if;
  end loop;
end;
$$;
revoke execute on function public.ensure_team_links(uuid) from public, anon, authenticated;

-- Réglages « Équipe d'organisation » (organisateur seulement) : les deux liens (code recalculé, code à
-- 4 chiffres, validité) et les personnes entrées par lien.
create function public.get_team_links(p_tournament_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ends date;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer']::public.member_role[]) or public.is_anonymous_user() then
    raise exception 'Seul l''organisateur gère l''équipe d''organisation.' using errcode = '42501';
  end if;
  perform public.ensure_team_links(p_tournament_id);
  select ends_on into v_ends from public.tournaments where id = p_tournament_id;
  return jsonb_build_object(
    'valid_until', v_ends + 1,
    'open', public.link_access_open(v_ends),
    'links', (
      select jsonb_agg(jsonb_build_object(
        'role', l.role,
        'enabled', l.enabled,
        'code', public.link_code(l.id, l.token_nonce),
        'pin_required', l.pin_required,
        'pin', case when l.role = 'co_organizer' then public.link_pin(l.id, l.pin_nonce) end,
        'regenerated_at', l.regenerated_at
      ) order by l.role desc)
      from public.tournament_links l where l.tournament_id = p_tournament_id
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', coalesce(m.display_name, p.display_name),
        'role', m.role,
        'joined_at', coalesce(m.joined_at, m.created_at),
        'device', m.device,
        'anonymous', coalesce(u.is_anonymous, false)
      ) order by coalesce(m.joined_at, m.created_at))
      from public.tournament_members m
      left join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where m.tournament_id = p_tournament_id and m.joined_via_link
    ), '[]'::jsonb)
  );
end;
$$;

-- Active / coupe un lien, ou demande / retire le code à 4 chiffres (co-organisateur).
create function public.set_team_link(p_tournament_id uuid, p_role public.member_role, p_enabled boolean, p_pin_required boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer']::public.member_role[]) or public.is_anonymous_user() then
    raise exception 'Seul l''organisateur gère l''équipe d''organisation.' using errcode = '42501';
  end if;
  if p_pin_required and p_role <> 'co_organizer' then
    raise exception 'Le code à 4 chiffres est réservé au lien co-organisateur.' using errcode = '23514';
  end if;
  perform public.ensure_team_links(p_tournament_id);
  update public.tournament_links set
    enabled = coalesce(p_enabled, enabled),
    pin_required = coalesce(p_pin_required, pin_required)
  where tournament_id = p_tournament_id and role = p_role;
end;
$$;

-- Régénère le lien (p_what = 'link') ou le code à 4 chiffres ('pin') : l'ancien ne fonctionne plus.
-- Les personnes déjà entrées gardent leur accès. Les essais manqués du lien sont oubliés.
create function public.regenerate_team_link(p_tournament_id uuid, p_role public.member_role, p_what text default 'link')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer']::public.member_role[]) or public.is_anonymous_user() then
    raise exception 'Seul l''organisateur gère l''équipe d''organisation.' using errcode = '42501';
  end if;
  if p_what not in ('link', 'pin') then
    raise exception 'Valeur invalide.' using errcode = '22023';
  end if;
  perform public.ensure_team_links(p_tournament_id);
  select id into v_id from public.tournament_links where tournament_id = p_tournament_id and role = p_role for update;
  if p_what = 'link' then
    perform public.renew_link_token(v_id);
    update public.tournament_links set regenerated_at = now() where id = v_id;
  else
    update public.tournament_links set pin_nonce = gen_random_uuid() where id = v_id;
  end if;
  delete from public.team_link_attempts where link_id = v_id;
end;
$$;

-- Retire des personnes entrées par lien (organisateur) : leurs sessions perdent l'accès aussitôt.
create function public.remove_link_members(p_tournament_id uuid, p_user_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not public.is_tournament_member(p_tournament_id, array['organizer']::public.member_role[]) or public.is_anonymous_user() then
    raise exception 'Seul l''organisateur gère l''équipe d''organisation.' using errcode = '42501';
  end if;
  delete from public.tournament_members
  where tournament_id = p_tournament_id and user_id = any (coalesce(p_user_ids, '{}')) and joined_via_link and role <> 'organizer';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Adresse IP du client (en-tête transmis par l'API), si elle est connue.
create function public.request_ip() returns text
language sql stable set search_path = '' as $$
  select nullif(btrim(split_part(coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');
$$;
revoke execute on function public.request_ip() from public, anon, authenticated;

-- Lien trouvé par son code (ou rien).
create function public.find_team_link(p_code text) returns public.tournament_links
language sql stable security definer set search_path = '' as $$
  select * from public.tournament_links where token_hash = public.link_code_hash(p_code)
    and char_length(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) = 8;
$$;
revoke execute on function public.find_team_link(text) from public, anon, authenticated;

-- Page d'arrivée : ce que le lien donne (sans rien écrire). status : ok | disabled | expired | unknown.
create function public.get_team_link_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  l public.tournament_links;
  t public.tournaments%rowtype;
  v_role public.member_role;
begin
  l := public.find_team_link(p_code);
  if l.id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into t from public.tournaments where id = l.tournament_id;
  select m.role into v_role from public.tournament_members m
  where m.tournament_id = t.id and m.user_id = (select auth.uid()) and public.is_tournament_member(t.id);
  return jsonb_build_object(
    'status', case when not l.enabled then 'disabled' when not public.link_access_open(t.ends_on) then 'expired' else 'ok' end,
    'role', l.role,
    'pin_required', l.pin_required,
    'tournament_id', t.id,
    'tournament_name', t.name,
    'sport', t.sport,
    'starts_on', t.starts_on,
    'ends_on', t.ends_on,
    'valid_until', t.ends_on + 1,
    'my_role', v_role
  );
end;
$$;

-- Arrivée par le lien : la session courante (compte anonyme ou vrai compte) devient membre avec le rôle du lien.
-- Ne lève pas d'erreur pour un code faux (l'essai manqué doit rester enregistré) : renvoie un statut.
--   ok (tournament_id, role) | unknown | disabled | expired | name | pin (remaining) | locked (retry_at)
create function public.join_tournament_by_link(p_code text, p_first_name text, p_pin text default null, p_device text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_anon boolean := public.is_anonymous_user();
  l public.tournament_links;
  t public.tournaments%rowtype;
  v_name text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_ip text := public.request_ip();
  v_actor text;
  v_window timestamptz := now() - interval '15 minutes';
  v_fails integer;
  v_fails_ip integer := 0;
  v_fails_link integer;
  v_retry timestamptz;
  v_existing public.tournament_members%rowtype;
  v_role public.member_role;
begin
  if v_uid is null then
    raise exception 'Ouvrez une session pour rejoindre l''équipe.' using errcode = '42501';
  end if;
  l := public.find_team_link(p_code);
  if l.id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into t from public.tournaments where id = l.tournament_id;
  if not l.enabled then
    return jsonb_build_object('status', 'disabled');
  end if;
  if not public.link_access_open(t.ends_on) then
    return jsonb_build_object('status', 'expired');
  end if;
  if char_length(v_name) not between 1 and 40 then
    return jsonb_build_object('status', 'name');
  end if;

  if l.pin_required then
    perform 1 from public.tournament_links where id = l.id for update;
    v_actor := 'u:' || v_uid::text;
    select count(*) into v_fails from public.team_link_attempts
      where link_id = l.id and actor = v_actor and created_at > v_window;
    if v_ip is not null then
      select count(*) into v_fails_ip from public.team_link_attempts
        where link_id = l.id and actor = 'ip:' || v_ip and created_at > v_window;
    end if;
    select count(*) into v_fails_link from public.team_link_attempts
      where link_id = l.id and actor like 'u:%' and created_at > v_window;
    if v_fails >= 5 or v_fails_ip >= 5 or v_fails_link >= 20 then
      -- Débloqué quand le plus ancien essai manqué en cause sort de la fenêtre de 15 minutes.
      select min(created_at) + interval '15 minutes' into v_retry from public.team_link_attempts
      where link_id = l.id and created_at > v_window and (
        (v_fails >= 5 and actor = v_actor) or (v_fails_ip >= 5 and actor = 'ip:' || v_ip)
        or (v_fails_link >= 20 and actor like 'u:%'));
      return jsonb_build_object('status', 'locked', 'retry_at', v_retry);
    end if;
    if coalesce(p_pin, '') !~ '^[0-9]{4}$' or p_pin <> public.link_pin(l.id, l.pin_nonce) then
      insert into public.team_link_attempts (link_id, actor) values (l.id, v_actor);
      if v_ip is not null then
        insert into public.team_link_attempts (link_id, actor) values (l.id, 'ip:' || v_ip);
      end if;
      return jsonb_build_object('status', 'pin', 'remaining', greatest(0, 4 - greatest(v_fails, v_fails_ip)));
    end if;
  end if;

  select * into v_existing from public.tournament_members where tournament_id = t.id and user_id = v_uid for update;
  if v_existing.user_id is not null and not v_existing.joined_via_link then
    -- Déjà dans l'équipe (organisateur…) : rien ne change, sauf un arbitre qui devient co-organisateur.
    if v_existing.role = 'referee' and l.role = 'co_organizer' then
      update public.tournament_members set role = 'co_organizer' where tournament_id = t.id and user_id = v_uid;
    end if;
    return jsonb_build_object('status', 'ok', 'tournament_id', t.id,
      'role', case when v_existing.role = 'referee' then l.role else v_existing.role end);
  end if;
  -- Un co-organisateur qui rouvre le lien arbitre garde son rôle.
  v_role := case when v_existing.role = 'co_organizer' and public.is_tournament_member(t.id) then 'co_organizer' else l.role end;
  insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at, link_id, device)
  values (t.id, v_uid, v_role, v_name, true, now(), l.id, case when p_device in ('phone', 'computer') then p_device end)
  on conflict (tournament_id, user_id) do update set
    role = excluded.role, display_name = excluded.display_name, joined_at = excluded.joined_at,
    link_id = excluded.link_id, device = coalesce(excluded.device, public.tournament_members.device);
  delete from public.team_link_attempts where link_id = l.id and actor = 'u:' || v_uid::text;
  return jsonb_build_object('status', 'ok', 'tournament_id', t.id, 'role', v_role, 'anonymous', v_anon);
end;
$$;

-- Accès par lien de la session courante (bannière « Accès arbitre par lien », accueil sans compte).
create function public.my_link_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'tournament_id', t.id, 'tournament_name', t.name, 'role', m.role, 'display_name', m.display_name,
    'ends_on', t.ends_on, 'valid_until', t.ends_on + 1, 'open', public.link_access_open(t.ends_on)
  ) order by t.starts_on desc), '[]'::jsonb)
  from public.tournament_members m join public.tournaments t on t.id = m.tournament_id
  where m.user_id = (select auth.uid()) and m.joined_via_link;
$$;

-- « Quitter » : la personne entrée par lien retire elle-même son accès à ce tournoi.
create function public.leave_team_link(p_tournament_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.tournament_members
  where tournament_id = p_tournament_id and user_id = (select auth.uid()) and joined_via_link and role <> 'organizer';
$$;

revoke execute on function public.get_team_links(uuid) from public, anon;
revoke execute on function public.set_team_link(uuid, public.member_role, boolean, boolean) from public, anon;
revoke execute on function public.regenerate_team_link(uuid, public.member_role, text) from public, anon;
revoke execute on function public.remove_link_members(uuid, uuid[]) from public, anon;
revoke execute on function public.join_tournament_by_link(text, text, text, text) from public, anon;
revoke execute on function public.my_link_access() from public, anon;
revoke execute on function public.leave_team_link(uuid) from public, anon;
revoke execute on function public.get_team_link_info(text) from public;
grant execute on function public.get_team_links(uuid) to authenticated;
grant execute on function public.set_team_link(uuid, public.member_role, boolean, boolean) to authenticated;
grant execute on function public.regenerate_team_link(uuid, public.member_role, text) to authenticated;
grant execute on function public.remove_link_members(uuid, uuid[]) to authenticated;
grant execute on function public.join_tournament_by_link(text, text, text, text) to authenticated;
grant execute on function public.my_link_access() to authenticated;
grant execute on function public.leave_team_link(uuid) to authenticated;
grant execute on function public.get_team_link_info(text) to anon, authenticated;

-- ---------- Auteur des scores (« saisi par Marc ») ----------------------------------------------------------

create table public.match_authors (
  match_id uuid primary key references public.matches (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  score_by text,
  score_at timestamptz,
  live_by text,
  live_at timestamptz
);
create index match_authors_tournament_idx on public.match_authors (tournament_id);
comment on table public.match_authors is
  'Prénom (ou nom affiché) de la personne qui a saisi le score final / le dernier point LIVE ; gardé après son retrait.';
alter table public.match_authors enable row level security;
create policy "Auteurs des scores visibles par l'équipe d'organisation"
  on public.match_authors for select to authenticated using (public.is_tournament_member(tournament_id));
revoke insert, update, delete, truncate on public.match_authors from anon, authenticated;
revoke all on public.match_authors from anon;
grant select on public.match_authors to authenticated;

-- Nom à afficher d'un membre : prénom donné à l'arrivée par lien, sinon nom du profil.
create function public.staff_name(p_tournament_id uuid, p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(m.display_name), '') from public.tournament_members m where m.tournament_id = p_tournament_id and m.user_id = p_user_id),
    (select p.display_name from public.profiles p where p.id = p_user_id)
  );
$$;
revoke execute on function public.staff_name(uuid, uuid) from public, anon, authenticated;

create function public.record_score_author() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
begin
  select d.tournament_id into v_tournament from public.draws d where d.id = new.draw_id;
  if new.scored_at is null then
    update public.match_authors set score_by = null, score_at = null where match_id = new.id;
  elsif new.scored_by is not null then
    insert into public.match_authors (match_id, tournament_id, score_by, score_at)
    values (new.id, v_tournament, public.staff_name(v_tournament, new.scored_by), new.scored_at)
    on conflict (match_id) do update set score_by = excluded.score_by, score_at = excluded.score_at;
  end if;
  return null;
end;
$$;
create trigger matches_record_score_author after update of scored_at, scored_by on public.matches
  for each row when (old.scored_at is distinct from new.scored_at or old.scored_by is distinct from new.scored_by)
  execute function public.record_score_author();

create function public.record_live_author() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or new.revision = old.revision then
    return null;
  end if;
  insert into public.match_authors (match_id, tournament_id, live_by, live_at)
  values (new.match_id, new.tournament_id, public.staff_name(new.tournament_id, v_uid), now())
  on conflict (match_id) do update set live_by = excluded.live_by, live_at = excluded.live_at;
  return null;
end;
$$;
create trigger match_live_record_author after update of revision on public.match_live
  for each row execute function public.record_live_author();
revoke execute on function public.record_score_author() from public, anon, authenticated;
revoke execute on function public.record_live_author() from public, anon, authenticated;

-- ---------- Comptes anonymes : aucun autre droit ----------------------------------------------------------

create function public.block_anonymous_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_anonymous_user() then
    raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Création ou duplication de tournoi, suivi, pronostic, suggestion, proposition de score.
create trigger tournaments_block_anonymous before insert on public.tournaments
  for each row execute function public.block_anonymous_write();
create trigger tournament_follows_block_anonymous before insert on public.tournament_follows
  for each row execute function public.block_anonymous_write();
create trigger predictions_block_anonymous before insert or update on public.predictions
  for each row execute function public.block_anonymous_write();
create trigger feedback_block_anonymous before insert on public.feedback
  for each row execute function public.block_anonymous_write();
create trigger match_score_reports_block_anonymous before insert or update on public.match_score_reports
  for each row execute function public.block_anonymous_write();
-- Inscription d'une équipe par son compte (lien d'inscription, liste d'attente) ; un co-organisateur par lien
-- peut toujours ajouter une équipe à la main (registered_by vide).
create trigger teams_block_anonymous before insert or update of registered_by on public.teams
  for each row when (new.registered_by is not null)
  execute function public.block_anonymous_write();
-- Captures d'écran des suggestions.
create policy "Captures : pas de compte anonyme"
  on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'feedback-screenshots' or not public.is_anonymous_user());

-- ---------- Nettoyage des comptes anonymes ------------------------------------------------------------------

-- Supprime les comptes anonymes inutiles : sans aucun accès par lien et créés il y a plus d'un jour, ou dont
-- tous les accès ont expiré depuis plus de p_grace_days jours. Les scores gardent le prénom (match_authors).
-- À lancer à la main (SQL, rôle postgres) ou par une tâche planifiée (pg_cron) ; jamais depuis les apps.
create function public.cleanup_anonymous_users(p_grace_days integer default 7) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '1 day'
    and not exists (
      select 1 from public.tournament_members m join public.tournaments t on t.id = m.tournament_id
      where m.user_id = u.id and (now() at time zone 'Africa/Dakar')::date <= t.ends_on + 1 + greatest(coalesce(p_grace_days, 7), 0)
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.cleanup_anonymous_users(integer) from public, anon, authenticated;
