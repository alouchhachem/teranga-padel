-- Tests du nettoyage automatique (`retention_nightly`, tâche pg_cron `nettoyage-donnees`), avec des dates simulées
-- (« voyage dans le temps » : toutes les dates des comptes et des avertissements reculent de N jours) :
--   comptes inactifs : avertissement mis en file 30 jours avant les 3 ans (pas avant, jamais un administrateur, un
--   compte anonyme ou sans adresse), e-mail lu par le site (rôle service seulement, une tentative par jour, 3 au
--   plus, date de suppression fixée à la première), suppression à la date annoncée avec la logique de « Supprimer
--   mon compte » (transfert au premier co-organisateur avec compte, sinon suppression du tournoi ; suggestions
--   anonymisées), annulation si reconnexion ou session rafraîchie, jamais sans avertissement envoyé (ou tenté 3 fois) ;
--   suggestions traitées ou anonymes (2 ans) et leurs captures ; sessions anonymes (30 jours après l'expiration) ;
--   traces anti-abus (24 h) ; contacts d'inscription (1 an après la fin du tournoi, origine « Sans compte » gardée) ;
--   jetons d'e-mail expirés ; files d'e-mails d'inscription (30 jours) ; journal ; droits.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/nettoyage.sql
-- Chaque échec lève une erreur ; « NETTOYAGE : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Europe/Paris';

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

create function tests.expect_error(sql text, label text, expected text default null) returns void
language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if expected is not null and position(expected in sqlerrm) = 0 then
      raise exception 'ÉCHEC % : erreur inattendue « % »', label, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ÉCHEC % : aucune erreur levée', label;
end;
$$;

create function tests.expect_equal(actual text, expected text, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'ÉCHEC % : « % » au lieu de « % »', label, actual, expected;
  end if;
end;
$$;

create function tests.login(p_user text, p_anon boolean default false) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
  perform set_config('request.jwt.claims', case when p_user is null then '' else jsonb_build_object('sub', p_user, 'is_anonymous', p_anon)::text end, false);
end;
$$;

-- Voyage dans le temps : « aujourd'hui » avance de p_days jours (les dates des comptes reculent d'autant).
create function tests.travel(p_days integer) returns void
language plpgsql as $$
declare
  i interval := make_interval(days => p_days);
begin
  update auth.users set created_at = created_at - i, last_sign_in_at = last_sign_in_at - i;
  update auth.sessions set created_at = created_at - i, updated_at = updated_at - i, refreshed_at = refreshed_at - i;
  update private.inactive_account_notices set last_activity_at = last_activity_at - i, queued_at = queued_at - i,
    first_attempt_at = first_attempt_at - i, last_attempt_at = last_attempt_at - i, sent_at = sent_at - i,
    delete_on = delete_on - p_days;
end;
$$;

create function tests.exists_user(p_user text) returns text
language sql as $$ select (count(*) = 1)::text from auth.users where id = p_user::uuid $$;
create function tests.notice(p_user text) returns text
language sql as $$
  select coalesce((select format('%s/%s/%s', n.attempts, (n.sent_at is not null)::text, coalesce(n.delete_on - private.paris_today(), -999))
    from private.inactive_account_notices n where n.user_id = p_user::uuid), 'aucun')
$$;
create function tests.take() returns jsonb
language plpgsql as $$
declare
  v jsonb;
begin
  set local role service_role;
  v := public.take_inactive_account_notices(100);
  reset role;
  return v;
end;
$$;
create function tests.taken(p jsonb) returns text
language sql as $$
  select coalesce(string_agg(x ->> 'email', ',' order by x ->> 'email'), '') from jsonb_array_elements(p) x
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

\set ines '00000000-0000-4000-8000-000000000001'
\set camille '00000000-0000-4000-8000-000000000002'
\set remi '00000000-0000-4000-8000-000000000003'
\set sam '00000000-0000-4000-8000-000000000004'
\set ada '00000000-0000-4000-8000-000000000005'
\set rita '00000000-0000-4000-8000-000000000006'
\set paul '00000000-0000-4000-8000-000000000007'
\set pia '00000000-0000-4000-8000-000000000008'
\set nora '00000000-0000-4000-8000-000000000009'
\set fanny '00000000-0000-4000-8000-00000000000a'
\set sansmail '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'
\set anon1 '00000000-0000-4000-8000-0000000000a1'
\set anon2 '00000000-0000-4000-8000-0000000000a2'
\set anon3 '00000000-0000-4000-8000-0000000000a3'
\set anon4 '00000000-0000-4000-8000-0000000000a4'
\set anon5 '00000000-0000-4000-8000-0000000000a5'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous, created_at, last_sign_in_at) values
  -- Inactive depuis 3 ans et 5 jours, propriétaire de deux tournois.
  (:'ines', 'ines@test.fr', '{"display_name":"Inès Inactive"}', false, now() - interval '4 years', now() - interval '3 years 5 days'),
  (:'camille', 'camille@test.fr', '{"display_name":"Camille Co"}', false, now() - interval '1 year', now() - interval '2 days'),
  (:'remi', 'remi@test.fr', '{"display_name":"Rémi Revient"}', false, now() - interval '5 years', now() - interval '3 years 1 day'),
  (:'sam', 'sam@test.fr', '{"display_name":"Sam Session"}', false, now() - interval '5 years', now() - interval '3 years 1 day'),
  (:'ada', 'ada@test.fr', '{"display_name":"Ada Admin"}', false, now() - interval '6 years', now() - interval '5 years'),
  (:'rita', 'rita@test.fr', '{"display_name":"Rita Récente"}', false, now() - interval '2 years', now() - interval '1 year'),
  -- Limites : 3 ans moins 31 jours (pas encore averti), 3 ans moins 29 jours (averti).
  (:'paul', 'paul@test.fr', '{"display_name":"Paul Presque"}', false, now() - interval '4 years', now() - interval '3 years' + interval '31 days'),
  (:'pia', 'pia@test.fr', '{"display_name":"Pia Limite"}', false, now() - interval '4 years', now() - interval '3 years' + interval '29 days'),
  -- Nora : sera averti plus tard, quand l'envoi ne sera plus fait (e-mails désactivés).
  (:'nora', 'nora@test.fr', '{"display_name":"Nora Nonlue"}', false, now() - interval '4 years', now() - interval '3 years' + interval '40 days'),
  (:'fanny', 'fanny@test.fr', '{"display_name":"Fanny Échec"}', false, now() - interval '4 years', now() - interval '3 years 2 days'),
  (:'sansmail', null, '{"display_name":"Sans Adresse"}', false, now() - interval '5 years', null),
  (:'autre', 'autre@test.fr', '{"display_name":"Autre Orga"}', false, now() - interval '1 year', now()),
  (:'anon1', null, '{}', true, now() - interval '40 days', null),
  (:'anon2', null, '{}', true, now() - interval '25 days', null),
  (:'anon3', null, '{}', true, now() - interval '2 days', null),
  (:'anon4', null, '{}', true, now() - interval '1 hour', null),
  (:'anon5', null, '{}', true, now() - interval '4 years', null);
