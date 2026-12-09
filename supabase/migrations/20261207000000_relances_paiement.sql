-- =============================================================================
-- Relance de paiement (maquettes Relance-Web, Relance-Mobile, Relance-Reglages, Relance-Email).
--
--   tournaments.payment_instructions   : « Comment payer » (500 caractères), repris sur la page d'inscription, dans
--                                        les e-mails d'inscription et dans chaque relance.
--   tournaments.payment_deadline       : date limite de paiement (facultative), rappelée dans les relances.
--   tournaments.payment_auto_reminders : relances automatiques choisies (vide : désactivées, par défaut) :
--                                        after_confirmation (3 j après la validation), week_before (J-7),
--                                        two_days_before (J-2), day_of (matin du tournoi). À 10:00, heure du tournoi.
--   teams.confirmed_at                 : date de validation de l'équipe (posée par la base, jamais par les apps).
--   payment_reminders                  : historique des relances (une ligne par équipe relancée) : montants au moment
--                                        de la relance, message, canal, auteur. Supprimé avec le tournoi, jamais
--                                        recopié par la duplication.
--   payment_reminder_optouts           : équipes qui ont demandé à ne plus recevoir de relances (lien de l'e-mail).
--   notification_deliveries.payment_reminder_id : les envois d'une relance (notification Expo et/ou e-mail).
--
-- Envoi : le mécanisme des appels et des annonces. Notification écrite par la base dans la langue du joueur, envoyée
-- par pg_net à Expo ; e-mails par jetons à usage unique, mais vers une route à part du site
-- (`<site>/api/relances/emails`) qui les échange par `take_payment_reminder_emails`. Tant que cette route n'est pas
-- déployée, le site répond 404 et les e-mails sont marqués « le service d'e-mail n'a pas répondu »
-- (`process_notifications`) : rien d'autre ne casse.
--
-- Garde-fous (en base) : organisateur et co-organisateurs seulement (`require_payment_manager`), une relance par
-- équipe et par 24 h (manuelle et automatique confondues), 200 relances par heure et par tournoi, 200 équipes par
-- envoi ; seulement les équipes confirmées d'un tableau payant qui doivent encore quelque chose (ni offertes, ni
-- dû inconnu) et qui ne se sont pas désinscrites ; aucune lecture directe des tables.
-- =============================================================================

-- ---------- Réglages du tournoi ------------------------------------------------------------------------------

alter table public.tournaments
  add column payment_instructions text
    constraint tournaments_payment_instructions_check check (payment_instructions is null or char_length(payment_instructions) between 1 and 500),
  add column payment_deadline date,
  add column payment_auto_reminders text[] not null default '{}'
    constraint tournaments_payment_auto_reminders_check
    check (payment_auto_reminders <@ array['after_confirmation', 'week_before', 'two_days_before', 'day_of']::text[]);

comment on column public.tournaments.payment_instructions is '« Comment payer » : page d''inscription, e-mails d''inscription, relances (500 caractères).';
comment on column public.tournaments.payment_deadline is 'Date limite de paiement (facultative), rappelée dans les relances.';
comment on column public.tournaments.payment_auto_reminders is
  'Relances automatiques à 10:00 (heure du tournoi) : after_confirmation, week_before, two_days_before, day_of. Vide : désactivées.';

create index tournaments_payment_auto_idx on public.tournaments (id) where payment_auto_reminders <> '{}';

-- ---------- Date de validation d'une équipe ---------------------------------------------------------------------

alter table public.teams add column confirmed_at timestamptz;
comment on column public.teams.confirmed_at is 'Validation de l''équipe (statut confirmé) : posée par la base. Null pour les équipes validées avant les relances.';

create function public.teams_set_confirmed_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'confirmed' then
    new.confirmed_at := null;
  elsif tg_op = 'INSERT' or old.status is distinct from 'confirmed' then
    new.confirmed_at := now();
  else
    new.confirmed_at := old.confirmed_at;
  end if;
  return new;
end;
$$;
revoke execute on function public.teams_set_confirmed_at() from public, anon, authenticated;
create trigger teams_set_confirmed_at before insert or update on public.teams
  for each row execute function public.teams_set_confirmed_at();

-- ---------- Montants et dates écrits par la base (notifications) -----------------------------------------------

-- Format des montants de `formatMoney` (Intl.NumberFormat) par langue et monnaie : vérifié par
-- packages/core/src/payment-reminders.test.ts (le dernier bloc $money$ des migrations fait foi).
create table private.money_formats (
  locale text not null,
  currency text not null,
  prefix text not null,
  suffix text not null,
  grp text not null,
  dec text not null,
  -- Chiffres de la partie entière à partir desquels les milliers sont séparés (espagnol, polonais : 5).
  min_group integer not null,
  primary key (locale, currency)
);
revoke all on private.money_formats from public, anon, authenticated;
insert into private.money_formats (locale, currency, prefix, suffix, grp, dec, min_group)
select split_part(x.key, '-', 1), split_part(x.key, '-', 2), x.value ->> 'prefix', x.value ->> 'suffix', x.value ->> 'group',
  x.value ->> 'decimal', (x.value ->> 'minGroup')::integer
