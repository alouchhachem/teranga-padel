-- =============================================================================
-- Lot 9 · Jour J : appel des équipes par notification et annonces.
--
--   push_tokens               : jetons Expo des appareils des joueurs (aucun accès direct, jamais relus par les apps).
--   match_calls               : appels d'un match (« Appeler les équipes », « Rappeler », rappel automatique).
--   announcements             : annonces à tous les participants ou à un tableau (page publique, écran TV).
--   notification_deliveries   : un envoi par destinataire (équipe d'un match / compte d'un participant) : canal
--                               (notification, e-mail de secours, aucun), état, raison. Aucun accès direct.
--   profiles.notify_push / notify_email          : préférences du joueur.
--   tournaments.call_reminder_minutes / call_email_fallback : réglages du tournoi.
--   private.notification_texts : textes des notifications dans les 6 langues (copie de `notifications.push` des
--                               messages ; un test vérifie qu'ils sont identiques).
--   private.app_config        : adresse du site (envoi des e-mails de secours), modifiable en SQL seulement.
--
-- Choix de sécurité :
--   * Les notifications partent DE LA BASE (pg_net) vers le service push d'Expo (https://exp.host), qui ne demande
--     aucune clé : aucun secret nulle part, aucune clé « service » utilisée, et les jetons des appareils ne
--     quittent la base que vers Expo. pg_net n'envoie qu'après la validation de la transaction.
--   * E-mail de secours : la base envoie au site (`<site>/api/appels/emails`, pg_net) des jetons à usage unique
--     (uuid aléatoires, valables une heure). Le site les échange contre l'adresse et le texte
--     (`take_notification_emails`), envoie par Resend, puis rend compte (`finish_notification_emails`).
--     L'adresse des joueurs n'est jamais renvoyée aux apps ni à l'équipe d'organisation.
--   * Appeler : organisateur, co-organisateurs, arbitres (y compris par lien) ; un appel par match par minute et
--     300 appels par heure et par tournoi. Annonce : organisateur et co-organisateurs, une par minute, 30 par jour.
--   * Destinataires : seulement les comptes qui ont inscrit les équipes du match (`teams.registered_by`) ou, pour
--     une annonce, les équipes confirmées du tournoi / du tableau.
--   * Rappel automatique et traitement des réponses : tâche pg_cron chaque minute (`run_call_reminders`) ;
--     nettoyage chaque nuit (`purge_notifications`).
-- =============================================================================

-- ---------- Préférences du joueur, réglages du tournoi ----------------------------------------------------

alter table public.profiles
  add column notify_push boolean not null default true,
  add column notify_email boolean not null default true;

comment on column public.profiles.notify_push is 'Notifications de l''app (appels de match et annonces) : oui par défaut.';
comment on column public.profiles.notify_email is 'E-mail de secours quand la notification n''est pas possible : oui par défaut.';

alter table public.tournaments
  add column call_reminder_minutes integer check (call_reminder_minutes in (5, 10, 15, 30)),
  add column call_email_fallback boolean not null default true;

comment on column public.tournaments.call_reminder_minutes is 'Rappel automatique N minutes avant l''heure du planning (null : désactivé).';
comment on column public.tournaments.call_email_fallback is 'E-mail de secours pour les joueurs sans l''app ou sans notifications.';

create index tournaments_call_reminder_idx on public.tournaments (id) where call_reminder_minutes is not null;

-- ---------- Configuration et textes (schéma privé) --------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table private.app_config (
  key text primary key,
  value text
);
revoke all on private.app_config from public, anon, authenticated;
-- Adresse du site qui envoie les e-mails de secours (vide : e-mails indiqués « indisponibles »).
insert into private.app_config (key, value) values ('site_url', 'https://tournaone.com') on conflict (key) do nothing;

create table private.notification_texts (
  locale text not null,
  key text not null,
  text text not null,
  primary key (locale, key)
);
revoke all on private.notification_texts from public, anon, authenticated;

-- Copie exacte de `notifications.push` (packages/i18n/messages/<langue>.json) : vérifiée par
-- packages/i18n/src/push-texts.test.ts (le dernier bloc $texts$ des migrations fait foi).
insert into private.notification_texts (locale, key, text)
select l.key, k.key, k.value
from jsonb_each($texts${
  "fr": {
    "callTitle": "📣 C'est à vous ! {court}",
    "callTitleNoCourt": "📣 C'est à vous !",
    "recallTitle": "📣 Nouvel appel ! {court}",
    "recallTitleNoCourt": "📣 Nouvel appel !",
    "callBody": "{teams} · {draw}. Votre match commence à {time}, rendez-vous sur le terrain.",
    "callBodyNoTime": "{teams} · {draw}. Rendez-vous sur le terrain.",
    "reminderTitle": "Rappel : match dans {minutes} min",
    "reminderBody": "{court} à {time} · {teams}",
    "reminderBodyNoCourt": "À {time} · {teams}",
    "announcementTitle": "Annonce de l'organisateur"
  },
  "en": {
    "callTitle": "📣 You're up! {court}",
    "callTitleNoCourt": "📣 You're up!",
    "recallTitle": "📣 Calling again! {court}",
    "recallTitleNoCourt": "📣 Calling again!",
    "callBody": "{teams} · {draw}. Your match starts at {time}, please head to the court.",
    "callBodyNoTime": "{teams} · {draw}. Please head to the court.",
    "reminderTitle": "Reminder: match in {minutes} min",
    "reminderBody": "{court} at {time} · {teams}",
    "reminderBodyNoCourt": "At {time} · {teams}",
    "announcementTitle": "Announcement from the organiser"
  },
  "es": {
    "callTitle": "📣 ¡Os toca! {court}",
    "callTitleNoCourt": "📣 ¡Os toca!",
    "recallTitle": "📣 ¡Nuevo aviso! {court}",
    "recallTitleNoCourt": "📣 ¡Nuevo aviso!",
    "callBody": "{teams} · {draw}. Vuestro partido empieza a las {time}: acudid a la pista.",
    "callBodyNoTime": "{teams} · {draw}. Acudid a la pista.",
    "reminderTitle": "Recordatorio: partido en {minutes} min",
    "reminderBody": "{court} a las {time} · {teams}",
    "reminderBodyNoCourt": "A las {time} · {teams}",
    "announcementTitle": "Aviso de la organización"
  },
  "de": {
    "callTitle": "📣 Ihr seid dran! {court}",
    "callTitleNoCourt": "📣 Ihr seid dran!",
    "recallTitle": "📣 Erneuter Aufruf! {court}",
    "recallTitleNoCourt": "📣 Erneuter Aufruf!",
    "callBody": "{teams} · {draw}. Euer Spiel beginnt um {time}, bitte kommt zum Platz.",
    "callBodyNoTime": "{teams} · {draw}. Bitte kommt zum Platz.",
    "reminderTitle": "Erinnerung: Spiel in {minutes} Min.",
    "reminderBody": "{court} um {time} · {teams}",
    "reminderBodyNoCourt": "Um {time} · {teams}",
    "announcementTitle": "Mitteilung des Veranstalters"
  },
  "pl": {
    "callTitle": "📣 Wasza kolej! {court}",
    "callTitleNoCourt": "📣 Wasza kolej!",
    "recallTitle": "📣 Ponowne wezwanie! {court}",
    "recallTitleNoCourt": "📣 Ponowne wezwanie!",
    "callBody": "{teams} · {draw}. Wasz mecz zaczyna się o {time}, zapraszamy na miejsce gry.",
    "callBodyNoTime": "{teams} · {draw}. Zapraszamy na miejsce gry.",
    "reminderTitle": "Przypomnienie: mecz za {minutes} min",
    "reminderBody": "{court} o {time} · {teams}",
    "reminderBodyNoCourt": "O {time} · {teams}",
    "announcementTitle": "Komunikat organizatora"
  },
  "nl": {
    "callTitle": "📣 Jullie zijn aan de beurt! {court}",
    "callTitleNoCourt": "📣 Jullie zijn aan de beurt!",
    "recallTitle": "📣 Nieuwe oproep! {court}",
    "recallTitleNoCourt": "📣 Nieuwe oproep!",
    "callBody": "{teams} · {draw}. Jullie wedstrijd begint om {time}, kom naar het veld.",
    "callBodyNoTime": "{teams} · {draw}. Kom naar het veld.",
    "reminderTitle": "Herinnering: wedstrijd over {minutes} min",
    "reminderBody": "{court} om {time} · {teams}",
    "reminderBodyNoCourt": "Om {time} · {teams}",
    "announcementTitle": "Mededeling van de organisator"
  }
}$texts$::jsonb) l, jsonb_each_text(l.value) k
on conflict (locale, key) do update set text = excluded.text;

-- Texte d'une notification dans la langue du joueur (français si absent), paramètres « {nom} » remplacés.
create function private.notification_text(p_locale text, p_key text, p_params jsonb default '{}') returns text
language plpgsql stable set search_path = '' as $$
declare
  v text;
  k text;
  val text;
begin
  select x.text into v from private.notification_texts x where x.locale = p_locale and x.key = p_key;
  if v is null then
    select x.text into v from private.notification_texts x where x.locale = 'fr' and x.key = p_key;
  end if;
  for k, val in select * from jsonb_each_text(coalesce(p_params, '{}')) loop
    v := replace(v, '{' || k || '}', coalesce(val, ''));
  end loop;
  return btrim(v);
end;
$$;

-- Nom affiché d'une équipe : son nom, sinon ses joueurs (« Issa / Zein »).
create function private.team_label(p_team_id uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(btrim(t.name), ''), (select string_agg(p.full_name, ' / ' order by p.slot) from public.team_players p where p.team_id = t.id), '?')
  from public.teams t where t.id = p_team_id;
$$;

-- ---------- Tables --------------------------------------------------------------------------------------

-- Jetons Expo des appareils (un compte peut en avoir plusieurs ; un appareil appartient au dernier compte connecté).
create table public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_:.-]{8,200}\]$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  device_name text check (device_name is null or char_length(device_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from public, anon, authenticated;

create table public.match_calls (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  match_id uuid not null references public.matches (id) on delete cascade,
  -- call : appel manuel (number 1 = appel, 2+ = rappel) ; reminder : rappel automatique avant l'heure.
  kind text not null check (kind in ('call', 'reminder')),
  number integer not null default 1 check (number >= 1),
  -- Heure du match au moment de l'appel (un match décalé reçoit un nouveau rappel automatique).
  scheduled_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index match_calls_match_idx on public.match_calls (match_id, created_at desc);
create index match_calls_tournament_idx on public.match_calls (tournament_id, created_at desc);
alter table public.match_calls enable row level security;
revoke all on public.match_calls from public, anon, authenticated;

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  -- null : tous les participants
  draw_id uuid references public.draws (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 280),
  hidden boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index announcements_tournament_idx on public.announcements (tournament_id, created_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  call_id uuid references public.match_calls (id) on delete cascade,
  announcement_id uuid references public.announcements (id) on delete cascade,
  team_id uuid references public.teams (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  -- Équipe affichée dans le détail (gardée si l'équipe change)
  label text not null,
  channel text not null check (channel in ('push', 'email', 'none')),
  status text not null check (status in ('pending', 'sending', 'ok', 'failed', 'skipped')),
  -- Pourquoi ce canal : no_device, push_off, push_failed (e-mail) ; no_account, unreachable (aucun)
  reason text,
  -- Échec : push_error, device_not_registered, timeout, email_disabled, email_failed, email_unavailable
  error text,
  title text,
  body text,
  data jsonb,
  locale text,
  push_tokens text[],
  push_request bigint,
  email_secret uuid unique,
  email_request bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_deliveries_source_check check (num_nonnulls(call_id, announcement_id) = 1)
);
create index notification_deliveries_call_idx on public.notification_deliveries (call_id);
create index notification_deliveries_announcement_idx on public.notification_deliveries (announcement_id);
create index notification_deliveries_pending_idx on public.notification_deliveries (status, updated_at) where status in ('pending', 'sending');
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from public, anon, authenticated;

-- ---------- Destinataires --------------------------------------------------------------------------------

-- Canal d'un compte : notification (préférence + appareil), sinon e-mail de secours (option du tournoi +
-- préférence + adresse), sinon aucun. Sans compte : aucun.
create function private.recipient_channel(p_user uuid, p_email_fallback boolean, out channel text, out reason text)
language plpgsql stable set search_path = '' as $$
declare
  v_push boolean;
  v_email boolean;
  v_address text;
  v_devices integer;
begin
  if p_user is null then
    channel := 'none'; reason := 'no_account';
    return;
  end if;
  select coalesce(p.notify_push, true), coalesce(p.notify_email, true) into v_push, v_email from public.profiles p where p.id = p_user;
  v_push := coalesce(v_push, true);
  v_email := coalesce(v_email, true);
  select count(*) into v_devices from public.push_tokens t where t.user_id = p_user;
  if v_push and v_devices > 0 then
    channel := 'push'; reason := null;
    return;
  end if;
  select nullif(btrim(u.email), '') into v_address from auth.users u where u.id = p_user;
  if p_email_fallback and v_email and v_address is not null then
    channel := 'email'; reason := case when v_push then 'no_device' else 'push_off' end;
  else
    channel := 'none'; reason := 'unreachable';
  end if;
end;
$$;

-- Crée l'envoi d'un destinataire (texte dans sa langue) ; renvoie son id.
create function private.add_delivery(
  p_tournament public.tournaments, p_call uuid, p_announcement uuid, p_team uuid, p_user uuid, p_label text,
  p_title_key text, p_body_key text, p_params jsonb, p_data jsonb
) returns uuid
language plpgsql set search_path = '' as $$
declare
  r record;
  v_locale text := 'fr';
  v_id uuid;
begin
  select * into r from private.recipient_channel(p_user, p_tournament.call_email_fallback);
  if p_user is not null then
    select coalesce(p.locale, 'fr') into v_locale from public.profiles p where p.id = p_user;
    v_locale := coalesce(v_locale, 'fr');
  end if;
  insert into public.notification_deliveries (
    tournament_id, call_id, announcement_id, team_id, user_id, label, channel, status, reason,
    title, body, data, locale, push_tokens, email_secret
  ) values (
    p_tournament.id, p_call, p_announcement, p_team, p_user, coalesce(p_label, '?'), r.channel,
    case when r.channel = 'none' then 'skipped' else 'pending' end, r.reason,
    private.notification_text(v_locale, p_title_key, p_params),
    case when p_body_key = '=message' then p_params ->> 'message' else private.notification_text(v_locale, p_body_key, p_params) end,
    p_data, v_locale,
    case when r.channel = 'push' then (select array_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = p_user) end,
    case when r.channel = 'email' then gen_random_uuid() end
  ) returning id into v_id;
  return v_id;
end;
$$;

-- ---------- Envoi (pg_net) ------------------------------------------------------------------------------

-- E-mails en attente d'un lot : une requête au site avec les jetons à usage unique.
create function private.dispatch_emails(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_secrets uuid[];
  v_site text;
  v_request bigint;
begin
  select array_agg(d.email_secret) into v_secrets from public.notification_deliveries d
  where d.id = any (p_ids) and d.channel = 'email' and d.status = 'pending' and d.email_secret is not null;
  if v_secrets is null then
    return;
  end if;
  select nullif(btrim(c.value), '') into v_site from private.app_config c where c.key = 'site_url';
  if v_site is null then
    update public.notification_deliveries set status = 'failed', error = 'email_unavailable', email_secret = null, updated_at = now()
    where email_secret = any (v_secrets);
    return;
  end if;
  v_request := net.http_post(
    url := rtrim(v_site, '/') || '/api/appels/emails',
    body := jsonb_build_object('secrets', to_jsonb(v_secrets)),
    params := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 20000
  );
  update public.notification_deliveries set email_request = v_request, updated_at = now() where email_secret = any (v_secrets);
end;
$$;

-- Notifications en attente : une requête par destinataire (un message par appareil) vers Expo ; puis les e-mails.
create function private.dispatch_deliveries(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.notification_deliveries;
  v_request bigint;
begin
  for d in select * from public.notification_deliveries x where x.id = any (p_ids) and x.channel = 'push' and x.status = 'pending' and x.push_request is null loop
    v_request := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := (select jsonb_agg(jsonb_build_object(
        'to', tok, 'title', d.title, 'body', d.body, 'data', d.data,
        'sound', 'default', 'priority', 'high', 'channelId', 'appels'
      ) order by i) from unnest(d.push_tokens) with ordinality as u (tok, i)),
      params := '{}'::jsonb,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
      timeout_milliseconds := 10000
    );
    update public.notification_deliveries set push_request = v_request, updated_at = now() where id = d.id;
  end loop;
  perform private.dispatch_emails(p_ids);
end;
$$;

-- Notification refusée : e-mail de secours si possible, sinon échec.
create function private.push_failed(p_id uuid, p_error text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  d public.notification_deliveries;
  v_fallback boolean;
  v_email boolean;
  v_address text;
begin
  select * into d from public.notification_deliveries where id = p_id;
  select t.call_email_fallback into v_fallback from public.tournaments t where t.id = d.tournament_id;
  select coalesce(p.notify_email, true) into v_email from public.profiles p where p.id = d.user_id;
  select nullif(btrim(u.email), '') into v_address from auth.users u where u.id = d.user_id;
  if coalesce(v_fallback, false) and coalesce(v_email, true) and v_address is not null then
    update public.notification_deliveries
    set channel = 'email', status = 'pending', reason = 'push_failed', error = null, email_secret = gen_random_uuid(), updated_at = now()
    where id = p_id;
    return true;
  end if;
  update public.notification_deliveries set status = 'failed', error = p_error, updated_at = now() where id = p_id;
  return false;
end;
$$;

-- Lit les réponses d'Expo (net._http_response), retire les appareils désinscrits, bascule sur l'e-mail de
-- secours, et clôt les envois restés sans réponse. Appelée chaque minute (pg_cron) et à chaque lecture du détail.
create function public.process_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d public.notification_deliveries;
  r record;
  v_tickets jsonb;
  v_ticket jsonb;
  v_ok boolean;
  v_error text;
  v_index integer;
  v_fallback uuid[] := '{}';
  v_count integer := 0;
begin
  for d in
    select * from public.notification_deliveries x
    where x.channel = 'push' and x.status = 'pending' and x.push_request is not null
    for update skip locked
  loop
    select * into r from net._http_response h where h.id = d.push_request;
    if r.id is null then
      if d.updated_at < now() - interval '2 minutes' then
        if private.push_failed(d.id, 'timeout') then v_fallback := v_fallback || d.id; end if;
        v_count := v_count + 1;
      end if;
      continue;
    end if;
    v_count := v_count + 1;
    if coalesce(r.timed_out, false) or r.status_code is distinct from 200 then
      if private.push_failed(d.id, case when r.timed_out then 'timeout' else 'push_error' end) then v_fallback := v_fallback || d.id; end if;
      continue;
    end if;
    begin
      v_tickets := coalesce(r.content::jsonb -> 'data', '[]'::jsonb);
    exception when others then
      v_tickets := '[]'::jsonb;
    end;
    if jsonb_typeof(v_tickets) <> 'array' then
      v_tickets := jsonb_build_array(v_tickets);
    end if;
    v_ok := false;
    v_error := null;
    v_index := 0;
    for v_ticket in select value from jsonb_array_elements(v_tickets) loop
      v_index := v_index + 1;
      if v_ticket ->> 'status' = 'ok' then
        v_ok := true;
      elsif v_ticket -> 'details' ->> 'error' = 'DeviceNotRegistered' then
        delete from public.push_tokens where token = d.push_tokens[v_index];
        v_error := coalesce(v_error, 'device_not_registered');
      else
        v_error := coalesce(v_error, 'push_error');
      end if;
    end loop;
    if v_ok then
      update public.notification_deliveries set status = 'ok', error = null, updated_at = now() where id = d.id;
    elsif private.push_failed(d.id, coalesce(v_error, 'push_error')) then
      v_fallback := v_fallback || d.id;
    end if;
  end loop;
  if cardinality(v_fallback) > 0 then
    perform private.dispatch_emails(v_fallback);
  end if;
  -- E-mails sans compte rendu du site au bout de 3 minutes (site injoignable, envoi interrompu).
  update public.notification_deliveries
  set status = 'failed', error = 'email_unavailable', email_secret = null, updated_at = now()
  where channel = 'email' and status in ('pending', 'sending') and updated_at < now() - interval '3 minutes';
  return v_count;
end;
$$;

-- ---------- Détail d'un appel / d'une annonce -----------------------------------------------------------

create function private.deliveries_json(p_call uuid, p_announcement uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'label', d.label, 'channel', d.channel, 'status', d.status, 'reason', d.reason, 'error', d.error
  ) order by d.label, d.created_at), '[]'::jsonb)
  from public.notification_deliveries d
  where (p_call is not null and d.call_id = p_call) or (p_announcement is not null and d.announcement_id = p_announcement);
$$;

create function private.call_json(c public.match_calls) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'number', c.number, 'created_at', c.created_at, 'created_by_name', c.created_by_name,
    'deliveries', private.deliveries_json(c.id, null)
  );
$$;

-- Destinataires d'un match (équipe A puis B) : équipe, compte qui l'a inscrite.
create function private.match_recipients(p_match_id uuid)
returns table (team_id uuid, user_id uuid, label text)
language sql stable set search_path = '' as $$
  select t.id, t.registered_by, private.team_label(t.id)
  from public.matches m
  join lateral (values (m.team_a, 1), (m.team_b, 2)) as s (team, pos) on true
  join public.teams t on t.id = s.team
  where m.id = p_match_id
  order by s.pos;
$$;

-- ---------- Appeler les équipes d'un match -------------------------------------------------------------

create function private.create_call(p_match_id uuid, p_kind text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
  t public.tournaments;
  v_call uuid;
  v_number integer;
  v_court text;
  v_draw text;
  v_time text;
  v_teams text;
  v_minutes integer;
  v_title text;
  v_body text;
  v_params jsonb;
  v_ids uuid[] := '{}';
  x record;
begin
  select * into m from public.matches where id = p_match_id;
  select tt.* into t from public.tournaments tt join public.draws d on d.tournament_id = tt.id where d.id = m.draw_id;
  select count(*) + 1 into v_number from public.match_calls c where c.match_id = m.id and c.kind = p_kind;
  insert into public.match_calls (tournament_id, match_id, kind, number, scheduled_at, created_by, created_by_name)
  values (t.id, m.id, p_kind, v_number, m.starts_at, p_user, case when p_user is null then null else public.staff_name(t.id, p_user) end)
  returning id into v_call;

  select c.name into v_court from public.courts c where c.id = m.court_id;
  select d.name into v_draw from public.draws d where d.id = m.draw_id;
  v_time := case when m.starts_at is null then null else to_char(m.starts_at at time zone 'Africa/Dakar', 'HH24:MI') end;
  v_teams := private.team_label(m.team_a) || ' – ' || private.team_label(m.team_b);
  v_minutes := greatest(1, ceil(extract(epoch from (m.starts_at - now())) / 60)::integer);
  v_params := jsonb_build_object('court', coalesce(v_court, ''), 'draw', v_draw, 'time', coalesce(v_time, ''), 'teams', v_teams, 'minutes', v_minutes);
  if p_kind = 'reminder' then
    v_title := 'reminderTitle';
    v_body := case when v_court is null then 'reminderBodyNoCourt' else 'reminderBody' end;
  else
    v_title := case when v_number > 1 then 'recallTitle' else 'callTitle' end || case when v_court is null then 'NoCourt' else '' end;
    v_body := case when v_time is null then 'callBodyNoTime' else 'callBody' end;
  end if;
  for x in select * from private.match_recipients(m.id) loop
    v_ids := v_ids || private.add_delivery(t, v_call, null, x.team_id, x.user_id, x.label, v_title, v_body, v_params,
      jsonb_build_object('type', 'call', 'slug', t.public_slug, 'matchId', m.id, 'tournamentId', t.id));
  end loop;
  perform private.dispatch_deliveries(v_ids);
  return v_call;
end;
$$;

-- « Appeler les équipes » / « Rappeler » : équipe d'organisation (arbitres compris). Un appel par match et par
-- minute (statut « too_soon » avec le délai), 300 par heure et par tournoi (« limit »).
create function public.call_match(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  m public.matches;
  v_tournament uuid;
  v_last timestamptz;
  v_id uuid;
  v_call public.match_calls;
begin
  if v_uid is null then
    raise exception 'Seule l''équipe d''organisation peut appeler les équipes.' using errcode = '42501';
  end if;
  -- Verrou du match : deux appels simultanés ne passent pas tous les deux.
  select * into m from public.matches where id = p_match_id for update;
  if m.id is null then
    raise exception 'Match introuvable.' using errcode = 'P0002';
  end if;
  select d.tournament_id into v_tournament from public.draws d where d.id = m.draw_id;
  if not public.is_tournament_member(v_tournament) then
    raise exception 'Seule l''équipe d''organisation peut appeler les équipes.' using errcode = '42501';
  end if;
  if m.team_a is null or m.team_b is null then
    raise exception 'Les deux équipes du match ne sont pas encore connues.' using errcode = '23514';
  end if;
  if m.status in ('finished', 'cancelled') then
    raise exception 'Ce match est terminé : plus d''appel possible.' using errcode = '23514';
  end if;
  select max(c.created_at) into v_last from public.match_calls c where c.match_id = m.id;
  if v_last > now() - interval '1 minute' then
    return jsonb_build_object('status', 'too_soon', 'retry_in', greatest(1, ceil(extract(epoch from (v_last + interval '1 minute' - now())))::integer));
  end if;
  if (select count(*) from public.match_calls c where c.tournament_id = v_tournament and c.created_at > now() - interval '1 hour') >= 300 then
    return jsonb_build_object('status', 'limit');
  end if;
  v_id := private.create_call(m.id, 'call', v_uid);
  select * into v_call from public.match_calls where id = v_id;
  return jsonb_build_object('status', 'ok', 'call', private.call_json(v_call));
end;
$$;

-- Appels d'un match (5 derniers, avec le détail par équipe), prévision du prochain appel et délai restant.
create function public.get_match_calls(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
  t public.tournaments;
  v_last timestamptz;
  v_preview jsonb;
begin
  select * into m from public.matches where id = p_match_id;
  if m.id is null then
    raise exception 'Match introuvable.' using errcode = 'P0002';
  end if;
  select tt.* into t from public.tournaments tt join public.draws d on d.tournament_id = tt.id where d.id = m.draw_id;
  if not public.is_tournament_member(t.id) then
    raise exception 'Seule l''équipe d''organisation peut appeler les équipes.' using errcode = '42501';
  end if;
  perform public.process_notifications();
  select coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'channel', c.channel, 'reason', c.reason)), '[]'::jsonb) into v_preview
  from private.match_recipients(m.id) x, lateral private.recipient_channel(x.user_id, t.call_email_fallback) c;
  select max(c.created_at) into v_last from public.match_calls c where c.match_id = m.id;
  return jsonb_build_object(
    'calls', (select coalesce(jsonb_agg(private.call_json(c) order by c.created_at desc), '[]'::jsonb)
              from (select * from public.match_calls c where c.match_id = m.id order by c.created_at desc limit 5) c),
    'preview', v_preview,
    'retry_in', case when v_last > now() - interval '1 minute'
      then greatest(1, ceil(extract(epoch from (v_last + interval '1 minute' - now())))::integer) else 0 end,
    'reminder_minutes', t.call_reminder_minutes
  );
end;
$$;

-- Derniers appels des matchs d'un tournoi (pastille « 📣 13:42 » de la liste des matchs) : équipe d'organisation.
create function public.get_call_marks(p_tournament_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.match_id, jsonb_build_object('count', x.n, 'last_at', x.last_at)), '{}'::jsonb)
  from (
    select c.match_id, count(*) as n, max(c.created_at) as last_at
    from public.match_calls c
    where c.tournament_id = p_tournament_id and public.is_tournament_member(p_tournament_id)
    group by c.match_id
  ) x;
$$;

-- ---------- Annonces -------------------------------------------------------------------------------------

-- Annonce à tous les participants (p_draw_id null) ou à un tableau : organisateur et co-organisateurs. Un envoi
-- par compte (ses équipes regroupées) ; équipes sans compte comptées « sans compte ». Une par minute, 30 par jour.
create function public.send_announcement(p_tournament_id uuid, p_draw_id uuid, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  t public.tournaments;
  v_message text := btrim(coalesce(p_message, ''));
  v_last timestamptz;
  v_id uuid;
  v_ids uuid[] := '{}';
  x record;
begin
  select * into t from public.tournaments where id = p_tournament_id for update;
  if t.id is null or not public.is_tournament_member(t.id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs envoient des annonces.' using errcode = '42501';
  end if;
  if char_length(v_message) not between 1 and 280 then
    raise exception 'L''annonce doit faire entre 1 et 280 caractères.' using errcode = '23514';
  end if;
  if p_draw_id is not null and not exists (select 1 from public.draws d where d.id = p_draw_id and d.tournament_id = t.id) then
    raise exception 'Tableau introuvable.' using errcode = 'P0002';
  end if;
  select max(a.created_at) into v_last from public.announcements a where a.tournament_id = t.id;
  if v_last > now() - interval '1 minute' then
    return jsonb_build_object('status', 'too_soon', 'retry_in', greatest(1, ceil(extract(epoch from (v_last + interval '1 minute' - now())))::integer));
  end if;
  if (select count(*) from public.announcements a where a.tournament_id = t.id and a.created_at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('status', 'limit');
  end if;
  insert into public.announcements (tournament_id, draw_id, message, created_by, created_by_name)
  values (t.id, p_draw_id, v_message, v_uid, public.staff_name(t.id, v_uid))
  returning id into v_id;
  for x in
    select tm.registered_by as user_id, string_agg(tm.label, ' · ' order by tm.label) as label, (array_agg(tm.id order by tm.label))[1] as team_id
    from (
      select te.id, te.registered_by, private.team_label(te.id) as label
      from public.teams te join public.draws d on d.id = te.draw_id
      where d.tournament_id = t.id and te.status = 'confirmed' and (p_draw_id is null or te.draw_id = p_draw_id)
    ) tm
    group by tm.registered_by, case when tm.registered_by is null then tm.id end
  loop
    v_ids := v_ids || private.add_delivery(t, null, v_id, x.team_id, x.user_id, x.label, 'announcementTitle', '=message',
      jsonb_build_object('message', v_message), jsonb_build_object('type', 'announcement', 'slug', t.public_slug, 'tournamentId', t.id));
  end loop;
  perform private.dispatch_deliveries(v_ids);
  return jsonb_build_object('status', 'ok', 'announcement', (
    select jsonb_build_object('id', a.id, 'draw_id', a.draw_id, 'message', a.message, 'created_at', a.created_at,
      'created_by_name', a.created_by_name, 'hidden', a.hidden, 'deliveries', private.deliveries_json(null, a.id))
    from public.announcements a where a.id = v_id));
end;
$$;

-- Retirer une annonce de la page publique et de l'écran (les notifications déjà parties restent).
create function public.hide_announcement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
begin
  select a.tournament_id into v_tournament from public.announcements a where a.id = p_id;
  if v_tournament is null or not public.is_tournament_member(v_tournament, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs envoient des annonces.' using errcode = '42501';
  end if;
  update public.announcements set hidden = true where id = p_id;
end;
$$;

-- Réglages « Appels et annonces » : équipes joignables (par canal), réglages, 20 dernières annonces avec détail.
create function public.get_call_overview(p_tournament_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments;
begin
  select * into t from public.tournaments where id = p_tournament_id;
  if t.id is null or not public.is_tournament_member(t.id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs envoient des annonces.' using errcode = '42501';
  end if;
  perform public.process_notifications();
  return jsonb_build_object(
    'reminder_minutes', t.call_reminder_minutes,
    'email_fallback', t.call_email_fallback,
    'reach', (
      select jsonb_build_object(
        'teams', count(*),
        'push', count(*) filter (where c.channel = 'push'),
        'email', count(*) filter (where c.channel = 'email'),
        'no_account', count(*) filter (where c.reason = 'no_account'),
        'unreachable', count(*) filter (where c.reason = 'unreachable'))
      from public.teams te join public.draws d on d.id = te.draw_id,
        lateral private.recipient_channel(te.registered_by, t.call_email_fallback) c
      where d.tournament_id = t.id and te.status = 'confirmed'),
    'announcements', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'draw_id', a.draw_id, 'message', a.message, 'created_at', a.created_at,
        'created_by_name', a.created_by_name, 'hidden', a.hidden, 'deliveries', private.deliveries_json(null, a.id)) order by a.created_at desc), '[]'::jsonb)
      from (select * from public.announcements a where a.tournament_id = t.id order by a.created_at desc limit 20) a)
  );
end;
$$;

-- Annonces visibles (page publique, écran TV) : tournoi publié (ou membre), 10 dernières des deux derniers jours.
create function public.get_public_announcements(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'draw_id', a.draw_id, 'draw_name', d.name, 'created_at', a.created_at)
    order by a.created_at desc), '[]'::jsonb)
  from (
    select a.* from public.announcements a join public.tournaments t on t.id = a.tournament_id
    where t.public_slug = p_slug and not a.hidden and a.created_at > now() - interval '2 days'
      and (t.status = 'published' or public.is_tournament_member(t.id))
    order by a.created_at desc limit 10
  ) a
  left join public.draws d on d.id = a.draw_id;
$$;

-- ---------- Appareils des joueurs ------------------------------------------------------------------------

-- Enregistre le jeton Expo de l'appareil pour le compte connecté (le reprend à un autre compte du même appareil).
create function public.register_push_token(p_token text, p_platform text, p_device text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or public.is_anonymous_user() then
    raise exception 'Créez un compte Teranga Padel pour utiliser cette fonction.' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_:.-]{8,200}\]$' or p_platform not in ('ios', 'android') then
    raise exception 'Valeur invalide.' using errcode = '22023';
  end if;
  insert into public.push_tokens (token, user_id, platform, device_name)
  values (p_token, v_uid, p_platform, left(nullif(btrim(p_device), ''), 80))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, device_name = excluded.device_name, updated_at = now();
  -- 10 appareils au plus par compte : les plus anciens sortent.
  delete from public.push_tokens where token in (
    select token from public.push_tokens where user_id = v_uid order by updated_at desc offset 10
  );
end;
$$;

-- Retire le jeton de l'appareil (notifications coupées dans l'app, déconnexion).
create function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = (select auth.uid());
$$;