update public.profiles set locale = 'pl' where id = :'ines';
insert into public.app_admins (user_id) values (:'ada');
-- Sam : session créée il y a 3 ans, jamais rafraîchie depuis.
insert into auth.sessions (user_id, created_at, updated_at, refreshed_at)
values (:'sam', now() - interval '3 years 1 day', now() - interval '3 years 1 day', (now() - interval '3 years 1 day') at time zone 'UTC');

-- ============ Tournois ============
-- T1 (Inès) : co-organisateurs Camille (compte) et anon5 (anonyme), arbitre Rita → transféré à Camille.
-- T2 (Inès) : sans co-organisateur avec compte → supprimé.
-- TA (fini il y a 32 jours, anon1), TB (fini il y a 20 jours, anon2), TF (à venir, anon5).
-- TV (Autre, fini il y a 1 an et 2 jours) et TN (Autre, fini il y a 11 mois) : contacts d'inscription.
create function tests.tournament(p_owner text, p_name text, p_ends integer) returns uuid
language plpgsql as $$
declare
  v uuid;
begin
  perform tests.login(p_owner);
  v := public.create_tournament(p_name, 'padel', null, current_date, current_date + 1, 'Club', 'Annecy', 'public', array['T1'], '09:00', '18:00');
  perform tests.login(null);
  if p_ends is not null then
    perform set_config('session_replication_role', 'replica', true);
    update public.tournaments set starts_on = current_date + p_ends - 1, ends_on = current_date + p_ends, status = 'published' where id = v;
    update public.tournament_days set day = day + (p_ends - 1) where tournament_id = v;
    perform set_config('session_replication_role', 'origin', true);
  end if;
  return v;
