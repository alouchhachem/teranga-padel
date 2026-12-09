-- =============================================================================
-- Inscription à un tournoi sans compte.
--
--   team_contacts : contact d'une équipe inscrite par lien (e-mail de contact obligatoire sans compte,
--                   téléphone facultatif, langue de la page, acceptation des conditions, jetons). Aucun accès
--                   direct : lu par `get_team_contacts` (organisateur et co-organisateurs du tableau seulement),
--                   jamais public, jamais arbitres ni joueurs.
--   guest_registration_attempts : demandes sans compte récentes (limites par appareil, adresse IP et e-mail),
--                   identifiants hachés avec la clé secrète (`private.link_secret`) : aucune IP en clair.
--   registration_notifications : e-mails de validation / refus à envoyer (comptes et équipes sans compte),
--                   lus par `take_registration_notifications` (équipe d'organisation du tableau).
--
-- Parcours :
--   * `register_team_guest` (anon ou session) : mêmes règles que `register_team` (tournoi publié, lien ouvert,
--     liste d'attente si complet), e-mail valide, conditions acceptées, champ piège vide (sinon : réponse
--     « envoyée » sans rien créer), 3 demandes en attente au plus par e-mail et par tableau, 10 demandes par
--     heure et par appareil, 20 par heure et par adresse IP, 5 par jour et par e-mail. Renvoie un jeton
--     d'e-mail à usage unique (1 h) que le site échange contre l'adresse (`take_guest_registration_email`)
--     pour envoyer la confirmation ; le lien d'annulation est créé à ce moment (empreinte seule en base).
--   * `get_guest_registration` / `cancel_guest_registration` : page d'annulation par lien, sans compte.
--   * Rattachement : quand un compte au même e-mail VÉRIFIÉ est confirmé, change d'adresse ou se connecte
--     (déclencheur sur auth.users), ou ouvre « Mes inscriptions » (`claim_guest_registrations`), les équipes
--     sans compte de cette adresse prennent `registered_by` = ce compte. Jamais sur un e-mail non vérifié.
--   * Téléphone de contact : désormais dans team_contacts (privé). L'ancienne colonne teams.contact_phone
--     n'est plus écrite ; les valeurs déjà présentes restent lues en secours.
--   * Duplication : les contacts ne sont jamais recopiés (table à part, `duplicate_tournament` inchangée).
--     Suppression : contacts supprimés avec l'équipe, donc avec le tournoi.
-- =============================================================================

-- ---------- Adresse IP du client ------------------------------------------------------------------------

-- `cf-connecting-ip` (posé par Cloudflare devant l'API, non falsifiable par le client) en priorité ; sinon
-- le premier élément de `x-forwarded-for` (Postgres local, tests). Le premier élément de x-forwarded-for
-- peut être choisi par le client : il ne sert plus qu'en secours.
create or replace function public.request_ip() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    nullif(btrim(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), ''));
$$;
revoke execute on function public.request_ip() from public, anon, authenticated;

-- Empreinte d'un identifiant (appareil, IP, e-mail) avec la clé secrète : non réversible sans la clé.
create function public.guest_actor_hash(p_kind text, p_value text) returns text
language sql stable security definer set search_path = '' as $$
  select p_kind || ':' || encode(sha256(s.secret || convert_to('guest:' || p_kind || ':' || p_value, 'UTF8')), 'hex')
  from private.link_secret s limit 1;
$$;
revoke execute on function public.guest_actor_hash(text, text) from public, anon, authenticated;

-- ---------- Tables --------------------------------------------------------------------------------------

create table public.team_contacts (
  team_id uuid primary key references public.teams (id) on delete cascade,
  draw_id uuid not null references public.draws (id) on delete cascade,
  -- E-mail de contact d'une inscription sans compte (minuscules) ; null pour une inscription avec compte.
  email text check (email is null or (char_length(email) <= 254 and email = lower(email)
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  phone text check (phone is null or char_length(phone) between 6 and 30),
  -- Langue de la page d'inscription (e-mails de l'équipe sans compte).
  locale text not null default 'fr' check (locale in ('fr', 'en', 'es', 'de', 'pl', 'nl')),
  terms_accepted_at timestamptz,
  -- Rattachée à un compte au même e-mail vérifié.
  linked_at timestamptz,
  -- E-mail de confirmation : jeton à usage unique remis au navigateur, échangé par le site.
  mail_token uuid unique,
  mail_token_expires_at timestamptz,
  -- Lien d'annulation : empreinte SHA-256 du jeton (le jeton n'est jamais stocké).
  cancel_token_hash text unique,
  created_at timestamptz not null default now()
);
create index team_contacts_email_idx on public.team_contacts (email) where email is not null;
create index team_contacts_draw_idx on public.team_contacts (draw_id);
comment on table public.team_contacts is
  'Contact d''une équipe inscrite par lien (e-mail sans compte, téléphone). Organisation du tableau seulement, par get_team_contacts.';
alter table public.team_contacts enable row level security;
-- Aucune règle : ni lecture ni écriture directes.
revoke all on public.team_contacts from anon, authenticated;

comment on column public.teams.contact_phone is
  'Obsolète : plus écrite (téléphone dans team_contacts, privé). Anciennes valeurs lues en secours.';

create table public.guest_registration_attempts (
  id bigint generated always as identity primary key,
  actor text not null,
  created_at timestamptz not null default now()
);
create index guest_registration_attempts_actor_idx on public.guest_registration_attempts (actor, created_at);
create index guest_registration_attempts_created_idx on public.guest_registration_attempts (created_at);
comment on table public.guest_registration_attempts is
  'Demandes sans compte récentes (appareil, IP, e-mail hachés), effacées après un jour.';
alter table public.guest_registration_attempts enable row level security;
revoke all on public.guest_registration_attempts from anon, authenticated;

create table public.registration_notifications (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  draw_id uuid not null references public.draws (id) on delete cascade,
  decision public.team_status not null check (decision in ('confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index registration_notifications_draw_idx on public.registration_notifications (draw_id) where sent_at is null;
comment on table public.registration_notifications is
  'E-mails de validation / refus d''une demande d''inscription à envoyer (lus par take_registration_notifications).';
alter table public.registration_notifications enable row level security;
revoke all on public.registration_notifications from anon, authenticated;

-- Promotion depuis la liste d'attente : une équipe sans compte est prévenue à son e-mail de contact.
alter table public.waitlist_notifications alter column user_id drop not null;

-- ---------- Inscription avec compte : téléphone dans team_contacts ----------------------------------------

create or replace function public.register_team(
  p_draw_id uuid,
  p_name text,
  p_seed integer,
  p_players jsonb,
  p_contact_phone text,
  p_waitlist boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  d public.draws%rowtype;
  t public.tournaments%rowtype;
  v_players jsonb;
  v_count integer;
  v_signature text;
  v_full boolean;
  v_id uuid;
  v_phone text := nullif(btrim(coalesce(p_contact_phone, '')), '');
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour vous inscrire.' using errcode = '42501';
  end if;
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
  v_full := (select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at)) >= d.team_count;
  if v_full and not coalesce(p_waitlist, false) then
    raise exception 'Le tableau est complet : plus aucune place disponible.' using errcode = '23514';
  end if;
  if (select count(*) from public.teams where draw_id = d.id and registered_by = v_uid and status in ('pending', 'waitlisted')) >= 3 then
    raise exception 'Vous avez déjà 3 demandes en attente pour ce tableau : attendez la réponse de l''organisateur.'
      using errcode = '23514';
  end if;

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
  if v_phone is not null and v_phone !~ '^[+0-9 ().-]{6,30}$' then
    raise exception 'Numéro de téléphone invalide.' using errcode = '23514';
  end if;

  v_signature := case when d.kind = 'team' then lower(btrim(p_name))
    else (select string_agg(lower(btrim(e ->> 'full_name')), '|' order by lower(btrim(e ->> 'full_name'))) from jsonb_array_elements(v_players) e) end;
  if exists (
    select 1 from public.teams tm
    where tm.draw_id = d.id and tm.registered_by = v_uid and tm.status in ('pending', 'confirmed', 'waitlisted')
      and v_signature = case when d.kind = 'team' then lower(btrim(tm.name))
        else (select string_agg(lower(btrim(p.full_name)), '|' order by lower(btrim(p.full_name))) from public.team_players p where p.team_id = tm.id) end
  ) then
    raise exception 'Vous avez déjà inscrit cette équipe dans ce tableau.' using errcode = '23505';
  end if;

  insert into public.teams (draw_id, position, name, seed, status, registered_by, waitlist_position)
  values (
    d.id,
    coalesce((select max(position) from public.teams where draw_id = d.id), 0) + 1,
    case when d.kind = 'team' then btrim(p_name) else nullif(btrim(coalesce(p_name, '')), '') end,
    case when d.kind = 'team' then p_seed else null end,
    case when v_full then 'waitlisted'::public.team_status else 'pending'::public.team_status end,
    v_uid,
    case when v_full then coalesce((select max(waitlist_position) from public.teams where draw_id = d.id and status = 'waitlisted'), 0) + 1 end
  ) returning id into v_id;

  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), case when d.kind = 'team' then null else (e ->> 'seed')::integer end
  from jsonb_array_elements(v_players) with ordinality as x (e, ord);

  if v_phone is not null then
    insert into public.team_contacts (team_id, draw_id, phone) values (v_id, d.id, v_phone);
  end if;

  return v_id;
end;
$$;
revoke execute on function public.register_team(uuid, text, integer, jsonb, text, boolean) from public, anon;
grant execute on function public.register_team(uuid, text, integer, jsonb, text, boolean) to authenticated;

-- ---------- Inscription sans compte -----------------------------------------------------------------------

-- Demande d'inscription sans compte. Renvoie { team_id, status: pending | waitlisted, mail_token }.
-- Champ piège rempli (robot) : même réponse, sans rien créer (team_id et mail_token null).
create function public.register_team_guest(
  p_draw_id uuid,
  p_name text,
  p_seed integer,
  p_players jsonb,
  p_email text,
  p_phone text,
  p_accept_terms boolean,
  p_locale text,
  p_device text,
  p_website text default null,
  p_waitlist boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.draws%rowtype;
  t public.tournaments%rowtype;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_locale text := case when p_locale in ('fr', 'en', 'es', 'de', 'pl', 'nl') then p_locale else 'fr' end;
  v_ip text := public.request_ip();
  v_device text;
  v_ip_actor text;
  v_email_actor text;
  v_players jsonb;
  v_count integer;
  v_signature text;
  v_full boolean;
  v_id uuid;
  v_token uuid;
begin
  if p_device is null or p_device !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'Appareil invalide.' using errcode = '22023';
  end if;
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
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide.' using errcode = '23514';
  end if;
  if not coalesce(p_accept_terms, false) then
    raise exception 'Acceptez les conditions d''utilisation et la politique de confidentialité.' using errcode = '23514';
  end if;

  -- Limites (fenêtres glissantes) : appareil, adresse IP, e-mail. Les anciennes traces sont effacées.
  delete from public.guest_registration_attempts where created_at < now() - interval '1 day';
  v_device := public.guest_actor_hash('d', p_device);
  v_email_actor := public.guest_actor_hash('e', v_email);
  if v_ip is not null then
    v_ip_actor := public.guest_actor_hash('ip', v_ip);
  end if;
  if (select count(*) from public.guest_registration_attempts where actor = v_device and created_at > now() - interval '1 hour') >= 10
     or (v_ip_actor is not null and (select count(*) from public.guest_registration_attempts
           where actor = v_ip_actor and created_at > now() - interval '1 hour') >= 20) then
    raise exception 'Trop de demandes envoyées depuis cet appareil : réessayez dans une heure.' using errcode = '23514';
  end if;
  if (select count(*) from public.guest_registration_attempts where actor = v_email_actor) >= 5 then
    raise exception 'Trop de demandes pour cette adresse e-mail aujourd''hui : réessayez demain.' using errcode = '23514';
  end if;

  -- Champ piège (invisible pour une personne) : rempli par un robot. La demande compte dans les limites.
  if btrim(coalesce(p_website, '')) <> '' then
    insert into public.guest_registration_attempts (actor) values (v_device);
    if v_ip_actor is not null then
      insert into public.guest_registration_attempts (actor) values (v_ip_actor);
    end if;
    return jsonb_build_object('team_id', null, 'status', 'pending', 'mail_token', null);
  end if;

  v_full := (select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at)) >= d.team_count;
  if v_full and not coalesce(p_waitlist, false) then
    raise exception 'Le tableau est complet : plus aucune place disponible.' using errcode = '23514';
  end if;
  if (select count(*) from public.teams x join public.team_contacts c on c.team_id = x.id
      where x.draw_id = d.id and c.email = v_email and x.status in ('pending', 'waitlisted')) >= 3 then
    raise exception 'Cette adresse e-mail a déjà 3 demandes en attente pour ce tableau : attendez la réponse de l''organisateur.'
      using errcode = '23514';
  end if;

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
  if v_count > 30 or exists (select 1 from jsonb_array_elements(v_players) e where char_length(btrim(e ->> 'full_name')) not between 2 and 80) then
    raise exception 'Nom du joueur : 2 à 80 caractères.' using errcode = '23514';
  end if;
  if p_name is not null and char_length(btrim(p_name)) > 80 then
    raise exception 'Nom de l''équipe : 80 caractères au plus.' using errcode = '23514';
  end if;
  if v_phone is not null and v_phone !~ '^[+0-9 ().-]{6,30}$' then
    raise exception 'Numéro de téléphone invalide.' using errcode = '23514';
  end if;

  v_signature := case when d.kind = 'team' then lower(btrim(p_name))
    else (select string_agg(lower(btrim(e ->> 'full_name')), '|' order by lower(btrim(e ->> 'full_name'))) from jsonb_array_elements(v_players) e) end;
  if exists (
    select 1 from public.teams tm join public.team_contacts c on c.team_id = tm.id
    where tm.draw_id = d.id and c.email = v_email and tm.status in ('pending', 'confirmed', 'waitlisted')
      and v_signature = case when d.kind = 'team' then lower(btrim(tm.name))
        else (select string_agg(lower(btrim(p.full_name)), '|' order by lower(btrim(p.full_name))) from public.team_players p where p.team_id = tm.id) end
  ) then
    raise exception 'Cette équipe est déjà inscrite avec cette adresse e-mail dans ce tableau.' using errcode = '23505';
  end if;

  insert into public.teams (draw_id, position, name, seed, status, waitlist_position)
  values (
    d.id,
    coalesce((select max(position) from public.teams where draw_id = d.id), 0) + 1,
    case when d.kind = 'team' then btrim(p_name) else nullif(btrim(coalesce(p_name, '')), '') end,
    case when d.kind = 'team' then p_seed else null end,
    case when v_full then 'waitlisted'::public.team_status else 'pending'::public.team_status end,
    case when v_full then coalesce((select max(waitlist_position) from public.teams where draw_id = d.id and status = 'waitlisted'), 0) + 1 end
  ) returning id into v_id;

  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), case when d.kind = 'team' then null else (e ->> 'seed')::integer end
  from jsonb_array_elements(v_players) with ordinality as x (e, ord);

  v_token := gen_random_uuid();
  insert into public.team_contacts (team_id, draw_id, email, phone, locale, terms_accepted_at, mail_token, mail_token_expires_at)
  values (v_id, d.id, v_email, v_phone, v_locale, now(), v_token, now() + interval '1 hour');

  insert into public.guest_registration_attempts (actor) values (v_device), (v_email_actor);
  if v_ip_actor is not null then
    insert into public.guest_registration_attempts (actor) values (v_ip_actor);
  end if;

  return jsonb_build_object('team_id', v_id, 'status', case when v_full then 'waitlisted' else 'pending' end, 'mail_token', v_token);
end;
$$;
revoke execute on function public.register_team_guest(uuid, text, integer, jsonb, text, text, boolean, text, text, text, boolean) from public;
grant execute on function public.register_team_guest(uuid, text, integer, jsonb, text, text, boolean, text, text, text, boolean) to anon, authenticated;

-- Récapitulatif d'une équipe pour ses e-mails : équipe, joueurs, tableau, tournoi, prix dû.
create function public.team_mail_summary(p_team_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'team_id', x.id,
    'team', coalesce(nullif(x.name, ''), (select string_agg(p.full_name, ' / ' order by p.slot) from public.team_players p where p.team_id = x.id)),
    'team_name', x.name,
    'players', (select coalesce(jsonb_agg(p.full_name order by p.slot), '[]'::jsonb) from public.team_players p where p.team_id = x.id),
    'status', x.status,
    'draw_id', d.id, 'draw', d.name, 'kind', d.kind,
    'tournament', t.name, 'public_slug', t.public_slug, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'city', t.city,
    'entry_fee', d.entry_fee, 'entry_fee_per', d.entry_fee_per, 'currency', t.currency
  )
  from public.teams x
  join public.draws d on d.id = x.draw_id
  join public.tournaments t on t.id = d.tournament_id
  where x.id = p_team_id;
$$;
revoke execute on function public.team_mail_summary(uuid) from public, anon, authenticated;

-- Jeton aléatoire de 64 caractères hexadécimaux (deux uuid aléatoires).
create function public.random_token() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;
revoke execute on function public.random_token() from public, anon, authenticated;

-- E-mail de confirmation d'une demande sans compte : le site échange le jeton (une fois, dans l'heure) contre
-- l'adresse, la langue, le récapitulatif et un lien d'annulation tout neuf (seule son empreinte est gardée).
create function public.take_guest_registration_email(p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.team_contacts;
  v_cancel text;
begin
  if p_token is null then
    return null;
  end if;
  update public.team_contacts set mail_token = null, mail_token_expires_at = null
  where mail_token = p_token and mail_token_expires_at > now()
  returning * into c;
  if c.team_id is null then
    return null;
  end if;
  v_cancel := public.random_token();
  update public.team_contacts set cancel_token_hash = encode(sha256(convert_to(v_cancel, 'UTF8')), 'hex') where team_id = c.team_id;
  return public.team_mail_summary(c.team_id) || jsonb_build_object('email', c.email, 'locale', c.locale, 'phone', c.phone, 'cancel_token', v_cancel);
end;
$$;
revoke execute on function public.take_guest_registration_email(uuid) from public;
grant execute on function public.take_guest_registration_email(uuid) to anon, authenticated;

-- Équipe d'un lien d'annulation (ou rien).
create function public.guest_contact_by_token(p_token text) returns public.team_contacts
language sql stable security definer set search_path = '' as $$
  select * from public.team_contacts
  where p_token ~ '^[0-9a-f]{64}$' and cancel_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;
revoke execute on function public.guest_contact_by_token(text) from public, anon, authenticated;

-- Page d'annulation : la demande du lien (sans l'e-mail ni le téléphone). status : ok | unknown.
-- can_cancel : en attente, liste d'attente, ou confirmée sans être placée dans une poule.
create function public.get_guest_registration(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.team_contacts;
  x public.teams;
begin
  c := public.guest_contact_by_token(p_token);
  if c.team_id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into x from public.teams where id = c.team_id;
  return public.team_mail_summary(c.team_id) || jsonb_build_object(
    'status', 'ok',
    'in_pool', exists (select 1 from public.pool_teams pt where pt.team_id = x.id),
    'can_cancel', x.status in ('pending', 'waitlisted', 'confirmed') and not exists (select 1 from public.pool_teams pt where pt.team_id = x.id),
    'locale', c.locale
  );
end;
$$;
revoke execute on function public.get_guest_registration(text) from public;
grant execute on function public.get_guest_registration(text) to anon, authenticated;

-- Annulation par le lien (sans compte) : l'équipe est supprimée (une place libérée fait monter la liste
-- d'attente) ; le lien ne sert qu'une fois. status : cancelled | unknown | in_pool | rejected.
create function public.cancel_guest_registration(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.team_contacts;
  x public.teams;
begin
  c := public.guest_contact_by_token(p_token);
  if c.team_id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  select * into x from public.teams where id = c.team_id;
  -- Même ordre de verrous que register_team et promote_waitlist : le tableau, puis l'équipe.
  perform 1 from public.draws where id = x.draw_id for update;
  if exists (select 1 from public.pool_teams pt where pt.team_id = x.id) then
    return jsonb_build_object('status', 'in_pool');
  end if;
  if x.status = 'rejected' then
    return jsonb_build_object('status', 'rejected');
  end if;
  delete from public.teams where id = x.id;
  return jsonb_build_object('status', 'cancelled', 'draw_id', x.draw_id);
end;
$$;
revoke execute on function public.cancel_guest_registration(text) from public;
grant execute on function public.cancel_guest_registration(text) to anon, authenticated;

-- ---------- Organisation : contacts et origine des équipes --------------------------------------------------

-- Contacts des équipes d'un tableau : organisateur et co-organisateurs seulement (sinon : liste vide).
-- origin : guest (sans compte) | linked (sans compte → compte créé) | account (compte) | manual (saisie).
create function public.get_team_contacts(p_draw_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'team_id', x.id,
    'origin', case
      when x.registered_by is not null and c.linked_at is not null then 'linked'
      when x.registered_by is not null then 'account'
      when c.email is not null then 'guest'
      else 'manual' end,
    'email', c.email,
    'phone', coalesce(c.phone, x.contact_phone)
  )), '[]'::jsonb)
  from public.teams x
  left join public.team_contacts c on c.team_id = x.id
  where x.draw_id = p_draw_id and public.can_edit_draw(p_draw_id);
$$;
revoke execute on function public.get_team_contacts(uuid) from public, anon;
grant execute on function public.get_team_contacts(uuid) to authenticated;

-- Inscriptions du compte connecté : téléphone lu dans team_contacts (ancienne colonne en secours).
create or replace function public.my_registrations(p_draw_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'draw_id', x.draw_id, 'status', x.status, 'name', x.name, 'seed', x.seed,
    'contact_phone', coalesce(c.phone, x.contact_phone), 'created_at', x.created_at, 'promoted_at', x.promoted_at,
    'linked', c.linked_at is not null,
    'waitlist_rank', case when x.status = 'waitlisted' then (
      select count(*) from public.teams w
      where w.draw_id = x.draw_id and w.status = 'waitlisted'
        and (w.waitlist_position, w.created_at, w.id) <= (x.waitlist_position, x.created_at, x.id)) end,
    'team_players', (
      select coalesce(jsonb_agg(jsonb_build_object('slot', p.slot, 'full_name', p.full_name, 'seed', p.seed) order by p.slot), '[]'::jsonb)
      from public.team_players p where p.team_id = x.id),
    'draw', jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
      'generated', exists (select 1 from public.pools p where p.draw_id = d.id)),
    'tournament', jsonb_build_object('id', t.id, 'name', t.name, 'sport', t.sport, 'city', t.city,
      'starts_on', t.starts_on, 'ends_on', t.ends_on, 'public_slug', t.public_slug)
  ) order by t.starts_on desc, x.created_at desc), '[]'::jsonb)
  from public.teams x
  join public.draws d on d.id = x.draw_id
  join public.tournaments t on t.id = d.tournament_id
  left join public.team_contacts c on c.team_id = x.id
  where (select auth.uid()) is not null and x.registered_by = (select auth.uid())
    and (p_draw_id is null or x.draw_id = p_draw_id);