-- Nombre d'appareils du compte qui reçoivent les notifications (page compte).
create function public.my_push_devices() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.push_tokens where user_id = (select auth.uid());
$$;

-- ---------- E-mails de secours (site) ---------------------------------------------------------------------

-- Le site échange les jetons reçus de la base contre l'adresse et le texte (une seule fois, une heure au plus).
create function public.take_notification_emails(p_secrets uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if p_secrets is null or cardinality(p_secrets) = 0 or cardinality(p_secrets) > 500 then
    return '[]'::jsonb;
  end if;
  with taken as (
    update public.notification_deliveries d set status = 'sending', updated_at = now()
    where d.email_secret = any (p_secrets) and d.channel = 'email' and d.status = 'pending' and d.created_at > now() - interval '1 hour'
    returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'secret', x.email_secret, 'email', u.email, 'locale', x.locale, 'title', x.title, 'body', x.body,
    'kind', x.data ->> 'type', 'slug', t.public_slug, 'match_id', x.data ->> 'matchId', 'tournament', t.name, 'reason', x.reason
  )), '[]'::jsonb) into v
  from taken x join auth.users u on u.id = x.user_id join public.tournaments t on t.id = x.tournament_id;
  return v;
end;
$$;

-- Compte rendu du site : [{ secret, sent, reason: disabled | failed }]. Le jeton ne sert plus ensuite.
create function public.finish_notification_emails(p_results jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 500 then
    return 0;
  end if;
  update public.notification_deliveries d
  set status = case when (r ->> 'sent')::boolean then 'ok' else 'failed' end,
      error = case when (r ->> 'sent')::boolean then null when r ->> 'reason' = 'disabled' then 'email_disabled' else 'email_failed' end,
      email_secret = null, updated_at = now()
  from jsonb_array_elements(p_results) r
  where r ->> 'secret' ~ '^[0-9a-f-]{36}$' and d.email_secret = (r ->> 'secret')::uuid
    and d.channel = 'email' and d.status in ('pending', 'sending');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------- Rappel automatique et nettoyage (pg_cron) ------------------------------------------------------

-- Chaque minute : rappels des matchs qui commencent dans N minutes (réglage du tournoi), une fois par heure
-- prévue (un match décalé est rappelé de nouveau), pas juste après un appel manuel ; puis traitement des réponses.
create function public.run_call_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  x record;
  v_count integer := 0;
begin
  for x in
    select m.id
    from public.tournaments t
    join public.draws d on d.tournament_id = t.id
    join public.matches m on m.draw_id = d.id
    where t.call_reminder_minutes is not null
      and m.status = 'scheduled' and m.team_a is not null and m.team_b is not null
      and m.starts_at > now() and m.starts_at <= now() + make_interval(mins => t.call_reminder_minutes)
      and not exists (select 1 from public.match_calls c where c.match_id = m.id and c.kind = 'reminder' and c.scheduled_at = m.starts_at)
      and not exists (select 1 from public.match_calls c where c.match_id = m.id and c.created_at > now() - interval '10 minutes')
    for update of m skip locked
  loop
    perform private.create_call(x.id, 'reminder', null);
    v_count := v_count + 1;
  end loop;
  perform public.process_notifications();
  return v_count;
end;
$$;

-- Chaque nuit : appels et annonces des tournois finis depuis 30 jours, jetons de plus de 6 mois, textes et
-- jetons d'envoi des envois de plus d'un jour.
create function public.purge_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
  n integer;
begin
  delete from public.match_calls c using public.tournaments t where t.id = c.tournament_id and t.ends_on < current_date - 30;
  get diagnostics n = row_count; v_count := v_count + n;
  delete from public.announcements a using public.tournaments t where t.id = a.tournament_id and t.ends_on < current_date - 30;
  get diagnostics n = row_count; v_count := v_count + n;
  delete from public.push_tokens where updated_at < now() - interval '180 days';
  get diagnostics n = row_count; v_count := v_count + n;
  update public.notification_deliveries
  set push_tokens = null, email_secret = null, title = null, body = null,
      status = case when status in ('pending', 'sending') then 'failed' else status end,
      error = case when status in ('pending', 'sending') then coalesce(error, 'timeout') else error end
  where created_at < now() - interval '1 day' and (push_tokens is not null or email_secret is not null or title is not null);
  return v_count;
end;
$$;

-- ---------- Droits -----------------------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function public.process_notifications() from public, anon, authenticated;
revoke execute on function public.run_call_reminders() from public, anon, authenticated;
revoke execute on function public.purge_notifications() from public, anon, authenticated;

revoke execute on function public.call_match(uuid) from public, anon;
revoke execute on function public.get_match_calls(uuid) from public, anon;
revoke execute on function public.get_call_marks(uuid) from public, anon;
revoke execute on function public.send_announcement(uuid, uuid, text) from public, anon;
revoke execute on function public.hide_announcement(uuid) from public, anon;
revoke execute on function public.get_call_overview(uuid) from public, anon;
revoke execute on function public.register_push_token(text, text, text) from public, anon;
revoke execute on function public.unregister_push_token(text) from public, anon;
revoke execute on function public.my_push_devices() from public, anon;
grant execute on function public.call_match(uuid) to authenticated;
grant execute on function public.get_match_calls(uuid) to authenticated;
grant execute on function public.get_call_marks(uuid) to authenticated;
grant execute on function public.send_announcement(uuid, uuid, text) to authenticated;
grant execute on function public.hide_announcement(uuid) to authenticated;
grant execute on function public.get_call_overview(uuid) to authenticated;
grant execute on function public.register_push_token(text, text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;
grant execute on function public.my_push_devices() to authenticated;
-- Lectures publiques et échange des jetons d'e-mail (le site appelle avec la clé publique).
grant execute on function public.get_public_announcements(text) to anon, authenticated;
revoke execute on function public.take_notification_emails(uuid[]) from public;
revoke execute on function public.finish_notification_emails(jsonb) from public;
grant execute on function public.take_notification_emails(uuid[]) to anon, authenticated;
grant execute on function public.finish_notification_emails(jsonb) to anon, authenticated;

-- ---------- Tâches planifiées (si pg_cron est installé : projet hébergé) ----------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('appels-rappels', '* * * * *', 'select public.run_call_reminders()');
    perform cron.schedule('appels-nettoyage', '43 3 * * *', 'select public.purge_notifications()');
  end if;
end;
$$;