end;
$$;
create function tests.draw(p_tournament uuid, p_owner text) returns uuid
language plpgsql as $$
declare
  v uuid;
  t public.tournaments;
begin
  select * into t from public.tournaments where id = p_tournament;
  perform tests.login(p_owner);
  perform set_config('session_replication_role', 'replica', true);
  v := public.save_draw(p_tournament, null,
    jsonb_build_object('name', 'P100', 'kind', 'double', 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'team_count', 8,
      'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
      'match_minutes', 60, 'match_margin_minutes', 5),
    '{"r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}');
  perform set_config('session_replication_role', 'origin', true);
  perform tests.login(null);
  return v;
end;
$$;
create function tests.team(p_draw uuid, p_owner text, p_a text, p_b text) returns uuid
language plpgsql as $$
declare
  v uuid;
begin
  perform tests.login(p_owner);
  v := public.save_team(p_draw, null, null, null,
    jsonb_build_array(jsonb_build_object('full_name', p_a, 'seed', null), jsonb_build_object('full_name', p_b, 'seed', null)));
  perform tests.login(null);
  return v;
end;
$$;

select set_config('tests.t1', tests.tournament(:'ines', 'Open à transférer (test)', null)::text, false);
select set_config('tests.t2', tests.tournament(:'ines', 'Open à supprimer (test)', null)::text, false);
select set_config('tests.ta', tests.tournament(:'autre', 'Fini il y a 32 jours (test)', -32)::text, false);
select set_config('tests.tb', tests.tournament(:'autre', 'Fini il y a 20 jours (test)', -20)::text, false);
select set_config('tests.tf', tests.tournament(:'autre', 'À venir (test)', 10)::text, false);
select set_config('tests.tv', tests.tournament(:'autre', 'Fini il y a plus d''un an (test)', -367)::text, false);
select set_config('tests.tn', tests.tournament(:'autre', 'Fini il y a 11 mois (test)', -335)::text, false);
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t1')::uuid, :'camille', 'co_organizer', 'Camille', true, now()),
  (current_setting('tests.t1')::uuid, :'anon5', 'co_organizer', 'Anonyme', true, now()),
  (current_setting('tests.t1')::uuid, :'rita', 'referee', null, false, now()),
  (current_setting('tests.ta')::uuid, :'anon1', 'referee', 'Arbitre A', true, now()),
  (current_setting('tests.tb')::uuid, :'anon2', 'referee', 'Arbitre B', true, now()),
  (current_setting('tests.tf')::uuid, :'anon5', 'referee', 'Arbitre F', true, now());

-- Contacts : TV (fini il y a plus d'un an) et TN (11 mois) ; équipe sans compte, équipe avec compte (téléphone,
-- ancien teams.contact_phone), jeton d'e-mail expiré.
select set_config('tests.dv', tests.draw(current_setting('tests.tv')::uuid, :'autre')::text, false);
select set_config('tests.dn', tests.draw(current_setting('tests.tn')::uuid, :'autre')::text, false);
select set_config('tests.gv', tests.team(current_setting('tests.dv')::uuid, :'autre', 'Awa', 'Moussa')::text, false);
select set_config('tests.av', tests.team(current_setting('tests.dv')::uuid, :'autre', 'Jules', 'Jim')::text, false);
select set_config('tests.gn', tests.team(current_setting('tests.dn')::uuid, :'autre', 'Lina', 'Léo')::text, false);
update public.teams set registered_by = :'camille', contact_phone = '+221770000000' where id = current_setting('tests.av')::uuid;
insert into public.team_contacts (team_id, draw_id, email, phone, locale, terms_accepted_at, cancel_token_hash) values
  (current_setting('tests.gv')::uuid, current_setting('tests.dv')::uuid, 'awa@test.fr', '+221771111111', 'fr', now() - interval '13 months', 'h-gv'),
  (current_setting('tests.gn')::uuid, current_setting('tests.dn')::uuid, 'lina@test.fr', '+221772222222', 'fr', now() - interval '12 months', 'h-gn');
