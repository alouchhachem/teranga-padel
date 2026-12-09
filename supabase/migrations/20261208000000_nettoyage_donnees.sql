-- =============================================================================
-- Nettoyage automatique des données : durées de conservation bornées.
--
-- Tâche pg_cron `nettoyage-donnees`, chaque nuit à 00:47 UTC (avant `galerie-suppression` à 01:17, qui retire
-- ensuite les fichiers devenus « sans ligne ») : `select public.retention_nightly()`. Chaque étape est
-- indépendante (une erreur est journalisée sans bloquer les autres) ; le résultat (compteurs, aucune donnée
-- personnelle) est gardé un an dans `private.retention_runs`.
--
--   1. Comptes inactifs (aucune connexion ni session rafraîchie depuis 3 ans) : avertissement mis en file
--      30 jours avant (`private.inactive_account_notices`), envoyé par le site (`take_inactive_account_notices`
--      → e-mail → `finish_inactive_account_notice`, tâche Vercel Cron comme les rappels de la galerie), puis
--      suppression avec la logique de « Supprimer mon compte » (`private.delete_account`) : tournois transférés
--      au premier co-organisateur avec compte, sinon supprimés. Jamais sans avertissement envoyé (ou tenté
--      3 fois et journalisé), jamais un administrateur (`app_admins`), jamais un compte revenu entre-temps.
--   2. Suggestions (`feedback`) : faites ou refusées, ou d'un compte supprimé (anonymes) → supprimées 2 ans
--      après leur dernière mise à jour ; la capture devient sans ligne (retirée par la tâche de la galerie).
--   3. Sessions anonymes de l'équipe par lien : tous les accès expirés depuis 30 jours (avant : 7) ; sans aucun
--      accès (retirée, « Quitter ») : dès le lendemain de leur création, comme avant.
--   4. Traces anti-abus effacées après 24 h : essais de code manqués (IP / appareil), limites des inscriptions
--      sans compte, marques des réactions (appareil / compte). Les fenêtres de limite sont plus courtes
--      (15 min, 1 h, 1 jour, 10 s).
--   5. Contacts d'inscription (`team_contacts` : e-mail, téléphone, jetons ; ancien `teams.contact_phone`)
--      effacés 1 an après la fin du tournoi ; l'équipe reste (« Sans compte » gardé grâce à `erased_at`).
--      Jetons d'e-mail de confirmation expirés effacés après un jour.
--      Relances de paiement (`payment_reminders`, `payment_reminder_optouts`, si elles existent) : même délai.
--   6. Files d'e-mails d'inscription (`waitlist_notifications`, `registration_notifications`) : 30 jours.
-- =============================================================================

-- ---------- Activité d'un compte -----------------------------------------------------------------------------