from jsonb_each($money${
    "fr-EUR": {"prefix": "", "suffix": "\u00a0\u20ac", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "fr-XOF": {"prefix": "", "suffix": "\u00a0F\u202fCFA", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "fr-GBP": {"prefix": "", "suffix": "\u00a0\u00a3GB", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "fr-CHF": {"prefix": "", "suffix": "\u00a0CHF", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "fr-PLN": {"prefix": "", "suffix": "\u00a0PLN", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "fr-USD": {"prefix": "", "suffix": "\u00a0$US", "group": "\u202f", "decimal": ",", "minGroup": 4},
    "en-EUR": {"prefix": "\u20ac", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "en-XOF": {"prefix": "F\u202fCFA\u00a0", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "en-GBP": {"prefix": "\u00a3", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "en-CHF": {"prefix": "CHF\u00a0", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "en-PLN": {"prefix": "PLN\u00a0", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "en-USD": {"prefix": "US$", "suffix": "", "group": ",", "decimal": ".", "minGroup": 4},
    "es-EUR": {"prefix": "", "suffix": "\u00a0\u20ac", "group": ".", "decimal": ",", "minGroup": 5},
    "es-XOF": {"prefix": "", "suffix": "\u00a0XOF", "group": ".", "decimal": ",", "minGroup": 5},
    "es-GBP": {"prefix": "", "suffix": "\u00a0GBP", "group": ".", "decimal": ",", "minGroup": 5},
    "es-CHF": {"prefix": "", "suffix": "\u00a0CHF", "group": ".", "decimal": ",", "minGroup": 5},
    "es-PLN": {"prefix": "", "suffix": "\u00a0PLN", "group": ".", "decimal": ",", "minGroup": 5},
    "es-USD": {"prefix": "", "suffix": "\u00a0US$", "group": ".", "decimal": ",", "minGroup": 5},
    "de-EUR": {"prefix": "", "suffix": "\u00a0\u20ac", "group": ".", "decimal": ",", "minGroup": 4},
    "de-XOF": {"prefix": "", "suffix": "\u00a0F\u202fCFA", "group": ".", "decimal": ",", "minGroup": 4},
    "de-GBP": {"prefix": "", "suffix": "\u00a0\u00a3", "group": ".", "decimal": ",", "minGroup": 4},
    "de-CHF": {"prefix": "", "suffix": "\u00a0CHF", "group": ".", "decimal": ",", "minGroup": 4},
    "de-PLN": {"prefix": "", "suffix": "\u00a0PLN", "group": ".", "decimal": ",", "minGroup": 4},
    "de-USD": {"prefix": "", "suffix": "\u00a0$", "group": ".", "decimal": ",", "minGroup": 4},
    "pl-EUR": {"prefix": "", "suffix": "\u00a0\u20ac", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "pl-XOF": {"prefix": "", "suffix": "\u00a0F\u202fCFA", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "pl-GBP": {"prefix": "", "suffix": "\u00a0GBP", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "pl-CHF": {"prefix": "", "suffix": "\u00a0CHF", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "pl-PLN": {"prefix": "", "suffix": "\u00a0z\u0142", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "pl-USD": {"prefix": "", "suffix": "\u00a0USD", "group": "\u00a0", "decimal": ",", "minGroup": 5},
    "nl-EUR": {"prefix": "\u20ac\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4},
    "nl-XOF": {"prefix": "F\u202fCFA\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4},
    "nl-GBP": {"prefix": "\u00a3\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4},
    "nl-CHF": {"prefix": "CHF\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4},
    "nl-PLN": {"prefix": "PLN\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4},
    "nl-USD": {"prefix": "US$\u00a0", "suffix": "", "group": ".", "decimal": ",", "minGroup": 4}
}$money$::jsonb) x;

-- « 20 000 F CFA », « €20.50 » : sans décimales quand le montant est entier (comme formatMoney).
create function private.format_money(p_amount numeric, p_currency text, p_locale text) returns text
language plpgsql stable set search_path = '' as $$
declare
  f private.money_formats;
  v numeric;
  v_int text;
  v_out text := '';
  v_frac text := '';
begin
  select * into f from private.money_formats m where m.locale = coalesce(p_locale, 'fr') and m.currency = p_currency;
  if f.locale is null then
    select * into f from private.money_formats m where m.locale = 'fr' and m.currency = p_currency;
  end if;
  v := round(abs(coalesce(p_amount, 0)), public.currency_decimals(p_currency));
  v_int := trunc(v)::text;
  if v <> trunc(v) then
    v_frac := f.dec || lpad(((v - trunc(v)) * 100)::integer::text, 2, '0');
  end if;
  if char_length(v_int) >= f.min_group then
    while char_length(v_int) > 3 loop
      v_out := f.grp || right(v_int, 3) || v_out;
      v_int := left(v_int, char_length(v_int) - 3);
    end loop;
  end if;
  return f.prefix || v_int || v_out || v_frac || f.suffix;
end;
$$;

-- « 14 novembre », « 14 de noviembre », « 14. November » (textes `months` et `dayMonth` des notifications).
create function private.format_day_month(p_date date, p_locale text) returns text
language sql stable set search_path = '' as $$
  select private.notification_text(p_locale, 'dayMonth', jsonb_build_object(
    'day', extract(day from p_date)::integer,
    'month', split_part(private.notification_text(p_locale, 'months'), '|', extract(month from p_date)::integer)));
$$;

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
    "announcementTitle": "Annonce de l'organisateur",
    "paymentTitle": "💳 Inscription à régler · {tournament}",
    "paymentBody": "Il reste {amount} pour {team}.",
    "paymentBodyDeadline": "Il reste {amount} pour {team}, avant le {date}.",
    "months": "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre",
    "dayMonth": "{day} {month}"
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
    "announcementTitle": "Announcement from the organiser",
    "paymentTitle": "💳 Entry fee due · {tournament}",
    "paymentBody": "{amount} still to pay for {team}.",
    "paymentBodyDeadline": "{amount} still to pay for {team}, by {date}.",
    "months": "January|February|March|April|May|June|July|August|September|October|November|December",
    "dayMonth": "{day} {month}"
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
    "announcementTitle": "Aviso de la organización",
    "paymentTitle": "💳 Inscripción pendiente de pago · {tournament}",
    "paymentBody": "Quedan {amount} por pagar para {team}.",
    "paymentBodyDeadline": "Quedan {amount} por pagar para {team}, antes del {date}.",
    "months": "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre",
    "dayMonth": "{day} de {month}"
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
    "announcementTitle": "Mitteilung des Veranstalters",
    "paymentTitle": "💳 Startgebühr offen · {tournament}",
    "paymentBody": "Für {team} sind noch {amount} offen.",
    "paymentBodyDeadline": "Für {team} sind noch {amount} offen, bitte bis zum {date} bezahlen.",
    "months": "Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember",
    "dayMonth": "{day}. {month}"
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
    "announcementTitle": "Komunikat organizatora",
    "paymentTitle": "💳 Opłata za zgłoszenie · {tournament}",
    "paymentBody": "Do zapłaty pozostało {amount} za {team}.",
    "paymentBodyDeadline": "Do zapłaty pozostało {amount} za {team}, do {date}.",
    "months": "stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia",
    "dayMonth": "{day} {month}"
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
    "announcementTitle": "Mededeling van de organisator",
    "paymentTitle": "💳 Inschrijving te betalen · {tournament}",
    "paymentBody": "Er staat nog {amount} open voor {team}.",
    "paymentBodyDeadline": "Er staat nog {amount} open voor {team}, uiterlijk {date}.",
    "months": "januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december",
    "dayMonth": "{day} {month}"
  }
}$texts$::jsonb) l, jsonb_each_text(l.value) k
on conflict (locale, key) do update set text = excluded.text;

-- ---------- Tables ------------------------------------------------------------------------------------------------

create table public.payment_reminders (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  -- null : équipe supprimée (nom gardé).
  team_id uuid references public.teams (id) on delete set null,
  team_label text not null,
  draw_label text,
  -- manual : « Relancer » ; sinon l'étape de la relance automatique.
  kind text not null constraint payment_reminders_kind_check
    check (kind in ('manual', 'after_confirmation', 'week_before', 'two_days_before', 'day_of')),
  -- push_email : notification (si l'app la reçoit) + e-mail ; email : e-mail seulement.
  channel text not null constraint payment_reminders_channel_check check (channel in ('push_email', 'email')),
  -- Message de l'organisation ({amount} et {team} remplis à l'envoi) ; null : texte par défaut dans la langue du joueur.
  message text constraint payment_reminders_message_check check (message is null or char_length(message) between 1 and 1000),
  currency text not null,
  due numeric(12, 2) not null,
  paid numeric(12, 2) not null,
  remaining numeric(12, 2) not null,
  instructions text,
  deadline date,
  -- Lien « Ne plus recevoir les relances » : empreinte SHA-256 du jeton (le jeton n'est jamais stocké).
  unsubscribe_hash text unique,
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index payment_reminders_tournament_idx on public.payment_reminders (tournament_id, created_at desc);
create index payment_reminders_team_idx on public.payment_reminders (team_id, created_at desc) where team_id is not null;
create index payment_reminders_created_by_idx on public.payment_reminders (created_by) where created_by is not null;
comment on table public.payment_reminders is
  'Relances de paiement envoyées (historique, montants au moment de la relance). Aucun accès direct : get_payment_reminders.';
alter table public.payment_reminders enable row level security;
revoke all on public.payment_reminders from public, anon, authenticated;

create table public.payment_reminder_optouts (
  team_id uuid primary key references public.teams (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index payment_reminder_optouts_tournament_idx on public.payment_reminder_optouts (tournament_id);
comment on table public.payment_reminder_optouts is 'Équipes qui ne veulent plus de relances de paiement pour ce tournoi (lien de l''e-mail).';
alter table public.payment_reminder_optouts enable row level security;
revoke all on public.payment_reminder_optouts from public, anon, authenticated;

alter table public.notification_deliveries
  add column payment_reminder_id uuid references public.payment_reminders (id) on delete cascade;
alter table public.notification_deliveries drop constraint notification_deliveries_source_check;
alter table public.notification_deliveries add constraint notification_deliveries_source_check
  check (num_nonnulls(call_id, announcement_id, payment_reminder_id) = 1);
create index notification_deliveries_payment_reminder_idx on public.notification_deliveries (payment_reminder_id) where payment_reminder_id is not null;

-- ---------- État d'une équipe ---------------------------------------------------------------------------------

-- Dû (prix par équipe, ou joueurs × prix), payé (paiements actifs), reste, offerte (mêmes règles que payments.ts).
create function private.team_payment_state(p_team_id uuid, out due numeric, out paid numeric, out remaining numeric, out waived boolean)
language plpgsql stable set search_path = '' as $$
declare
  d public.draws;
  v_players integer;
begin
  select dd.* into d from public.draws dd join public.teams x on x.draw_id = dd.id where x.id = p_team_id;
  v_players := case d.kind when 'single' then 1 when 'double' then 2
    else (select count(*)::integer from public.team_players p where p.team_id = p_team_id) end;
  due := case when d.entry_fee is null then null when d.entry_fee_per = 'team' then d.entry_fee
    when v_players > 0 then d.entry_fee * v_players end;
  select coalesce(sum(p.amount), 0) into paid from public.payments p where p.team_id = p_team_id and p.cancelled_at is null;
  waived := exists (select 1 from public.team_payment_waivers w where w.team_id = p_team_id and w.waived);
  remaining := case when waived or due is null then 0 else greatest(0, due - paid) end;
end;
$$;

-- Comment joindre une équipe : compte (notification si l'app la reçoit, et e-mail), e-mail de contact d'une équipe
-- sans compte, sinon rien (téléphone éventuel, pour l'organisation).
create function private.payment_reach(p_team_id uuid, out kind text, out user_id uuid, out email text, out push boolean, out phone text, out locale text)
language plpgsql stable set search_path = '' as $$
declare
  x public.teams;
  c public.team_contacts;
begin
  select * into x from public.teams where id = p_team_id;
  select * into c from public.team_contacts where team_id = p_team_id;
  phone := coalesce(c.phone, x.contact_phone);
  push := false;
  if x.registered_by is not null then
    kind := 'account';
    user_id := x.registered_by;
    select nullif(btrim(u.email), '') into email from auth.users u where u.id = x.registered_by;
    select coalesce(p.notify_push, true) and exists (select 1 from public.push_tokens t where t.user_id = x.registered_by), coalesce(p.locale, 'fr')
      into push, locale from public.profiles p where p.id = x.registered_by;
    push := coalesce(push, false);
    locale := coalesce(locale, 'fr');
    if email is null and not push then
      kind := 'none';
    end if;
  elsif c.email is not null then
    kind := 'guest';
    email := c.email;
    locale := c.locale;
  else
    kind := 'none';
    locale := 'fr';
  end if;
end;
$$;

-- ---------- Relancer une équipe -------------------------------------------------------------------------------

-- Relance une équipe si c'est possible ; renvoie { team_id, label, status, next_at, phone, push, email, ids }.
-- status : sent | not_found | not_due | opted_out | too_soon | no_contact | limit.
create function private.remind_team(t public.tournaments, p_team_id uuid, p_kind text, p_channel text, p_message text, p_user uuid, p_over_limit boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x public.teams;
  d public.draws;
  s record;
  r record;
  v_label text;
  v_last timestamptz;
  v_id uuid;
  v_delivery uuid;
  v_ids uuid[] := '{}';
  v_locale text;
  v_params jsonb;
  v_data jsonb;
begin
  select xx.* into x from public.teams xx join public.draws dd on dd.id = xx.draw_id where xx.id = p_team_id and dd.tournament_id = t.id;
  if x.id is null then
    return jsonb_build_object('team_id', p_team_id, 'status', 'not_found');
  end if;
  select * into d from public.draws where id = x.draw_id;
  v_label := private.team_label(x.id);
  select * into s from private.team_payment_state(x.id);
  if x.status <> 'confirmed' or d.entry_fee is null or s.remaining <= 0 then
    return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'not_due');
  end if;
  if exists (select 1 from public.payment_reminder_optouts o where o.team_id = x.id) then
    return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'opted_out');
  end if;
  select max(pr.created_at) into v_last from public.payment_reminders pr where pr.team_id = x.id;
  if v_last > now() - interval '24 hours' then
    return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'too_soon', 'next_at', v_last + interval '24 hours');
  end if;
  select * into r from private.payment_reach(x.id);
  if r.kind = 'none' or (r.email is null and (p_channel = 'email' or not r.push)) then
    return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'no_contact', 'phone', r.phone);
  end if;
  if p_over_limit then
    return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'limit');
  end if;

  insert into public.payment_reminders (tournament_id, team_id, team_label, draw_label, kind, channel, message, currency, due, paid, remaining,
    instructions, deadline, created_by, created_by_name)
  values (t.id, x.id, v_label, d.name, p_kind, p_channel, p_message, t.currency, s.due, s.paid, s.remaining,
    t.payment_instructions, t.payment_deadline, p_user, case when p_user is null then null else public.staff_name(t.id, p_user) end)
  returning id into v_id;

  v_locale := coalesce(r.locale, 'fr');
  v_data := jsonb_build_object('type', 'payment_reminder', 'slug', t.public_slug, 'tournamentId', t.id);
  if p_channel = 'push_email' and r.push then
    v_params := jsonb_build_object('tournament', t.name, 'team', v_label, 'amount', private.format_money(s.remaining, t.currency, v_locale),
      'date', case when t.payment_deadline is null then '' else private.format_day_month(t.payment_deadline, v_locale) end);
    insert into public.notification_deliveries (tournament_id, payment_reminder_id, team_id, user_id, label, channel, status, title, body, data, locale, push_tokens)
    values (t.id, v_id, x.id, r.user_id, v_label, 'push', 'pending',
      private.notification_text(v_locale, 'paymentTitle', v_params),
      private.notification_text(v_locale, case when t.payment_deadline is null then 'paymentBody' else 'paymentBodyDeadline' end, v_params),
      v_data, v_locale,
      (select array_agg(pt.token order by pt.updated_at desc) from public.push_tokens pt where pt.user_id = r.user_id))
    returning id into v_delivery;
    v_ids := v_ids || v_delivery;
  end if;
  if r.email is not null then
    insert into public.notification_deliveries (tournament_id, payment_reminder_id, team_id, user_id, label, channel, status, reason, data, locale, email_secret)
    values (t.id, v_id, x.id, r.user_id, v_label, 'email', 'pending', case when r.kind = 'guest' then 'no_account' end, v_data, v_locale, gen_random_uuid())
    returning id into v_delivery;
    v_ids := v_ids || v_delivery;
  end if;
  return jsonb_build_object('team_id', x.id, 'label', v_label, 'status', 'sent',
    'push', p_channel = 'push_email' and r.push, 'email', r.email is not null, 'ids', to_jsonb(v_ids));
end;
$$;

-- « Relancer » (site : plusieurs équipes ; app : une équipe) : organisateur et co-organisateurs.
-- p_channel : push_email | email ; p_message : null = texte par défaut dans la langue de chacun.
-- Renvoie { results: [...], sent: n }.
create function public.send_payment_reminders(p_tournament_id uuid, p_team_ids uuid[], p_channel text default 'push_email', p_message text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  t public.tournaments;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_used integer;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_ids uuid[] := '{}';
  v_sent integer := 0;
  v_team uuid;
begin
  perform private.require_payment_manager(p_tournament_id);
  -- Verrou du tournoi : deux envois simultanés ne relancent pas deux fois la même équipe.
  select * into t from public.tournaments where id = p_tournament_id for update;
  if p_channel is null or p_channel not in ('push_email', 'email') then
    raise exception 'Canal de relance inconnu.' using errcode = '23514';
  end if;
  if v_message is not null and char_length(v_message) > 1000 then
    raise exception 'Message de relance : 1000 caractères au plus.' using errcode = '23514';
  end if;
  if p_team_ids is null or cardinality(p_team_ids) = 0 or cardinality(p_team_ids) > 200 then
    raise exception 'Choisissez entre 1 et 200 équipes à relancer.' using errcode = '23514';
  end if;
  select count(*) into v_used from public.payment_reminders pr where pr.tournament_id = t.id and pr.created_at > now() - interval '1 hour';
  for v_team in select distinct u.id from unnest(p_team_ids) u (id) where u.id is not null loop
    v_result := private.remind_team(t, v_team, 'manual', p_channel, v_message, v_uid, v_used >= 200);
    if v_result ->> 'status' = 'sent' then
      v_used := v_used + 1;
      v_sent := v_sent + 1;
      v_ids := v_ids || array(select jsonb_array_elements_text(v_result -> 'ids')::uuid);
    end if;
    v_results := v_results || (v_result - 'ids');
  end loop;
  perform private.dispatch_deliveries(v_ids);
  return jsonb_build_object('results', v_results, 'sent', v_sent);
end;
$$;

-- ---------- Relances automatiques (pg_cron) ----------------------------------------------------------------------

-- Toutes les 15 minutes : à partir de 10:00 (heure du tournoi), une relance par étape choisie et par équipe, le jour
-- de l'étape (3 jours après la validation, 7 et 2 jours avant le tournoi, le jour même). Une étape tombée moins de
-- 24 h après une autre relance est sautée. Même limite par heure et par tournoi que les relances manuelles.
-- p_now : pour les tests seulement (la tâche planifiée appelle sans argument).
create function public.run_payment_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamp := p_now at time zone 'Africa/Dakar';
  v_today date := (p_now at time zone 'Africa/Dakar')::date;
  t public.tournaments;
  x record;
  v_used integer;
  v_result jsonb;
  v_ids uuid[] := '{}';
  v_count integer := 0;
begin
  if v_now::time < time '10:00' then
    return 0;
  end if;
  for t in
    select * from public.tournaments tt
    where tt.payment_auto_reminders <> '{}' and tt.status = 'published' and tt.ends_on >= v_today
    for update skip locked
  loop
    select count(*) into v_used from public.payment_reminders pr where pr.tournament_id = t.id and pr.created_at > p_now - interval '1 hour';
    for x in
      select te.id, st.kind
      from public.teams te
      join public.draws d on d.id = te.draw_id and d.tournament_id = t.id and d.entry_fee is not null
      cross join lateral (values
        ('after_confirmation', (te.confirmed_at at time zone 'Africa/Dakar')::date + 3),
        ('week_before', t.starts_on - 7),
        ('two_days_before', t.starts_on - 2),
        ('day_of', t.starts_on)) st (kind, day)
      where te.status = 'confirmed' and st.day = v_today and st.kind = any (t.payment_auto_reminders)
        and not exists (select 1 from public.payment_reminders pr where pr.team_id = te.id and pr.kind = st.kind)
        and not exists (select 1 from public.payment_reminders pr where pr.team_id = te.id and pr.created_at > p_now - interval '24 hours')
      order by te.id, st.kind
    loop
      v_result := private.remind_team(t, x.id, x.kind, 'push_email', null, null, v_used >= 200);
      if v_result ->> 'status' = 'sent' then
        v_used := v_used + 1;
        v_count := v_count + 1;
        v_ids := v_ids || array(select jsonb_array_elements_text(v_result -> 'ids')::uuid);
      end if;
    end loop;
  end loop;
  perform private.dispatch_deliveries(v_ids);
  return v_count;
end;
$$;

-- ---------- Lecture (écran Paiements, fiche équipe, réglages) -----------------------------------------------------

-- Réglages, joignabilité de chaque équipe confirmée d'un tableau payant (canal, téléphone pour l'organisation),
-- désinscription, validation, dernières relances (20 par équipe) avec l'état de leurs envois, prochaine relance
-- possible, relances de la dernière heure. Organisateur et co-organisateurs.
create function public.get_payment_reminders(p_tournament_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments;
begin
  perform private.require_payment_manager(p_tournament_id);
  select * into t from public.tournaments where id = p_tournament_id;
  perform public.process_notifications();
  return jsonb_build_object(
    'instructions', t.payment_instructions,
    'deadline', t.payment_deadline,
    'auto', to_jsonb(t.payment_auto_reminders),
    'hour_count', (select count(*) from public.payment_reminders pr where pr.tournament_id = t.id and pr.created_at > now() - interval '1 hour'),
    'hour_limit', 200,
    'teams', coalesce((
      select jsonb_object_agg(te.id, jsonb_build_object(
        'reach', r.kind,
        'push', r.push,
        'email', r.email,
        'phone', r.phone,
        'opted_out', exists (select 1 from public.payment_reminder_optouts o where o.team_id = te.id),
        'confirmed_at', te.confirmed_at,
        'next_at', (select max(pr.created_at) + interval '24 hours' from public.payment_reminders pr where pr.team_id = te.id having max(pr.created_at) > now() - interval '24 hours'),
        'history', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', pr.id, 'at', pr.created_at, 'kind', pr.kind, 'channel', pr.channel, 'by', pr.created_by_name, 'remaining', pr.remaining,
            'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('channel', nd.channel, 'status', nd.status, 'error', nd.error) order by nd.channel desc), '[]'::jsonb)
                           from public.notification_deliveries nd where nd.payment_reminder_id = pr.id)
          ) order by pr.created_at desc), '[]'::jsonb)
          from (select * from public.payment_reminders p2 where p2.team_id = te.id order by p2.created_at desc limit 20) pr)
      ))
      from public.teams te
      join public.draws d on d.id = te.draw_id and d.tournament_id = t.id and d.entry_fee is not null
      cross join lateral private.payment_reach(te.id) r
      where te.status = 'confirmed'), '{}'::jsonb)
  );
end;
$$;

-- « Tarifs et relances » : comment payer (500 caractères), date limite, relances automatiques.
create function public.set_payment_reminder_settings(p_tournament_id uuid, p_instructions text, p_deadline date, p_auto text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_text text := nullif(btrim(coalesce(p_instructions, '')), '');
begin
  perform private.require_payment_manager(p_tournament_id);
  if v_text is not null and char_length(v_text) > 500 then
    raise exception 'Comment payer : 500 caractères au plus.' using errcode = '23514';
  end if;
  if p_deadline is not null and (p_deadline < date '2000-01-01' or p_deadline > date '2100-01-01') then
    raise exception 'Date limite de paiement invalide.' using errcode = '23514';
  end if;
  if not coalesce(p_auto, '{}') <@ array['after_confirmation', 'week_before', 'two_days_before', 'day_of']::text[] then
    raise exception 'Relance automatique inconnue.' using errcode = '23514';
  end if;
  update public.tournaments set
    payment_instructions = v_text,
    payment_deadline = p_deadline,
    payment_auto_reminders = (select coalesce(array_agg(distinct a order by a), '{}') from unnest(coalesce(p_auto, '{}')) a)
  where id = p_tournament_id;
end;
$$;

-- ---------- Envoi : e-mails des relances vers leur propre route ---------------------------------------------------

-- E-mails en attente d'un lot : une requête au site par route (appels et annonces / relances), avec les jetons.
create or replace function private.dispatch_emails(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_site text;
  v_request bigint;
  g record;
begin
  select nullif(btrim(c.value), '') into v_site from private.app_config c where c.key = 'site_url';
  for g in
    select (d.payment_reminder_id is not null) as reminder, array_agg(d.email_secret) as secrets
    from public.notification_deliveries d
    where d.id = any (p_ids) and d.channel = 'email' and d.status = 'pending' and d.email_secret is not null
    group by 1
  loop
    if v_site is null then
      update public.notification_deliveries set status = 'failed', error = 'email_unavailable', email_secret = null, updated_at = now()
      where email_secret = any (g.secrets);
      continue;
    end if;
    v_request := net.http_post(
      url := rtrim(v_site, '/') || case when g.reminder then '/api/relances/emails' else '/api/appels/emails' end,
      body := jsonb_build_object('secrets', to_jsonb(g.secrets)),
      params := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 20000
    );
    update public.notification_deliveries set email_request = v_request, updated_at = now() where email_secret = any (g.secrets);
  end loop;
end;
$$;

-- Notification refusée : e-mail de secours si possible, sinon échec. Une relance a déjà son propre e-mail : échec.
create or replace function private.push_failed(p_id uuid, p_error text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  d public.notification_deliveries;
  v_fallback boolean;
  v_email boolean;
  v_address text;
begin
  select * into d from public.notification_deliveries where id = p_id;
  if d.payment_reminder_id is not null then
    update public.notification_deliveries set status = 'failed', error = p_error, updated_at = now() where id = p_id;
    return false;
  end if;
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

-- Appels et annonces : inchangé, mais jamais les jetons d'une relance (qui ont leur route et leur contenu).
create or replace function public.take_notification_emails(p_secrets uuid[]) returns jsonb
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
      and d.payment_reminder_id is null
    returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'secret', x.email_secret, 'email', u.email, 'locale', x.locale, 'title', x.title, 'body', x.body,
    'kind', x.data ->> 'type', 'slug', t.public_slug, 'match_id', x.data ->> 'matchId', 'tournament', t.name, 'reason', x.reason,
    'sponsors', private.email_sponsors(t.id)
  )), '[]'::jsonb) into v
  from taken x join auth.users u on u.id = x.user_id join public.tournaments t on t.id = x.tournament_id;
  return v;
end;
$$;

-- Le site (`/api/relances/emails`) échange les jetons contre l'adresse (compte, sinon contact de l'équipe), la
-- langue et le contenu de la relance, une seule fois, dans l'heure. Un lien de désinscription tout neuf est créé
-- (seule son empreinte est gardée). Clé publique : le jeton est l'autorisation.
create function public.take_payment_reminder_emails(p_secrets uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '[]'::jsonb;
  x record;
  v_token text;
  v_taken uuid[] := '{}';
  v_item jsonb;
begin
  if p_secrets is null or cardinality(p_secrets) = 0 or cardinality(p_secrets) > 500 then
    return v;
  end if;
  for x in
    update public.notification_deliveries d set status = 'sending', updated_at = now()
    where d.email_secret = any (p_secrets) and d.channel = 'email' and d.status = 'pending' and d.created_at > now() - interval '1 hour'
      and d.payment_reminder_id is not null
    returning d.*
  loop
    v_taken := v_taken || x.id;
    v_token := public.random_token();
    update public.payment_reminders set unsubscribe_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex') where id = x.payment_reminder_id;
    v_item := null;
    select jsonb_build_object(
      'secret', x.email_secret,
      'email', coalesce(u.email, c.email),
      'locale', coalesce(pf.locale, c.locale, x.locale, 'fr'),
      'tournament', t.name, 'slug', t.public_slug, 'starts_on', t.starts_on,
      'team', pr.team_label, 'draw', pr.draw_label, 'kind', pr.kind, 'message', pr.message,
      'currency', pr.currency, 'due', pr.due, 'paid', pr.paid, 'remaining', pr.remaining,
      'instructions', pr.instructions, 'deadline', pr.deadline,
      'sponsors', private.email_sponsors(t.id),
      'unsubscribe_token', v_token
    ) into v_item
    from public.payment_reminders pr
    join public.tournaments t on t.id = pr.tournament_id
    left join auth.users u on u.id = x.user_id
    left join public.profiles pf on pf.id = x.user_id
    left join public.team_contacts c on c.team_id = x.team_id and x.user_id is null
    where pr.id = x.payment_reminder_id and coalesce(u.email, c.email) is not null;
    if v_item is not null then
      v := v || v_item;
    end if;
  end loop;
  -- Adresse disparue entre-temps (compte supprimé…) : échec.
  update public.notification_deliveries d set status = 'failed', error = 'email_failed', email_secret = null, updated_at = now()
  where d.id = any (v_taken) and d.status = 'sending'
    and not exists (select 1 from jsonb_array_elements(v) e where e ->> 'secret' = d.email_secret::text);
  return v;
end;
$$;

-- ---------- « Ne plus recevoir les relances » (sans compte, par le lien de l'e-mail) -----------------------------

create function private.payment_reminder_by_token(p_token text) returns public.payment_reminders
language sql stable security definer set search_path = '' as $$
  select * from public.payment_reminders
  where p_token ~ '^[0-9a-f]{64}$' and unsubscribe_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Page du lien : { found, tournament, team, opted_out }. Ouvrir la page ne change rien.
create function public.get_payment_reminder_optout(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  pr public.payment_reminders;
begin
  pr := private.payment_reminder_by_token(p_token);
  if pr.id is null or pr.team_id is null then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object('found', true,
    'tournament', (select t.name from public.tournaments t where t.id = pr.tournament_id),
    'team', private.team_label(pr.team_id),
    'opted_out', exists (select 1 from public.payment_reminder_optouts o where o.team_id = pr.team_id));
end;
$$;

-- « Ne plus recevoir les relances » : plus aucune relance (manuelle ou automatique) pour cette équipe et ce tournoi.
-- status : done | unknown.
create function public.optout_payment_reminders(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pr public.payment_reminders;
begin
  pr := private.payment_reminder_by_token(p_token);
  if pr.id is null or pr.team_id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  insert into public.payment_reminder_optouts (team_id, tournament_id) values (pr.team_id, pr.tournament_id)
  on conflict (team_id) do nothing;
  return jsonb_build_object('status', 'done');
end;
$$;

-- ---------- « Comment payer » sur la page d'inscription et dans les e-mails d'inscription -------------------------

create or replace function public.get_entry_fees(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'currency', t.currency,
    'fees', coalesce(
      (select jsonb_object_agg(d.id::text, jsonb_build_object('amount', d.entry_fee, 'per', d.entry_fee_per))
       from public.draws d where d.tournament_id = t.id and d.entry_fee is not null),
      '{}'::jsonb)
  ) || jsonb_strip_nulls(jsonb_build_object('instructions', t.payment_instructions, 'deadline', t.payment_deadline))
  from public.tournaments t
  where t.public_slug = p_slug and t.status = 'published';
$$;

create or replace function public.team_mail_summary(p_team_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'team_id', x.id,
    'team', coalesce(nullif(x.name, ''), (select string_agg(p.full_name, ' / ' order by p.slot) from public.team_players p where p.team_id = x.id)),
    'team_name', x.name,
    'players', (select coalesce(jsonb_agg(p.full_name order by p.slot), '[]'::jsonb) from public.team_players p where p.team_id = x.id),
    'status', x.status,
    'draw_id', d.id, 'draw', d.name, 'kind', d.kind,
    'tournament', t.name, 'public_slug', t.public_slug, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'city', t.city,
    'entry_fee', d.entry_fee, 'entry_fee_per', d.entry_fee_per, 'currency', t.currency,
    'payment_instructions', case when d.entry_fee is not null then t.payment_instructions end,
    'payment_deadline', case when d.entry_fee is not null then t.payment_deadline end
  )
  from public.teams x
  join public.draws d on d.id = x.draw_id
  join public.tournaments t on t.id = d.tournament_id
  where x.id = p_team_id;
$$;
revoke execute on function public.team_mail_summary(uuid) from public, anon, authenticated;

-- ---------- Duplication : réglages recopiés (date limite décalée comme le tournoi, oubliée si déjà passée) ----------

create or replace function public.duplicate_tournament(p_source_id uuid, p_name text, p_starts_on date, p_copy_teams boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  s public.tournaments;
  v_shift integer;
  v_id uuid := gen_random_uuid();
  v_draw public.draws;
  v_new_draw uuid;
  v_map jsonb := '{}'::jsonb;
  v_team public.teams;
  v_new_team uuid;
  v_settings jsonb;
  v_sponsors jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour créer un tournoi.' using errcode = '42501';
  end if;
  select * into s from public.tournaments where id = p_source_id;
  if not found or not public.is_tournament_member(s.id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas dupliquer ce tournoi.' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 3 and 80 then
    raise exception 'Nom du tournoi : 3 à 80 caractères.' using errcode = '23514';
  end if;
  if p_starts_on is null then
    raise exception 'Choisissez la date de début du nouveau tournoi.' using errcode = '23514';
  end if;
  v_shift := p_starts_on - s.starts_on;

  -- Toutes les colonnes du tournoi (options et réglages compris), sauf l'identité, le statut et l'adresse.
  insert into public.tournaments
  select (jsonb_populate_record(null::public.tournaments, to_jsonb(s) || jsonb_build_object(
    'id', v_id,
    'owner_id', v_uid,
    'name', btrim(p_name),
    'starts_on', s.starts_on + v_shift,
    'ends_on', s.ends_on + v_shift,
    -- Date limite décalée comme le tournoi ; oubliée si elle serait déjà passée.
    'payment_deadline', case when s.payment_deadline + v_shift >= current_date then s.payment_deadline + v_shift end,
    'status', 'draft',
    'public_slug', substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    'created_at', now(),
    'updated_at', now()
  ))).*;

  insert into public.tournament_days (tournament_id, day, first_match_at, last_match_at)
  select v_id, x.day + v_shift, x.first_match_at, x.last_match_at
  from public.tournament_days x where x.tournament_id = s.id;

  -- Sponsors (nom, lien, ordre, principal) ; logos recopiés ensuite par l'app (copie du fichier + set_sponsor_logo).
  select coalesce(jsonb_object_agg(x.id::text, gen_random_uuid()::text), '{}'::jsonb) into v_sponsors
  from public.tournament_sponsors x where x.tournament_id = s.id;
  insert into public.tournament_sponsors (id, tournament_id, name, url, position, is_main)
  select (v_sponsors ->> x.id::text)::uuid, v_id, x.name, x.url, x.position, x.is_main
  from public.tournament_sponsors x where x.tournament_id = s.id;

  insert into public.courts
  select (jsonb_populate_record(null::public.courts, to_jsonb(c) || jsonb_build_object(
    'id', gen_random_uuid(), 'tournament_id', v_id, 'created_at', now(),
    'sponsor_id', v_sponsors -> (c.sponsor_id::text)))).*
  from public.courts c where c.tournament_id = s.id;

  for v_draw in select * from public.draws where tournament_id = s.id order by created_at, id loop
    v_new_draw := gen_random_uuid();
    v_map := v_map || jsonb_build_object(v_draw.id::text, v_new_draw::text);
    -- Toutes les colonnes du tableau (formats, qualifiés, consolante, durée, visibilité, prix, options…).
    insert into public.draws
    select (jsonb_populate_record(null::public.draws, to_jsonb(v_draw) || jsonb_build_object(
      'id', v_new_draw,
      'tournament_id', v_id,
      'starts_on', v_draw.starts_on + v_shift,
      'ends_on', v_draw.ends_on + v_shift,
      'registration_closes_at', v_draw.registration_closes_at + make_interval(days => v_shift),
      'created_at', now(),
      'updated_at', now()
    ))).*;
    insert into public.draw_phase_formats
    select (jsonb_populate_record(null::public.draw_phase_formats, to_jsonb(f) || jsonb_build_object('draw_id', v_new_draw))).*
    from public.draw_phase_formats f where f.draw_id = v_draw.id;

    if coalesce(p_copy_teams, false) then
      for v_team in select * from public.teams where draw_id = v_draw.id and status = 'confirmed' order by position loop
        insert into public.teams (draw_id, position, name, seed, status)
        values (v_new_draw, v_team.position, v_team.name, v_team.seed, 'confirmed')
        returning id into v_new_team;
        insert into public.team_players (team_id, slot, full_name, seed)
        select v_new_team, p.slot, p.full_name, p.seed from public.team_players p where p.team_id = v_team.id;
      end loop;
    end if;
  end loop;

  -- Réglages qui citent des tableaux : nouveaux identifiants. Pronostics désactivés.
  select coalesce(t.display_settings, '{}'::jsonb) into v_settings from public.tournaments t where t.id = v_id;
  if jsonb_typeof(v_settings -> 'standingsDrawIds') = 'array' then
    v_settings := jsonb_set(v_settings, '{standingsDrawIds}', (
      select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
      from jsonb_array_elements(v_settings -> 'standingsDrawIds') x where v_map ? (x #>> '{}')));
  end if;
  update public.tournaments t set
    display_settings = v_settings,
    predictions = coalesce(s.predictions, '{}'::jsonb) || jsonb_build_object(
      'enabled', false,
      'drawIds', (
        select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
        from jsonb_array_elements(case when jsonb_typeof(s.predictions -> 'drawIds') = 'array' then s.predictions -> 'drawIds' else '[]'::jsonb end) x
        where v_map ? (x #>> '{}')))
  where t.id = v_id;

  return v_id;
end;
$$;

-- ---------- Droits ---------------------------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.run_payment_reminders(timestamptz) from public, anon, authenticated;
revoke execute on function public.send_payment_reminders(uuid, uuid[], text, text) from public, anon;
revoke execute on function public.get_payment_reminders(uuid) from public, anon;
revoke execute on function public.set_payment_reminder_settings(uuid, text, date, text[]) from public, anon;
grant execute on function public.send_payment_reminders(uuid, uuid[], text, text) to authenticated;
grant execute on function public.get_payment_reminders(uuid) to authenticated;
grant execute on function public.set_payment_reminder_settings(uuid, text, date, text[]) to authenticated;
-- Échange des jetons et désinscription : sans compte (le jeton est l'autorisation).
revoke execute on function public.take_payment_reminder_emails(uuid[]) from public;
revoke execute on function public.get_payment_reminder_optout(text) from public;
revoke execute on function public.optout_payment_reminders(text) from public;
grant execute on function public.take_payment_reminder_emails(uuid[]) to anon, authenticated;
grant execute on function public.get_payment_reminder_optout(text) to anon, authenticated;
grant execute on function public.optout_payment_reminders(text) to anon, authenticated;
revoke execute on function public.take_notification_emails(uuid[]) from public;
grant execute on function public.take_notification_emails(uuid[]) to anon, authenticated;
revoke execute on function public.get_entry_fees(text) from public;
grant execute on function public.get_entry_fees(text) to anon, authenticated;

-- ---------- Tâche planifiée (si pg_cron est installé : projet hébergé) -------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('relances-paiement', '*/15 * * * *', 'select public.run_payment_reminders()');
  end if;
end;
$$;