insert into public.team_contacts (team_id, draw_id, phone) values (current_setting('tests.av')::uuid, current_setting('tests.dv')::uuid, '+221773333333');
update public.team_contacts set mail_token = gen_random_uuid(), mail_token_expires_at = now() - interval '2 days'
where team_id = current_setting('tests.gn')::uuid;

-- Traces anti-abus : récentes (1 h) et anciennes (25 h).
insert into public.tournament_links (tournament_id, role, token_hash) values (current_setting('tests.tf')::uuid, 'co_organizer', 'empreinte-test');
insert into public.team_link_attempts (link_id, actor, created_at)
select l.id, a, c from public.tournament_links l,
  (values ('ip:198.51.100.7', now() - interval '25 hours'), ('u:' || :'anon5', now() - interval '25 hours'), ('ip:198.51.100.8', now() - interval '1 hour')) v (a, c);
insert into public.guest_registration_attempts (actor, created_at) values
  ('ip:ancienne', now() - interval '25 hours'), ('email:ancienne', now() - interval '25 hours'), ('ip:recente', now() - interval '1 hour');
insert into public.matches (draw_id, phase, round, slot, number, team_a, team_b)
values (current_setting('tests.dn')::uuid, 'r2', 1, 1, 1, current_setting('tests.gn')::uuid, null);
insert into public.match_reaction_marks (match_id, actor, emoji, last_at)
select m.id, a, '👏', c from public.matches m,
  (values (md5('d:ancien-appareil'), now() - interval '25 hours'), (md5('d:appareil-recent'), now() - interval '1 hour')) v (a, c)
where m.draw_id = current_setting('tests.dn')::uuid;
insert into public.match_reaction_counts (match_id, tournament_id, draw_id, emoji, count)
select m.id, current_setting('tests.tn')::uuid, m.draw_id, '👏', 2 from public.matches m where m.draw_id = current_setting('tests.dn')::uuid;

-- Relances de paiement (tables d'une autre migration, simulées si absentes) : TV (plus d'un an) et TN.
do $$
begin
  if to_regclass('public.payment_reminders') is null then
    create table public.payment_reminders (id uuid primary key default gen_random_uuid(),
      tournament_id uuid not null references public.tournaments (id) on delete cascade, team_label text not null, kind text not null,
      channel text not null, currency text not null, due numeric not null, paid numeric not null, remaining numeric not null,
      created_at timestamptz not null default now());
    create table public.payment_reminder_optouts (team_id uuid primary key references public.teams (id) on delete cascade,
      tournament_id uuid not null references public.tournaments (id) on delete cascade);
  end if;
end;
$$;
insert into public.payment_reminders (tournament_id, team_label, kind, channel, currency, due, paid, remaining)
select t::uuid, 'Awa / Moussa', 'manual', 'email', 'EUR', 20, 0, 20 from unnest(array[current_setting('tests.tv'), current_setting('tests.tn')]) t;
insert into public.payment_reminder_optouts (team_id, tournament_id) values
  (current_setting('tests.gv')::uuid, current_setting('tests.tv')::uuid), (current_setting('tests.gn')::uuid, current_setting('tests.tn')::uuid);

-- Files d'e-mails d'inscription : 31 jours et 5 jours.
insert into public.registration_notifications (team_id, draw_id, decision, created_at, sent_at) values
  (current_setting('tests.gn')::uuid, current_setting('tests.dn')::uuid, 'confirmed', now() - interval '31 days', now() - interval '31 days'),
  (current_setting('tests.gn')::uuid, current_setting('tests.dn')::uuid, 'confirmed', now() - interval '5 days', null);