-- Dernière activité : création, dernière connexion, ou session créée / rafraîchie (l'app garde sa session
-- et la rafraîchit à chaque ouverture : ouvrir l'app compte comme une connexion).
create function private.account_last_activity(p_uid uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(u.created_at, u.last_sign_in_at, (
    select max(greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC'))
    from auth.sessions s where s.user_id = u.id))
  from auth.users u where u.id = p_uid;
$$;
revoke execute on function private.account_last_activity(uuid) from public, anon, authenticated;

-- ---------- Suppression d'un compte : logique commune ----------------------------------------------------------

-- Corps de `delete_my_account`, sans la vérification de session : appelé par `delete_my_account` (compte de la
-- session) et par le nettoyage des comptes inactifs. Mêmes étapes, mêmes erreurs.
create function private.delete_account(p_uid uuid, p_transfers jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_anon boolean;
  v_key text;
  v_value jsonb;
  v_tournament uuid;
  v_target uuid;
  v_transferred integer := 0;
  v_deleted integer := 0;
  v_photos integer := 0;
begin
  -- Verrou sur le compte : deux suppressions simultanées ne se croisent pas.
  select coalesce(u.is_anonymous, false) into v_anon from auth.users u where u.id = p_uid for update;
  if not found then
    raise exception 'Compte introuvable.' using errcode = 'P0002';
  end if;
  if v_anon then
    raise exception 'Un accès par lien n''est pas un compte : utilisez « Quitter ».' using errcode = '42501';
  end if;
  p_transfers := coalesce(p_transfers, '{}'::jsonb);
  if jsonb_typeof(p_transfers) <> 'object' then
    raise exception 'Valeur invalide.' using errcode = '22023';
  end if;

  -- 1. Transferts de propriété (choix par tournoi).
  for v_key, v_value in select * from jsonb_each(p_transfers) loop
    if v_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(v_value) <> 'string'
       or (v_value #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Valeur invalide.' using errcode = '22023';
    end if;
    v_tournament := v_key::uuid;
    v_target := (v_value #>> '{}')::uuid;
    perform 1 from public.tournaments t where t.id = v_tournament and t.owner_id = p_uid for update;
    if not found or not exists (
         select 1 from public.tournament_members m join auth.users u on u.id = m.user_id
         where m.tournament_id = v_tournament and m.user_id = v_target and m.user_id <> p_uid
           and m.role = 'co_organizer' and not coalesce(u.is_anonymous, false)) then
      raise exception 'Transfert impossible : choisissez un co-organisateur de ce tournoi.' using errcode = '22023';
    end if;
    perform set_config('tournaone.owner_transfer', v_tournament::text, true);
    update public.tournaments set owner_id = v_target where id = v_tournament;
    perform set_config('tournaone.owner_transfer', '', true);
    -- Nouvel organisateur : accès permanent (plus limité à la fin du tournoi s'il était entré par lien).
    update public.tournament_members set role = 'organizer', joined_via_link = false
    where tournament_id = v_tournament and user_id = v_target;
    delete from public.tournament_members where tournament_id = v_tournament and user_id = p_uid;
    v_transferred := v_transferred + 1;
  end loop;

  -- 2. Tournois restants dont le compte est propriétaire : supprimés avec tout ce qui en dépend.
  delete from public.tournaments where owner_id = p_uid;
  get diagnostics v_deleted = row_count;

  -- 3. Photos de la galerie ajoutées par le compte (dans tous les tournois) ; leurs signalements suivent.
  delete from public.tournament_photos where author_id = p_uid;
  get diagnostics v_photos = row_count;
  -- Réactions émojis du compte (marques par compte ; les compteurs anonymes des matchs restent).
  delete from public.match_reaction_marks where actor = md5('u:' || p_uid::text);

  -- 4. Suggestions : gardées sans auteur, capture retirée (fichier retiré par l'app ou la nuit suivante).
  update public.feedback set user_id = null, screenshot_path = null, reply_by_email = false where user_id = p_uid;

  -- Détail des appels : plus de jeton d'appareil ni de secret d'e-mail rattachés à la personne.
  update public.notification_deliveries set push_tokens = null, email_secret = null where user_id = p_uid;

  -- 5. Le compte : profil, jetons, préférences, pronostics, suivis, rôles, rappels… suivent (cascade) ;
  --    équipes inscrites, scores saisis, appels et annonces restent sans lien vers le compte (set null).
  delete from auth.users where id = p_uid;

  return jsonb_build_object('deleted', true, 'transferred', v_transferred, 'tournaments_deleted', v_deleted, 'photos_deleted', v_photos);
end;
$$;
revoke execute on function private.delete_account(uuid, jsonb) from public, anon, authenticated;

create or replace function public.delete_my_account(p_transfers jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour supprimer votre compte.' using errcode = '42501';
  end if;
  if public.is_anonymous_user() then
    raise exception 'Un accès par lien n''est pas un compte : utilisez « Quitter ».' using errcode = '42501';
  end if;
  return private.delete_account(v_uid, p_transfers);
end;
$$;
revoke execute on function public.delete_my_account(jsonb) from public, anon;
grant execute on function public.delete_my_account(jsonb) to authenticated;

-- ---------- 1. Comptes inactifs ------------------------------------------------------------------------------

-- Avertissements : un par compte inactif. `last_activity_at` = activité constatée à la mise en file : toute
-- activité plus récente annule l'avertissement (et donc la suppression). `delete_on` est fixé à la première
-- tentative d'envoi (jamais moins de 30 jours après) ; c'est la date écrite dans l'e-mail.
create table private.inactive_account_notices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_activity_at timestamptz not null,
  queued_at timestamptz not null default now(),
  delete_on date,
  attempts integer not null default 0,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  sent_at timestamptz,
  error text
);
comment on table private.inactive_account_notices is
  'Comptes inactifs depuis 3 ans (moins 30 jours) : avertissement par e-mail puis suppression à delete_on.';

-- Journal des nuits (compteurs seulement), gardé un an.
create table private.retention_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  result jsonb not null
);

-- Aujourd'hui à l'heure de Paris (dates des e-mails et des tournois).
create function private.paris_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Africa/Dakar')::date $$;
revoke execute on function private.paris_today() from public, anon, authenticated;

create function private.purge_inactive_accounts(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cancelled integer;
  v_queued integer;
  v_deleted integer := 0;
  v_failed integer := 0;
  r record;
  v_transfers jsonb;
begin
  -- Compte revenu (connexion, session rafraîchie), devenu administrateur ou anonyme : avertissement annulé.
  delete from private.inactive_account_notices n
  using auth.users u
  where u.id = n.user_id
    and (private.account_last_activity(n.user_id) > n.last_activity_at
      or coalesce(u.is_anonymous, false)
      or exists (select 1 from public.app_admins a where a.user_id = n.user_id));
  get diagnostics v_cancelled = row_count;

  -- Inactif depuis 3 ans moins 30 jours : avertissement mis en file (envoyé par le site). Un compte sans
  -- adresse ne peut pas être averti : il n'est jamais supprimé.
  insert into private.inactive_account_notices (user_id, last_activity_at)
  select u.id, a.at
  from auth.users u
  cross join lateral (select private.account_last_activity(u.id) as at) a
  where not coalesce(u.is_anonymous, false)
    and nullif(btrim(u.email), '') is not null
    and a.at < now() - interval '3 years' + interval '30 days'
    and not exists (select 1 from public.app_admins x where x.user_id = u.id)
    and not exists (select 1 from private.inactive_account_notices n where n.user_id = u.id)
  on conflict (user_id) do nothing;
  get diagnostics v_queued = row_count;

  -- Suppression à la date annoncée, seulement après un avertissement envoyé (ou tenté 3 fois, journalisé).
  for r in
    select n.user_id from private.inactive_account_notices n
    join auth.users u on u.id = n.user_id
    where n.delete_on is not null and n.delete_on <= private.paris_today()
      and n.first_attempt_at is not null
      and (n.sent_at is not null or n.attempts >= 3)
      and not coalesce(u.is_anonymous, false)
      and not exists (select 1 from public.app_admins a where a.user_id = n.user_id)
      and private.account_last_activity(n.user_id) <= n.last_activity_at
      and private.account_last_activity(n.user_id) < now() - interval '3 years'
    order by n.delete_on, n.user_id
    limit greatest(1, coalesce(p_limit, 100))
  loop
    begin
      -- Comme « Supprimer mon compte » sans choix : premier co-organisateur avec compte, sinon suppression.
      select coalesce(jsonb_object_agg(t.id::text, c.first -> 'user_id'), '{}'::jsonb) into v_transfers
      from public.tournaments t
      cross join lateral (select private.transfer_candidates(t.id, r.user_id) -> 0 as first) c
      where t.owner_id = r.user_id and c.first is not null;
      perform private.delete_account(r.user_id, v_transfers);
      v_deleted := v_deleted + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'Nettoyage : compte inactif non supprimé (%).', sqlerrm;
    end;
  end loop;

  return jsonb_build_object(
    'cancelled', v_cancelled, 'queued', v_queued, 'deleted', v_deleted, 'failed', v_failed,
    'waiting_email', (select count(*) from private.inactive_account_notices n where n.first_attempt_at is null));
end;
$$;
revoke execute on function private.purge_inactive_accounts(integer) from public, anon, authenticated;

-- Lecture par le site (tâche planifiée, client « service ») des avertissements à envoyer : une tentative par
-- jour au plus, 3 au total. La date de suppression est fixée à la première tentative.
create function public.take_inactive_account_notices(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  with picked as (
    select n.user_id from private.inactive_account_notices n
    join auth.users u on u.id = n.user_id
    where n.sent_at is null and n.attempts < 3
      and (n.last_attempt_at is null or n.last_attempt_at < now() - interval '20 hours')
      and nullif(btrim(u.email), '') is not null
      and not coalesce(u.is_anonymous, false)
      and not exists (select 1 from public.app_admins a where a.user_id = n.user_id)
      and private.account_last_activity(n.user_id) <= n.last_activity_at
    order by n.queued_at, n.user_id
    limit greatest(1, least(coalesce(p_limit, 100), 500))
    for update of n skip locked
  ), taken as (
    update private.inactive_account_notices n
    set attempts = n.attempts + 1,
        last_attempt_at = now(),
        first_attempt_at = coalesce(n.first_attempt_at, now()),
        error = null,
        delete_on = coalesce(n.delete_on, greatest(
          ((n.last_activity_at + interval '3 years') at time zone 'Africa/Dakar')::date,
          private.paris_today() + 30))
    from picked p
    where n.user_id = p.user_id
    returning n.user_id, n.delete_on, n.last_activity_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', k.user_id,
    'email', u.email,
    'locale', coalesce(pr.locale, 'fr'),
    'display_name', coalesce(pr.display_name, ''),
    'delete_on', k.delete_on,
    'last_activity', (k.last_activity_at at time zone 'Africa/Dakar')::date,
    'tournaments', (select count(*) from public.tournaments t where t.owner_id = k.user_id)
  ) order by k.delete_on), '[]'::jsonb) into v_rows
  from taken k
  join auth.users u on u.id = k.user_id
  left join public.profiles pr on pr.id = k.user_id;
  return v_rows;
end;
$$;
revoke execute on function public.take_inactive_account_notices(integer) from public, anon, authenticated;
grant execute on function public.take_inactive_account_notices(integer) to service_role;

-- Résultat de l'envoi (journal) : envoyé, ou raison de l'échec (une nouvelle tentative suivra, 3 au total).
create function public.finish_inactive_account_notice(p_user_id uuid, p_sent boolean, p_error text default null) returns void
language sql security definer set search_path = '' as $$
  update private.inactive_account_notices
  set sent_at = case when p_sent then now() end,
      error = case when p_sent then null else left(coalesce(nullif(btrim(p_error), ''), 'failed'), 200) end
  where user_id = p_user_id and first_attempt_at is not null and sent_at is null;
$$;
revoke execute on function public.finish_inactive_account_notice(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.finish_inactive_account_notice(uuid, boolean, text) to service_role;

-- ---------- 5. Contacts d'inscription ------------------------------------------------------------------------

alter table public.team_contacts add column erased_at timestamptz;
comment on column public.team_contacts.erased_at is
  'Contacts (e-mail, téléphone, jetons) effacés 1 an après la fin du tournoi ; l''équipe reste.';

-- Origine « Sans compte » gardée après l'effacement (seule une inscription sans compte accepte les conditions).
create or replace function public.get_team_contacts(p_draw_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'team_id', x.id,
    'origin', case
      when x.registered_by is not null and c.linked_at is not null then 'linked'
      when x.registered_by is not null then 'account'
      when c.email is not null or (c.erased_at is not null and c.terms_accepted_at is not null) then 'guest'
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

-- ---------- Tâche de nuit ------------------------------------------------------------------------------------

-- Rôle postgres seulement (pg_cron) ; jamais depuis les apps.
create function public.retention_nightly() returns jsonb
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

-- Sessions anonymes : seulement `is_anonymous` (jamais un compte) ; jamais un administrateur.
create or replace function public.cleanup_anonymous_users(p_grace_days integer default 30) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  delete from auth.users u
  where u.is_anonymous is true
    and u.created_at < now() - interval '1 day'
    and not exists (select 1 from public.app_admins a where a.user_id = u.id)
    and not exists (
      select 1 from public.tournament_members m join public.tournaments t on t.id = m.tournament_id
      where m.user_id = u.id and (now() at time zone 'Africa/Dakar')::date <= t.ends_on + 1 + greatest(coalesce(p_grace_days, 30), 0)
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.cleanup_anonymous_users(integer) from public, anon, authenticated;

-- pg_cron (projet Supabase) : chaque nuit à 00:47 UTC. Sans pg_cron (Postgres de test), rien n'est planifié.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'nettoyage-donnees';
    perform cron.schedule('nettoyage-donnees', '47 0 * * *', 'select public.retention_nightly()');
  end if;
end;
$$;