$$;
revoke execute on function public.my_registrations(uuid) from public, anon;
grant execute on function public.my_registrations(uuid) to authenticated;

-- ---------- Rattachement à un compte au même e-mail vérifié ------------------------------------------------

-- Interne : rattache au compte les équipes sans compte inscrites avec son e-mail. Renvoie le nombre.
create function public.link_guest_teams(p_user_id uuid, p_email text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if p_user_id is null or coalesce(btrim(p_email), '') = '' then
    return 0;
  end if;
  with linked as (
    update public.teams x set registered_by = p_user_id
    from public.team_contacts c
    where c.team_id = x.id and c.email = lower(btrim(p_email)) and x.registered_by is null
    returning x.id
  )
  update public.team_contacts c set linked_at = now() from linked where c.team_id = linked.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.link_guest_teams(uuid, text) from public, anon, authenticated;

-- Déclencheur sur auth.users : e-mail confirmé (création du compte), nouvelle adresse confirmée, connexion.
-- Jamais pour un compte anonyme ni une adresse non vérifiée. N'empêche jamais l'opération d'authentification.
create function public.auth_user_link_guest_teams() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null and new.email_confirmed_at is not null and not coalesce(new.is_anonymous, false) then
    begin
      perform public.link_guest_teams(new.id, new.email);
    exception when others then
      raise warning 'Rattachement des inscriptions sans compte impossible : %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke execute on function public.auth_user_link_guest_teams() from public, anon, authenticated;

create trigger on_auth_user_link_guest_teams
  after insert or update of email, email_confirmed_at, last_sign_in_at on auth.users
  for each row execute function public.auth_user_link_guest_teams();

-- Compte connecté (« Mes inscriptions », formulaire) : rattache ses équipes sans compte si son e-mail est vérifié.
create function public.claim_guest_registrations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u record;
begin
  if (select auth.uid()) is null or public.is_anonymous_user() then
    return 0;
  end if;
  select id, email, email_confirmed_at, is_anonymous into u from auth.users where id = (select auth.uid());
  if u.id is null or u.email is null or u.email_confirmed_at is null or coalesce(u.is_anonymous, false) then
    return 0;
  end if;
  return public.link_guest_teams(u.id, u.email);
end;
$$;
revoke execute on function public.claim_guest_registrations() from public, anon;
grant execute on function public.claim_guest_registrations() to authenticated;

-- ---------- E-mails de validation / refus --------------------------------------------------------------------

-- Décision de l'organisateur sur une demande (en attente ou refusée → acceptée / refusée) : e-mail à envoyer
-- au compte qui a inscrit l'équipe ou à l'e-mail de contact d'une équipe sans compte. Une seule décision en
-- attente d'envoi par équipe (la dernière). Les promotions de la liste d'attente ont leur propre e-mail.
create function public.queue_registration_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and old.status in ('pending', 'rejected') and new.status in ('confirmed', 'rejected')
     and (new.registered_by is not null or exists (select 1 from public.team_contacts c where c.team_id = new.id and c.email is not null)) then
    delete from public.registration_notifications where team_id = new.id and sent_at is null;
    insert into public.registration_notifications (team_id, draw_id, decision) values (new.id, new.draw_id, new.status);
  end if;
  return new;
end;
$$;
revoke execute on function public.queue_registration_decision() from public, anon, authenticated;

create trigger teams_registration_decision after update of status on public.teams
  for each row execute function public.queue_registration_decision();

-- E-mails de décision d'un tableau à envoyer (7 derniers jours ; plus anciens : abandonnés), marqués envoyés et
-- renvoyés au site (organisateurs et co-organisateurs). Adresse et langue : celles du compte, sinon le contact.
create function public.take_registration_notifications(p_draw_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  update public.registration_notifications set sent_at = now()
  where draw_id = p_draw_id and sent_at is null and created_at < now() - interval '7 days';
  with taken as (
    update public.registration_notifications n set sent_at = now()
    where n.draw_id = p_draw_id and n.sent_at is null
    returning n.*
  )
  select coalesce(jsonb_agg(public.team_mail_summary(n.team_id) || jsonb_build_object(
    'id', n.id, 'decision', n.decision,
    'email', coalesce(u.email, c.email),
    'locale', coalesce(pr.locale, c.locale, 'fr'),
    'display_name', coalesce(pr.display_name, ''),
    'guest', x.registered_by is null
  )), '[]'::jsonb) into v_result
  from taken n
  join public.teams x on x.id = n.team_id
  left join public.team_contacts c on c.team_id = x.id
  left join auth.users u on u.id = x.registered_by
  left join public.profiles pr on pr.id = x.registered_by
  where coalesce(u.email, c.email) is not null;
  return v_result;
end;
$$;
revoke execute on function public.take_registration_notifications(uuid) from public, anon;
grant execute on function public.take_registration_notifications(uuid) to authenticated;

-- ---------- Liste d'attente : équipes sans compte prévenues aussi ---------------------------------------------

create or replace function public.promote_waitlist(p_draw_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d public.draws;
  v_free integer;
  v_team public.teams;
  v_promoted integer := 0;
begin
  select * into d from public.draws where id = p_draw_id for update;
  if not found or exists (select 1 from public.pools p where p.draw_id = d.id) then
    return 0;
  end if;
  v_free := d.team_count - (
    select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at));
  while v_free > 0 loop
    select * into v_team from public.teams x
    where x.draw_id = d.id and x.status = 'waitlisted'
    order by x.waitlist_position, x.created_at, x.id
    limit 1;
    exit when not found;
    update public.teams
    set status = case when d.waitlist_auto_accept then 'confirmed'::public.team_status else 'pending'::public.team_status end,
        waitlist_position = null,
        promoted_at = now()
    where id = v_team.id and status = 'waitlisted';
    if found then
      if v_team.registered_by is not null
         or exists (select 1 from public.team_contacts c where c.team_id = v_team.id and c.email is not null) then
        insert into public.waitlist_notifications (team_id, draw_id, user_id, status)
        values (v_team.id, d.id, v_team.registered_by, case when d.waitlist_auto_accept then 'confirmed'::public.team_status else 'pending'::public.team_status end);
      end if;
      v_free := v_free - 1;
      v_promoted := v_promoted + 1;
    end if;
  end loop;
  return v_promoted;
end;
$$;
revoke execute on function public.promote_waitlist(uuid) from public, anon, authenticated;

create or replace function public.take_waitlist_notifications(p_draw_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  with taken as (
    update public.waitlist_notifications n set sent_at = now()
    where n.draw_id = p_draw_id and n.sent_at is null
    returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'status', n.status,
    'email', coalesce(u.email, c.email),
    'locale', coalesce(pr.locale, c.locale, 'fr'),
    'display_name', coalesce(pr.display_name, (select p.full_name from public.team_players p where p.team_id = x.id order by p.slot limit 1), ''),
    'team', coalesce(nullif(x.name, ''), (select string_agg(p.full_name, ' / ' order by p.slot) from public.team_players p where p.team_id = x.id)),
    'draw', d.name, 'tournament', t.name, 'public_slug', t.public_slug, 'starts_on', t.starts_on, 'draw_id', d.id,
    'guest', n.user_id is null
  )), '[]'::jsonb) into v_result
  from taken n
  join public.teams x on x.id = n.team_id
  join public.draws d on d.id = n.draw_id
  join public.tournaments t on t.id = d.tournament_id
  left join auth.users u on u.id = n.user_id
  left join public.profiles pr on pr.id = n.user_id
  left join public.team_contacts c on c.team_id = x.id and n.user_id is null
  where coalesce(u.email, c.email) is not null;
  return v_result;
end;
$$;
revoke execute on function public.take_waitlist_notifications(uuid) from public, anon;
grant execute on function public.take_waitlist_notifications(uuid) to authenticated;