insert into public.waitlist_notifications (team_id, draw_id, user_id, status, created_at) values
  (current_setting('tests.av')::uuid, current_setting('tests.dv')::uuid, :'camille', 'confirmed', now() - interval '31 days'),
  (current_setting('tests.av')::uuid, current_setting('tests.dv')::uuid, :'camille', 'confirmed', now() - interval '5 days');

-- Suggestions (dates forcées : déclencheurs coupés) et captures.
set session_replication_role = replica;
insert into public.feedback (user_id, kind, message, status, screenshot_path, updated_at, created_at) values
  (:'rita', 'bug', 'Faite il y a plus de 2 ans', 'done', :'rita' || '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png', now() - interval '2 years 1 day', now() - interval '3 years'),
  (:'rita', 'idea', 'Refusée il y a presque 2 ans', 'rejected', null, now() - interval '2 years' + interval '1 day', now() - interval '3 years'),
  (:'rita', 'idea', 'Nouvelle depuis 3 ans', 'new', null, now() - interval '3 years', now() - interval '3 years'),
  (:'rita', 'idea', 'Prévue depuis 3 ans', 'planned', null, now() - interval '3 years', now() - interval '3 years'),
  (null, 'question', 'Anonyme depuis plus de 2 ans', 'new', null, now() - interval '2 years 1 day', now() - interval '3 years'),
  (null, 'question', 'Anonyme depuis 1 an', 'new', null, now() - interval '1 year', now() - interval '3 years'),
  (:'ines', 'idea', 'Suggestion d''Inès', 'in_progress', null, now() - interval '3 years', now() - interval '3 years');
set session_replication_role = origin;
insert into storage.objects (bucket_id, name, created_at)
values ('feedback-screenshots', :'rita' || '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png', now() - interval '2 years 1 day');

-- ============ Droits ============
set role anon;
select tests.expect_error('select public.retention_nightly()', 'nuit : refusée au visiteur', 'permission denied');
select tests.expect_error('select public.take_inactive_account_notices(10)', 'file : refusée au visiteur', 'permission denied');
set role authenticated;
select tests.login(:'rita');
select tests.expect_error('select public.retention_nightly()', 'nuit : refusée à un compte', 'permission denied');
select tests.expect_error('select public.take_inactive_account_notices(10)', 'file : refusée à un compte', 'permission denied');
select tests.expect_error(format('select public.finish_inactive_account_notice(%L, true)', :'ines'), 'résultat : refusé à un compte', 'permission denied');
select tests.expect_error('select * from private.inactive_account_notices', 'avertissements illisibles', 'permission denied');
select tests.login(null);
reset role;
set role service_role;
select tests.expect_error('select public.retention_nightly()', 'nuit : refusée au rôle service', 'permission denied');
reset role;

-- ============ Nuit 1 (jour 0) ============
select set_config('tests.r', public.retention_nightly()::text, false);
-- Comptes : averties Inès, Rémi, Sam, Pia, Fanny ; pas Paul (3 ans moins 31 jours), Nora, Rita, Camille, Ada
-- (administratrice), le compte sans adresse, ni aucune session anonyme (même ancienne : anon5).
select tests.expect_equal((select string_agg(u.email, ',' order by u.email) from private.inactive_account_notices n join auth.users u on u.id = n.user_id),
  'fanny@test.fr,ines@test.fr,pia@test.fr,remi@test.fr,sam@test.fr', 'nuit 1 : comptes inactifs mis en file');
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,queued}', '5', 'nuit 1 : 5 avertissements');
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,deleted}', '0', 'nuit 1 : aucune suppression sans avertissement');
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,waiting_email}', '5', 'nuit 1 : 5 e-mails en attente');
select tests.expect_equal(tests.exists_user(:'ines'), 'true', 'nuit 1 : Inès toujours là');

-- Suggestions : faite depuis plus de 2 ans et anonyme depuis plus de 2 ans supprimées.
select tests.expect_equal(current_setting('tests.r')::jsonb ->> 'feedback', '2', 'nuit 1 : 2 suggestions supprimées');
select tests.expect_equal((select string_agg(message, ' | ' order by message) from public.feedback),
  'Anonyme depuis 1 an | Nouvelle depuis 3 ans | Prévue depuis 3 ans | Refusée il y a presque 2 ans | Suggestion d''Inès',
  'nuit 1 : suggestions gardées (récentes, ouvertes, anonyme récente)');
