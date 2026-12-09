-- =============================================================================
-- Reçu de paiement par e-mail (maquettes Recu-Encaisser et Recu-Email).
--
--   tournaments.payment_receipts_default : case « Envoyer un reçu par e-mail » cochée par défaut dans Encaisser
--                                          (réglage de « Tarifs et relances », oui par défaut).
--   payments.receipt_number              : numéro de reçu unique et séquentiel par tournoi (« OPL-0007 »), attribué
--                                          par la base à l'enregistrement du paiement, jamais modifié (un paiement
--                                          annulé garde le sien : la suite reste sans trou).
--   private.receipt_counters             : compteur et préfixe (3 lettres tirées du nom du tournoi à son premier
--                                          paiement, gardées ensuite) ; jamais recopiés par la duplication.
--   payment_receipts                     : reçus envoyés (à l'encaissement ou « Renvoyer le reçu ») ; aucune adresse
--                                          n'y est gardée.
--   notification_deliveries.payment_receipt_id : l'e-mail d'un reçu (jamais de notification).
--
-- Destinataire : e-mail du compte qui a inscrit l'équipe, sinon e-mail de contact (`team_contacts`) ; sinon pas de
-- reçu. Langue : celle du compte, sinon celle de la page d'inscription (comme les relances).
-- Envoi : le mécanisme des relances. La base envoie des jetons à usage unique (1 h) par pg_net à une route à part du
-- site, `<site>/api/recus/emails`, qui les échange (`take_payment_receipt_emails`) contre l'adresse et le contenu du
-- reçu. Tant que cette route n'est pas déployée, le site répond 404 et les e-mails sont marqués « le service
-- d'e-mail n'a pas répondu » (`process_notifications`) : le paiement, lui, est bien enregistré.
--
-- Garde-fous : organisateur et co-organisateurs seulement (`require_payment_manager`) ; jamais pour un paiement
-- annulé ou remboursé ; 3 reçus par paiement et par 24 h ; 200 reçus par heure et par tournoi.
-- Conservation : texte et jeton de l'envoi effacés au bout d'un jour (`purge_notifications`) ; historique des
-- reçus supprimé avec le tournoi, ou 1 an après sa fin (`retention_nightly`), comme les relances.
-- =============================================================================

-- ---------- Réglage du tournoi ------------------------------------------------------------------------------------

alter table public.tournaments add column payment_receipts_default boolean not null default true;
comment on column public.tournaments.payment_receipts_default is
  'Encaisser : case « Envoyer un reçu par e-mail » cochée par défaut (Tarifs et relances).';

-- ---------- Numéros de reçu ---------------------------------------------------------------------------------------

create table private.receipt_counters (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  prefix text not null,
  last_number integer not null default 0
);
revoke all on private.receipt_counters from public, anon, authenticated;

-- Préfixe court tiré du nom : initiales des mots qui comptent (« Open de padel du Lac » → OPL), complétées par
-- les lettres suivantes si le nom a moins de trois mots (« Masters » → MAS) ; « REC » sans lettre utilisable.
create function private.receipt_prefix(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_words text[];
  v_initials text := '';
  v_rest text := '';
  w text;
begin
  select coalesce(array_agg(x.w order by x.i), '{}') into v_words
  from regexp_split_to_table(
    translate(upper(coalesce(p_name, '')), 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝŸĄĆĘŁŃŚŹŻŒ', 'AAAAAAACEEEEIIIINOOOOOOUUUUYYACELNSZZO'),
    '[^A-Z0-9]+') with ordinality x (w, i)
  where x.w ~ '[A-Z]' and x.w not in ('A', 'AU', 'AUX', 'D', 'DE', 'DEL', 'DEN', 'DER', 'DES', 'DIE', 'DAS', 'DO', 'DU', 'EL',
    'EN', 'ET', 'I', 'L', 'LA', 'LAS', 'LE', 'LES', 'LOS', 'NA', 'OF', 'THE', 'AND', 'UND', 'VAN', 'VON', 'HET', 'EEN', 'W', 'Y', 'Z');
  foreach w in array v_words loop
    w := regexp_replace(w, '[^A-Z]', '', 'g');
    v_initials := v_initials || left(w, 1);
    v_rest := v_rest || substr(w, 2);
  end loop;
  if v_initials = '' then
    return 'REC';
  end if;
  return left(v_initials || v_rest, 3);
end;
$$;

-- Prochain numéro du tournoi (verrou sur la ligne du compteur : deux paiements simultanés ont deux numéros).
create function private.next_receipt_number(p_tournament_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text;
  v_number integer;
begin
  insert into private.receipt_counters as c (tournament_id, prefix, last_number)
  values (p_tournament_id, private.receipt_prefix((select t.name from public.tournaments t where t.id = p_tournament_id)), 1)
  on conflict (tournament_id) do update set last_number = c.last_number + 1
  returning c.prefix, c.last_number into v_prefix, v_number;
  return v_prefix || '-' || case when v_number < 10000 then lpad(v_number::text, 4, '0') else v_number::text end;
end;
$$;

alter table public.payments add column receipt_number text;
comment on column public.payments.receipt_number is 'Numéro de reçu (« OPL-0007 »), unique et séquentiel par tournoi, attribué par la base.';

-- Paiements déjà enregistrés : numérotés dans l'ordre de leur saisie.
do $$
declare
  p record;
begin
  for p in select id, tournament_id from public.payments order by tournament_id, created_at, id loop
    update public.payments set receipt_number = private.next_receipt_number(p.tournament_id) where id = p.id;
  end loop;
end;
$$;

-- Numéro posé à l'enregistrement, jamais modifié ensuite.
create function public.payments_set_receipt_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.receipt_number := private.next_receipt_number(new.tournament_id);
  else
    new.receipt_number := old.receipt_number;
  end if;
  return new;
end;
$$;
revoke execute on function public.payments_set_receipt_number() from public, anon, authenticated;
create trigger payments_set_receipt_number before insert or update of receipt_number on public.payments
  for each row execute function public.payments_set_receipt_number();

alter table public.payments alter column receipt_number set not null;
create unique index payments_receipt_number_idx on public.payments (tournament_id, receipt_number);

-- ---------- Reçus envoyés ------------------------------------------------------------------------------------------

create table public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  payment_id uuid not null references public.payments (id) on delete cascade,
  -- null : équipe supprimée depuis.
  team_id uuid references public.teams (id) on delete set null,
  receipt_number text not null,
  -- auto : case cochée à l'encaissement ; resend : « Renvoyer le reçu ».
  kind text not null constraint payment_receipts_kind_check check (kind in ('auto', 'resend')),
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index payment_receipts_payment_idx on public.payment_receipts (payment_id, created_at desc);
create index payment_receipts_tournament_idx on public.payment_receipts (tournament_id, created_at desc);
create index payment_receipts_team_idx on public.payment_receipts (team_id) where team_id is not null;
create index payment_receipts_created_by_idx on public.payment_receipts (created_by) where created_by is not null;
comment on table public.payment_receipts is
  'Reçus de paiement envoyés par e-mail (sans adresse). Aucun accès direct : get_payment_reminders, resend_payment_receipt.';
alter table public.payment_receipts enable row level security;
revoke all on public.payment_receipts from public, anon, authenticated;

alter table public.notification_deliveries
  add column payment_receipt_id uuid references public.payment_receipts (id) on delete cascade;
alter table public.notification_deliveries drop constraint notification_deliveries_source_check;
alter table public.notification_deliveries add constraint notification_deliveries_source_check
  check (num_nonnulls(call_id, announcement_id, payment_reminder_id, payment_receipt_id) = 1);
create index notification_deliveries_payment_receipt_idx on public.notification_deliveries (payment_receipt_id) where payment_receipt_id is not null;

-- ---------- Destinataire ------------------------------------------------------------------------------------------

-- E-mail du compte qui a inscrit l'équipe, sinon e-mail de contact (équipe sans compte) ; langue du compte, sinon
-- celle de la page d'inscription. source : account | contact (email null : pas de reçu possible).
create function private.receipt_recipient(p_team_id uuid, out email text, out locale text, out user_id uuid, out source text)
language plpgsql stable security definer set search_path = '' as $$
declare
  x public.teams;
begin
  select * into x from public.teams where id = p_team_id;
  if x.id is null then
    return;
  end if;
  if x.registered_by is not null then
    select nullif(btrim(u.email), '') into email from auth.users u where u.id = x.registered_by;
    if email is not null then
      user_id := x.registered_by;
      source := 'account';
      select coalesce(p.locale, 'fr') into locale from public.profiles p where p.id = x.registered_by;
      locale := coalesce(locale, 'fr');
      return;
    end if;
  end if;
  select nullif(btrim(c.email), ''), coalesce(c.locale, 'fr') into email, locale from public.team_contacts c where c.team_id = p_team_id;
  if email is not null then
    source := 'contact';
  else
    locale := null;
  end if;
end;
$$;

-- ---------- Envoyer un reçu ---------------------------------------------------------------------------------------

-- Prépare l'e-mail du reçu d'un paiement (envoyé ensuite par dispatch_deliveries).
-- Renvoie { status, number, email, next_at, ids } ; status : sent | not_found | cancelled | no_email | limit.
create function private.send_payment_receipt(p_payment_id uuid, p_kind text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  r record;
  v_recent timestamptz[];
  v_id uuid;
  v_delivery uuid;
begin
  select * into p from public.payments where id = p_payment_id for update;
  if p.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if p.cancelled_at is not null then
    return jsonb_build_object('status', 'cancelled', 'number', p.receipt_number);
  end if;
  select * into r from private.receipt_recipient(p.team_id);
  if p.team_id is null or r.email is null then
    return jsonb_build_object('status', 'no_email', 'number', p.receipt_number);
  end if;
  select array_agg(pr.created_at order by pr.created_at) into v_recent
  from public.payment_receipts pr where pr.payment_id = p.id and pr.created_at > now() - interval '24 hours';
  if coalesce(cardinality(v_recent), 0) >= 3 then
    return jsonb_build_object('status', 'limit', 'number', p.receipt_number, 'next_at', v_recent[cardinality(v_recent) - 2] + interval '24 hours');
  end if;
  if (select count(*) from public.payment_receipts pr where pr.tournament_id = p.tournament_id and pr.created_at > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('status', 'limit', 'number', p.receipt_number);
  end if;
  insert into public.payment_receipts (tournament_id, payment_id, team_id, receipt_number, kind, created_by, created_by_name)
  values (p.tournament_id, p.id, p.team_id, p.receipt_number, p_kind, p_user,
    case when p_user is null then null else public.staff_name(p.tournament_id, p_user) end)
  returning id into v_id;
  insert into public.notification_deliveries (tournament_id, payment_receipt_id, team_id, user_id, label, channel, status, reason, data, locale, email_secret)
  values (p.tournament_id, v_id, p.team_id, r.user_id, private.team_label(p.team_id), 'email', 'pending',
    case when r.source = 'contact' then 'no_account' end,
    jsonb_build_object('type', 'payment_receipt', 'paymentId', p.id), r.locale, gen_random_uuid())
  returning id into v_delivery;
  return jsonb_build_object('status', 'sent', 'number', p.receipt_number, 'email', r.email, 'ids', jsonb_build_array(v_delivery));
end;
$$;

-- Enregistre un paiement ; p_send_receipt : envoie aussi le reçu par e-mail (si l'équipe a une adresse). Les apps
-- d'avant les reçus appellent sans p_send_receipt : rien ne change pour elles.
drop function public.record_payment(uuid, numeric, text, date, text);
create function public.record_payment(p_team_id uuid, p_amount numeric, p_method text, p_paid_on date default null, p_note text default null,
  p_send_receipt boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams;
  v_draw public.draws;
  v_id uuid;
  v_receipt jsonb;
begin
  select * into v_team from public.teams where id = p_team_id;
  select * into v_draw from public.draws where id = v_team.draw_id;
  perform private.require_payment_manager(v_draw.tournament_id);
  perform private.check_payment_input(v_draw.tournament_id, p_amount, p_method, coalesce(p_paid_on, current_date), p_note);
  insert into public.payments (tournament_id, team_id, draw_id, team_label, draw_label, amount, method, paid_on, note, created_by, created_by_name)
  values (
    v_draw.tournament_id, v_team.id, v_draw.id, private.team_label(v_team.id), v_draw.name, p_amount, p_method,
    coalesce(p_paid_on, current_date), nullif(btrim(p_note), ''), auth.uid(), public.staff_name(v_draw.tournament_id, auth.uid())
  )
  returning id into v_id;
  if coalesce(p_send_receipt, false) then
    v_receipt := private.send_payment_receipt(v_id, 'auto', auth.uid());
    if v_receipt ->> 'status' = 'sent' then
      perform private.dispatch_deliveries(array(select jsonb_array_elements_text(v_receipt -> 'ids')::uuid));
    end if;
  end if;
  return v_id;
end;
$$;

-- « Renvoyer le reçu » : organisateur et co-organisateurs ; 3 par paiement et par 24 h.
-- Renvoie { status, number, email, next_at } (status : sent | cancelled | no_email | limit).
create function public.resend_payment_receipt(p_payment_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
  v_result jsonb;
begin
  select p.tournament_id into v_tournament from public.payments p where p.id = p_payment_id;
  perform private.require_payment_manager(v_tournament);
  v_result := private.send_payment_receipt(p_payment_id, 'resend', auth.uid());
  if v_result ->> 'status' = 'sent' then
    perform private.dispatch_deliveries(array(select jsonb_array_elements_text(v_result -> 'ids')::uuid));
  end if;
  return v_result - 'ids';
end;
$$;

-- « Tarifs et relances » : case du reçu cochée par défaut (ou non) dans Encaisser.
create function public.set_payment_receipt_settings(p_tournament_id uuid, p_default boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_payment_manager(p_tournament_id);
  update public.tournaments set payment_receipts_default = coalesce(p_default, true) where id = p_tournament_id;
end;
$$;

-- ---------- Lecture (Encaisser, historique de l'équipe) -----------------------------------------------------------

-- Réglage, destinataire de chaque équipe qui a une adresse, reçus envoyés de chaque paiement (état de l'envoi).
create function private.payment_receipts_data(p_tournament_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'default', t.payment_receipts_default,
    'day_limit', 3,
    'recipients', coalesce((
      select jsonb_object_agg(te.id, jsonb_build_object('email', r.email, 'source', r.source))
      from public.teams te
      join public.draws d on d.id = te.draw_id and d.tournament_id = t.id
      cross join lateral private.receipt_recipient(te.id) r
      where r.email is not null), '{}'::jsonb),
    'payments', coalesce((
      select jsonb_object_agg(x.payment_id, x.sends)
      from (
        select pr.payment_id, jsonb_agg(jsonb_build_object(
          'id', pr.id, 'at', pr.created_at, 'kind', pr.kind, 'number', pr.receipt_number, 'by', pr.created_by_name,
          'status', nd.status, 'error', nd.error) order by pr.created_at desc) as sends
        from public.payment_receipts pr
        left join public.notification_deliveries nd on nd.payment_receipt_id = pr.id
        where pr.tournament_id = t.id
        group by pr.payment_id) x), '{}'::jsonb)
  )
  from public.tournaments t where t.id = p_tournament_id;
$$;

-- get_payment_reminders : inchangée, plus « receipts » (private.payment_receipts_data).
create or replace function public.get_payment_reminders(p_tournament_id uuid) returns jsonb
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
    'receipts', private.payment_receipts_data(t.id),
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

-- ---------- Envoi : e-mails des reçus vers leur propre route ------------------------------------------------------

-- E-mails en attente d'un lot : une requête au site par route (appels et annonces / relances / reçus).
create or replace function private.dispatch_emails(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_site text;
  v_request bigint;
  g record;
begin
  select nullif(btrim(c.value), '') into v_site from private.app_config c where c.key = 'site_url';
  for g in
    select case when d.payment_receipt_id is not null then '/api/recus/emails'
                when d.payment_reminder_id is not null then '/api/relances/emails'
                else '/api/appels/emails' end as route,
           array_agg(d.email_secret) as secrets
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
      url := rtrim(v_site, '/') || g.route,
      body := jsonb_build_object('secrets', to_jsonb(g.secrets)),
      params := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 20000
    );
    update public.notification_deliveries set email_request = v_request, updated_at = now() where email_secret = any (g.secrets);
  end loop;
end;
$$;

-- Appels et annonces : inchangé, mais jamais les jetons d'une relance ni d'un reçu.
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
      and d.payment_reminder_id is null and d.payment_receipt_id is null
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

-- Le site (`/api/recus/emails`) échange les jetons contre l'adresse (compte, sinon contact de l'équipe), la langue
-- et le contenu du reçu, une seule fois, dans l'heure. Total réglé et reste : jusqu'à ce paiement compris (un reçu
-- renvoyé plus tard dit la même chose). Paiement annulé entre-temps : rien n'est envoyé. Clé publique : le jeton
-- est l'autorisation.
create function public.take_payment_receipt_emails(p_secrets uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '[]'::jsonb;
  x record;
  p public.payments;
  t public.tournaments;
  r record;
  s record;
  v_taken uuid[] := '{}';
  v_cancelled uuid[] := '{}';
  v_paid numeric;
begin
  if p_secrets is null or cardinality(p_secrets) = 0 or cardinality(p_secrets) > 500 then
    return v;
  end if;
  for x in
    update public.notification_deliveries d set status = 'sending', updated_at = now()
    where d.email_secret = any (p_secrets) and d.channel = 'email' and d.status = 'pending' and d.created_at > now() - interval '1 hour'
      and d.payment_receipt_id is not null
    returning d.*
  loop
    v_taken := v_taken || x.id;
    select pp.* into p from public.payments pp join public.payment_receipts pr on pr.payment_id = pp.id where pr.id = x.payment_receipt_id;
    if p.cancelled_at is not null then
      v_cancelled := v_cancelled || x.id;
      continue;
    end if;
    if p.team_id is null then
      continue;
    end if;
    select * into r from private.receipt_recipient(p.team_id);
    if r.email is null then
      continue;
    end if;
    select * into t from public.tournaments where id = p.tournament_id;
    select * into s from private.team_payment_state(p.team_id);
    select coalesce(sum(q.amount), 0) into v_paid from public.payments q
    where q.team_id = p.team_id and q.cancelled_at is null and (q.created_at, q.id) <= (p.created_at, p.id);
    v := v || jsonb_build_object(
      'secret', x.email_secret,
      'email', r.email,
      'locale', coalesce(r.locale, x.locale, 'fr'),
      'number', p.receipt_number,
      'tournament', t.name, 'slug', t.public_slug, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'venue', t.venue, 'city', t.city,
      'team', private.team_label(p.team_id), 'draw', p.draw_label,
      'players', (select coalesce(jsonb_agg(tp.full_name order by tp.slot), '[]'::jsonb) from public.team_players tp where tp.team_id = p.team_id),
      'amount', p.amount, 'method', p.method, 'paid_on', p.paid_on, 'collected_by', p.created_by_name,
      'currency', t.currency, 'due', s.due, 'waived', s.waived, 'paid_total', v_paid,
      'sponsors', private.email_sponsors(t.id)
    );
  end loop;
  -- Paiement annulé entre-temps : pas de reçu.
  update public.notification_deliveries set status = 'skipped', error = 'payment_cancelled', email_secret = null, updated_at = now()
  where id = any (v_cancelled);
  -- Adresse disparue entre-temps (compte supprimé, équipe supprimée…) : échec.
  update public.notification_deliveries d set status = 'failed', error = 'email_failed', email_secret = null, updated_at = now()
  where d.id = any (v_taken) and d.status = 'sending'
    and not exists (select 1 from jsonb_array_elements(v) e where e ->> 'secret' = d.email_secret::text);
  return v;
end;
$$;

-- ---------- Conservation : historique des reçus 1 an après la fin du tournoi (comme les relances) ------------------

-- retention_nightly : inchangée, plus l'étape « 5 ter ».
create or replace function public.retention_nightly() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '{}'::jsonb;
  n integer;
begin
  -- 1. Comptes inactifs.
  begin
    v := v || jsonb_build_object('accounts', private.purge_inactive_accounts());
  exception when others then
    v := v || jsonb_build_object('accounts_error', sqlerrm);
  end;

  -- 2. Suggestions traitées (faites, refusées) ou anonymes : 2 ans après la dernière mise à jour.
  begin
    delete from public.feedback f
    where f.updated_at < now() - interval '2 years' and (f.status in ('done', 'rejected') or f.user_id is null);
    get diagnostics n = row_count;
    v := v || jsonb_build_object('feedback', n);
  exception when others then
    v := v || jsonb_build_object('feedback_error', sqlerrm);
  end;

  -- 3. Sessions anonymes de l'équipe par lien : accès expirés depuis 30 jours (ou aucun accès).
  begin
    v := v || jsonb_build_object('anonymous', public.cleanup_anonymous_users(30));
  exception when others then
    v := v || jsonb_build_object('anonymous_error', sqlerrm);
  end;

  -- 4. Traces anti-abus : 24 h.
  begin
    delete from public.team_link_attempts where created_at < now() - interval '24 hours';
    get diagnostics n = row_count;
    v := v || jsonb_build_object('link_attempts', n);
    delete from public.guest_registration_attempts where created_at < now() - interval '24 hours';
    get diagnostics n = row_count;
    v := v || jsonb_build_object('guest_attempts', n);
    delete from public.match_reaction_marks where last_at < now() - interval '24 hours';
    get diagnostics n = row_count;
    v := v || jsonb_build_object('reaction_marks', n);
  exception when others then
    v := v || jsonb_build_object('traces_error', sqlerrm);
  end;

  -- 5. Contacts d'inscription : 1 an après la fin du tournoi ; jetons d'e-mail expirés.
  begin
    update public.team_contacts c
    set email = null, phone = null, mail_token = null, mail_token_expires_at = null, cancel_token_hash = null,
        erased_at = now()
    from public.teams x
    join public.draws d on d.id = x.draw_id
    join public.tournaments t on t.id = d.tournament_id
    where c.team_id = x.id and (t.ends_on + interval '1 year')::date < private.paris_today()
      and (c.email is not null or c.phone is not null or c.mail_token is not null or c.cancel_token_hash is not null);
    get diagnostics n = row_count;
    v := v || jsonb_build_object('contacts', n);
    update public.teams x set contact_phone = null
    from public.draws d join public.tournaments t on t.id = d.tournament_id
    where d.id = x.draw_id and x.contact_phone is not null and (t.ends_on + interval '1 year')::date < private.paris_today();
    get diagnostics n = row_count;
    v := v || jsonb_build_object('team_phones', n);
    update public.team_contacts set mail_token = null, mail_token_expires_at = null
    where mail_token is not null and mail_token_expires_at < now() - interval '1 day';
  exception when others then
    v := v || jsonb_build_object('contacts_error', sqlerrm);
  end;

  -- 5 bis. Relances de paiement (historique et refus des relances), si la fonctionnalité est installée : même
  --        délai que les contacts (1 an après la fin du tournoi). SQL dynamique : tables d'une autre migration.
  begin
    if to_regclass('public.payment_reminders') is not null then
      execute 'delete from public.payment_reminders r using public.tournaments t
               where t.id = r.tournament_id and (t.ends_on + interval ''1 year'')::date < private.paris_today()';
      get diagnostics n = row_count;
      v := v || jsonb_build_object('payment_reminders', n);
    end if;
    if to_regclass('public.payment_reminder_optouts') is not null then
      execute 'delete from public.payment_reminder_optouts o using public.tournaments t
               where t.id = o.tournament_id and (t.ends_on + interval ''1 year'')::date < private.paris_today()';
      get diagnostics n = row_count;
      v := v || jsonb_build_object('payment_optouts', n);
    end if;
  exception when others then
    v := v || jsonb_build_object('payment_reminders_error', sqlerrm);
  end;

  -- 5 ter. Reçus de paiement envoyés (sans adresse) : même délai que les relances.
  begin
    delete from public.payment_receipts r using public.tournaments t
    where t.id = r.tournament_id and (t.ends_on + interval '1 year')::date < private.paris_today();
    get diagnostics n = row_count;
    v := v || jsonb_build_object('payment_receipts', n);
  exception when others then
    v := v || jsonb_build_object('payment_receipts_error', sqlerrm);
  end;

  -- 6. Files d'e-mails d'inscription (envoyés ou abandonnés) : 30 jours.
  begin
    delete from public.waitlist_notifications where created_at < now() - interval '30 days';
    get diagnostics n = row_count;
    v := v || jsonb_build_object('waitlist_mails', n);
    delete from public.registration_notifications where created_at < now() - interval '30 days';
    get diagnostics n = row_count;
    v := v || jsonb_build_object('registration_mails', n);
  exception when others then
    v := v || jsonb_build_object('mails_error', sqlerrm);
  end;

  insert into private.retention_runs (result) values (v);
  delete from private.retention_runs where ran_at < now() - interval '1 year';
  return v;
end;
$$;
revoke execute on function public.retention_nightly() from public, anon, authenticated;

-- ---------- Droits ------------------------------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.record_payment(uuid, numeric, text, date, text, boolean) from public, anon;
revoke execute on function public.resend_payment_receipt(uuid) from public, anon;
revoke execute on function public.set_payment_receipt_settings(uuid, boolean) from public, anon;
grant execute on function public.record_payment(uuid, numeric, text, date, text, boolean) to authenticated;
grant execute on function public.resend_payment_receipt(uuid) to authenticated;
grant execute on function public.set_payment_receipt_settings(uuid, boolean) to authenticated;
revoke execute on function public.get_payment_reminders(uuid) from public, anon;
grant execute on function public.get_payment_reminders(uuid) to authenticated;
-- Échange des jetons : sans compte (le jeton est l'autorisation).
revoke execute on function public.take_payment_receipt_emails(uuid[]) from public;
grant execute on function public.take_payment_receipt_emails(uuid[]) to anon, authenticated;
revoke execute on function public.take_notification_emails(uuid[]) from public;
grant execute on function public.take_notification_emails(uuid[]) to anon, authenticated;