-- Capture de la suggestion supprimée : sans ligne, retirée par la tâche de la galerie.
select set_config('tests.secret', (select secret from private.gallery_cleanup), false);
set role service_role;
select set_config('tests.c', public.gallery_cleanup_files(current_setting('tests.secret'))::text, false);
reset role;
select tests.expect_equal(current_setting('tests.c')::jsonb ->> 'screenshots', format('["%s/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png"]', :'rita'),
  'nuit 1 : capture de la suggestion supprimée renvoyée à la tâche des fichiers');

-- Sessions anonymes : anon1 (accès expiré depuis 31 jours) et anon3 (sans accès, 2 jours) supprimées ; anon2 (expiré
-- depuis 19 jours), anon4 (créée il y a une heure) et anon5 (accès à venir) gardées ; aucun vrai compte touché.
select tests.expect_equal(current_setting('tests.r')::jsonb ->> 'anonymous', '2', 'nuit 1 : 2 sessions anonymes supprimées');
select tests.expect_equal(tests.exists_user(:'anon1') || tests.exists_user(:'anon2') || tests.exists_user(:'anon3') || tests.exists_user(:'anon4') || tests.exists_user(:'anon5'),
  'falsetruefalsetruetrue', 'nuit 1 : sessions anonymes');
select tests.expect_equal((select count(*)::text from auth.users where not is_anonymous), '12', 'nuit 1 : aucun vrai compte supprimé');

-- Traces anti-abus : seulement celles de moins de 24 h.
select tests.expect_equal((select string_agg(actor, ',') from public.team_link_attempts), 'ip:198.51.100.8', 'nuit 1 : essais de code (IP) de plus de 24 h effacés');
select tests.expect_equal((select string_agg(actor, ',') from public.guest_registration_attempts), 'ip:recente', 'nuit 1 : limites d''inscription de plus de 24 h effacées');
select tests.expect_equal((select string_agg(actor, ',') from public.match_reaction_marks), md5('d:appareil-recent'), 'nuit 1 : marques de réaction de plus de 24 h effacées');
select tests.expect_equal((select sum(count)::text from public.match_reaction_counts), '2', 'nuit 1 : compteurs de réactions gardés');

-- Contacts : effacés pour TV (fini depuis plus d'un an), gardés pour TN ; équipes gardées ; origine gardée.
select tests.expect_equal(current_setting('tests.r')::jsonb ->> 'contacts', '2', 'nuit 1 : 2 contacts effacés');
select tests.expect_equal((select coalesce(email, '-') || '/' || coalesce(phone, '-') || '/' || coalesce(cancel_token_hash, '-') || '/' || (erased_at is not null)
  from public.team_contacts where team_id = current_setting('tests.gv')::uuid), '-/-/-/true', 'nuit 1 : contact sans compte effacé');
select tests.expect_equal((select coalesce(phone, '-') from public.team_contacts where team_id = current_setting('tests.av')::uuid), '-', 'nuit 1 : téléphone d''une inscription avec compte effacé');
select tests.expect_equal((select coalesce(contact_phone, '-') from public.teams where id = current_setting('tests.av')::uuid), '-', 'nuit 1 : ancien téléphone de l''équipe effacé');
select tests.expect_equal((select count(*)::text from public.teams where draw_id = current_setting('tests.dv')::uuid), '2', 'nuit 1 : équipes gardées');
select tests.expect_equal((select email || '/' || phone || '/' || (mail_token is null) from public.team_contacts where team_id = current_setting('tests.gn')::uuid),
  'lina@test.fr/+221772222222/true', 'nuit 1 : contact de moins d''un an gardé, jeton d''e-mail expiré effacé');
select tests.login(:'autre');
select tests.expect_equal((select string_agg(c ->> 'origin' || ':' || coalesce(c ->> 'email', '-') || ':' || coalesce(c ->> 'phone', '-'), ',' order by c ->> 'origin')
  from jsonb_array_elements(public.get_team_contacts(current_setting('tests.dv')::uuid)) c), 'account:-:-,guest:-:-',
  'nuit 1 : « Sans compte » gardé, contacts vides pour l''organisation');
select tests.login(null);

select tests.expect_equal((select string_agg(tournament_id::text, ',') from public.payment_reminders) || '/' || (select string_agg(tournament_id::text, ',') from public.payment_reminder_optouts),
  current_setting('tests.tn') || '/' || current_setting('tests.tn'), 'nuit 1 : relances de paiement de plus d''un an après la fin supprimées');

-- Files d'e-mails : plus de 30 jours supprimées.
select tests.expect_equal((select count(*)::text from public.registration_notifications) || '/' || (select count(*)::text from public.waitlist_notifications),
  '1/1', 'nuit 1 : files d''e-mails de plus de 30 jours supprimées');
select tests.expect_equal((select count(*)::text from private.retention_runs), '1', 'nuit 1 : journal');

-- ============ Envoi des avertissements (site, rôle service) ============
select set_config('tests.k', tests.take()::text, false);
select tests.expect_equal(tests.taken(current_setting('tests.k')::jsonb), 'fanny@test.fr,ines@test.fr,pia@test.fr,remi@test.fr,sam@test.fr', 'envoi : 5 avertissements lus');
select tests.expect_equal((select x ->> 'locale' || '/' || (x ->> 'tournaments') || '/' || (x ->> 'display_name') || '/' || ((x ->> 'delete_on')::date - private.paris_today())
  from jsonb_array_elements(current_setting('tests.k')::jsonb) x where x ->> 'email' = 'ines@test.fr'), 'pl/2/Inès Inactive/30',
  'envoi : langue, tournois et date (30 jours plus tard) d''Inès');
select tests.expect_equal(tests.notice(:'pia'), '1/false/30', 'envoi : Pia, suppression dans 30 jours');
select tests.expect_equal(tests.taken(tests.take()), '', 'envoi : pas deux fois dans la journée');
set role service_role;
select public.finish_inactive_account_notice(u::uuid, true) from unnest(array[:'ines', :'pia', :'remi', :'sam']) u;
select public.finish_inactive_account_notice(:'fanny', false, 'Le service d''e-mail n''a pas répondu');
reset role;
select tests.expect_equal(tests.notice(:'ines'), '1/true/30', 'envoi : Inès avertie');
select tests.expect_equal(tests.notice(:'fanny') || '/' || (select error from private.inactive_account_notices where user_id = :'fanny'),
  '1/false/30/Le service d''e-mail n''a pas répondu', 'envoi : échec de Fanny journalisé');

-- Rémi se reconnecte, Sam rouvre l'app (session rafraîchie) : avertissements annulés.
update auth.users set last_sign_in_at = now() where id = :'remi';
update auth.sessions set refreshed_at = now() at time zone 'UTC' where user_id = :'sam';
select set_config('tests.r', public.retention_nightly()::text, false);
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,cancelled}', '2', 'reconnexion : 2 avertissements annulés');
select tests.expect_equal(tests.notice(:'remi') || '/' || tests.notice(:'sam'), 'aucun/aucun', 'reconnexion : plus d''avertissement');

-- Fanny : deux nouvelles tentatives, un jour d'écart, toujours en échec (3 au total), date inchangée.
select tests.travel(1);
select tests.expect_equal(tests.taken(tests.take()), 'fanny@test.fr', 'jour 1 : nouvelle tentative pour Fanny seulement');
select tests.travel(1);
select tests.expect_equal(tests.taken(tests.take()), 'fanny@test.fr', 'jour 2 : troisième tentative');
select tests.travel(1);
select tests.expect_equal(tests.taken(tests.take()), '', 'jour 3 : plus de tentative après 3 échecs');
select tests.expect_equal(tests.notice(:'fanny'), '3/false/27', 'jour 3 : Fanny, 3 tentatives, date inchangée');

-- ============ Jour 29 : rien n'est supprimé avant la date ============
select tests.travel(26);
select set_config('tests.r', public.retention_nightly()::text, false);
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,deleted}', '0', 'jour 29 : aucune suppression avant la date');
select tests.expect_equal(tests.exists_user(:'ines') || tests.exists_user(:'pia') || tests.exists_user(:'fanny'), 'truetruetrue', 'jour 29 : comptes intacts');
-- Paul (3 ans moins 2 jours) et Nora (3 ans moins 11 jours) sont maintenant en file ; plus personne ne lit la file.
select tests.expect_equal(tests.notice(:'paul') || ',' || tests.notice(:'nora'), '0/false/-999,0/false/-999', 'jour 29 : Paul et Nora en file, non avertis');

-- ============ Jour 30 : suppression à la date annoncée ============
select tests.travel(1);
select set_config('tests.r', public.retention_nightly()::text, false);
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,deleted}', '3', 'jour 30 : 3 comptes supprimés');
select tests.expect_equal(tests.exists_user(:'ines') || tests.exists_user(:'pia') || tests.exists_user(:'fanny'), 'falsefalsefalse',
  'jour 30 : Inès, Pia (avertie) et Fanny (3 tentatives journalisées) supprimées');
select tests.expect_equal(tests.exists_user(:'remi') || tests.exists_user(:'sam') || tests.exists_user(:'ada') || tests.exists_user(:'rita')
  || tests.exists_user(:'paul') || tests.exists_user(:'nora') || tests.exists_user(:'sansmail') || tests.exists_user(:'camille'),
  'truetruetruetruetruetruetruetrue', 'jour 30 : revenus, administratrice, récents, non avertis, sans adresse : gardés');
-- Comme « Supprimer mon compte » : T1 transféré à Camille (premier co-organisateur avec compte), T2 supprimé.
select tests.expect_equal((select owner_id::text from public.tournaments where id = current_setting('tests.t1')::uuid), :'camille', 'jour 30 : T1 transféré à Camille');
select tests.expect_equal((select role || '/' || joined_via_link from public.tournament_members where tournament_id = current_setting('tests.t1')::uuid and user_id = :'camille'),
  'organizer/false', 'jour 30 : Camille organisatrice, accès permanent');
select tests.expect_equal((select count(*)::text from public.tournaments where id = current_setting('tests.t2')::uuid), '0', 'jour 30 : T2 supprimé');
select tests.expect_equal((select coalesce(user_id::text, 'null') from public.feedback where message = 'Suggestion d''Inès'), 'null', 'jour 30 : suggestion d''Inès anonymisée');
select tests.expect_equal((select count(*)::text from public.profiles where id = :'ines'), '0', 'jour 30 : profil supprimé');

-- ============ Jour 90 : sans avertissement envoyé, jamais de suppression ============
select tests.travel(60);
select set_config('tests.r', public.retention_nightly()::text, false);
select tests.expect_equal(tests.exists_user(:'paul') || tests.exists_user(:'nora') || tests.exists_user(:'ada') || tests.exists_user(:'sansmail'),
  'truetruetruetrue', 'jour 90 : jamais supprimés sans avertissement (ni l''administratrice, ni le compte sans adresse)');
select tests.expect_equal(current_setting('tests.r')::jsonb #>> '{accounts,waiting_email}', '2', 'jour 90 : 2 avertissements en attente d''envoi');
select tests.expect_equal(tests.notice(:'ada'), 'aucun', 'jour 90 : jamais d''avertissement pour l''administratrice');

-- Devenue administratrice après l'avertissement : annulé, jamais supprimée.
insert into public.app_admins (user_id) values (:'nora');
select set_config('tests.r', public.retention_nightly()::text, false);
select tests.expect_equal(tests.notice(:'nora'), 'aucun', 'administratrice : avertissement annulé');

-- « Supprimer mon compte » passe toujours par la même logique (session obligatoire, anonyme refusée).
set role authenticated;
select tests.login(:'anon2', true);
select tests.expect_error('select public.delete_my_account()', 'session anonyme refusée', 'Un accès par lien');
select tests.login(:'rita');
select tests.expect_equal(public.delete_my_account() ->> 'deleted', 'true', 'Supprimer mon compte : toujours possible');
select tests.login(null);
reset role;
select tests.expect_equal(tests.exists_user(:'rita'), 'false', 'Supprimer mon compte : compte supprimé');

select 'NETTOYAGE : tous les tests passent' as resultat;
