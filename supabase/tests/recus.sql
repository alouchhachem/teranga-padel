-- Tests des reçus de paiement par e-mail : préfixe tiré du nom du tournoi, numéros uniques et séquentiels par
-- tournoi (stables, jamais modifiables, jamais recopiés par la duplication), envoi à l'encaissement (case cochée)
-- ou non, destinataire (compte, sinon contact de l'équipe, sinon rien), « Renvoyer le reçu » (droits : organisateur,
-- co-organisateur par lien ; refus pour arbitre, joueur, visiteur, autre organisateur ; 3 par paiement et par 24 h ;
-- paiement annulé ou remboursé → pas de reçu), e-mails vers leur propre route (jetons à usage unique, jamais repris
-- par les routes des appels ni des relances), contenu (total réglé jusqu'à ce paiement, reste, joueurs, langue,
-- sponsors), paiement annulé entre l'envoi et l'échange, route absente → échec propre, historique et réglage,
-- anciennes apps (sans p_send_receipt), conservation (1 an après la fin), suppression du tournoi.
-- Sur un Postgres nu (pg_net simulé ci-dessous) :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/recus.sql
-- Chaque échec lève une erreur ; « REÇUS : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Europe/Paris';

-- pg_net simulé : les requêtes sont enregistrées, les réponses écrites à la main par le test.
create schema net;
create table net.requests (id bigserial primary key, url text, body jsonb);
create table net._http_response (
  id bigint primary key, status_code integer, content_type text, headers jsonb, content text,
  timed_out boolean, error_msg text, created timestamptz default now()
);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
returns bigint language sql as $$ insert into net.requests (url, body) values (url, body) returning id $$;

create schema tests;
grant usage on schema tests to anon, authenticated;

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

create function tests.team(d text, n integer) returns uuid
language sql security definer as $$ select id from public.teams where draw_id = current_setting(d)::uuid and position = n $$;
-- Lecture sans RLS (vérifications).
create function tests.val(p_sql text) returns text
language plpgsql security definer as $$
declare
  v text;
begin
  execute p_sql into v;
  return v;
end;
$$;
-- Numéros des paiements d'une équipe, dans l'ordre de saisie.
create function tests.numbers(p_team uuid) returns text
language sql security definer as $$ select string_agg(receipt_number, ',' order by created_at, id) from public.payments where team_id = p_team $$;
-- Jetons des e-mails de reçu en attente.
create function tests.receipt_secrets() returns uuid[]
language sql security definer as $$
  select coalesce(array_agg(email_secret), '{}') from public.notification_deliveries where payment_receipt_id is not null and status = 'pending' and email_secret is not null
$$;
grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set lion '00000000-0000-4000-8000-0000000000b1'
\set orga2 '00000000-0000-4000-8000-0000000000c1'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
  (:'orga', 'orga@test.fr', '{"display_name":"Ousmane"}', false),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Camille Co"}', false),
  (:'sofia', null, '{}', true),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arthur Arbitre"}', false),
  (:'lion', 'lion@test.fr', '{"display_name":"Lamine Lion"}', false),
  (:'orga2', 'orga2@test.fr', '{"display_name":"Autre Orga"}', false);

-- ============ Préfixe tiré du nom du tournoi ============
select tests.expect_equal(private.receipt_prefix('Open de padel du Lac'), 'OPL', 'Open de padel du Lac → OPL');
select tests.expect_equal(private.receipt_prefix('Tournoi des Jeunes du Lac'), 'TJL', 'mots courants ignorés');
select tests.expect_equal(private.receipt_prefix('Masters'), 'MAS', 'un seul mot : lettres suivantes');
select tests.expect_equal(private.receipt_prefix('Padel Cup'), 'PCA', 'deux mots : complété');
select tests.expect_equal(private.receipt_prefix('Été à Łódź 2026'), 'ELT', 'accents et chiffres');
select tests.expect_equal(private.receipt_prefix('2026 !!'), 'REC', 'sans lettre : REC');
select tests.expect_equal(private.receipt_prefix('The Grand Slam of the Year'), 'GSY', 'anglais');

-- ============ Tournoi publié (franc CFA) : P250 Mixte payant (10 000 par joueur) ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament('Open de padel du Lac', 'padel', null, current_date + 10, current_date + 11,
  'Club de padel du Lac', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P250 Mixte', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 12,
    'pool_count', 2, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select public.set_payment_settings(current_setting('tests.t')::uuid, 'XOF',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d'), 'amount', 10000, 'per', 'player')));
-- 1 Les Lions du Lac (compte, anglais), 2 Team Baobab (sans compte, e-mail), 3 Les Almadies (téléphone seulement)
select public.save_team(current_setting('tests.d')::uuid, null, v.name, null,
  jsonb_build_array(jsonb_build_object('full_name', v.p[1], 'seed', null), jsonb_build_object('full_name', v.p[2], 'seed', null)))
from (values ('Les Lions du Lac', array['Lamine Lo', 'Lat Diop']), ('Team Baobab', array['Awa Diop', 'Moussa Sarr']),
  ('Les Almadies', array['Alioune', 'Abdou'])) v (name, p);
reset role;
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', null, false, now()),
  (current_setting('tests.t')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now()),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee', null, false, now());
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
update public.teams set registered_by = :'lion' where id = tests.team('tests.d', 1);
update public.profiles set locale = 'en' where id = :'lion';
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[lion-telephone-1]', :'lion', 'ios');
insert into public.team_contacts (team_id, draw_id, email, phone, locale) values
  (tests.team('tests.d', 2), current_setting('tests.d')::uuid, 'delivered+baobab@resend.dev', null, 'fr'),
  (tests.team('tests.d', 3), current_setting('tests.d')::uuid, null, '+221 76 000 00 00', 'fr');
insert into public.tournament_sponsors (tournament_id, name, position, is_main) values
  (current_setting('tests.t')::uuid, 'Teranga Sport', 0, true), (current_setting('tests.t')::uuid, 'Café Baobab', 1, false);

-- ============ Tables et fonctions réservées ============
set role authenticated;
select tests.login(:'orga');
select tests.expect_error('select * from public.payment_receipts', 'reçus illisibles directement', 'permission denied');
select tests.expect_error('select * from private.receipt_counters', 'compteurs illisibles', 'permission denied');
select tests.expect_error('select private.next_receipt_number(gen_random_uuid())', 'numérotation privée', 'permission denied');

-- ============ Réglage : case cochée par défaut ============
select tests.expect_equal((public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'receipts' ->> 'default'), 'true', 'reçus cochés par défaut');
select tests.login(:'arbitre');
select tests.expect_error(format('select public.set_payment_receipt_settings(%L, false)', current_setting('tests.t')), 'arbitre : réglage refusé', 'Seuls l''organisateur et les co-organisateurs gèrent les paiements.');
select tests.login(:'lion');
select tests.expect_error(format('select public.set_payment_receipt_settings(%L, false)', current_setting('tests.t')), 'joueur : réglage refusé', 'Seuls l''organisateur');
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.set_payment_receipt_settings(%L, false)', current_setting('tests.t')), 'visiteur : réglage refusé', 'permission denied');
set role authenticated;
select tests.login(:'sofia', true);
select public.set_payment_receipt_settings(current_setting('tests.t')::uuid, false);
select tests.expect_equal((public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'receipts' ->> 'default'), 'false', 'co-organisatrice par lien : décochés par défaut');
select public.set_payment_receipt_settings(current_setting('tests.t')::uuid, true);

-- ============ Destinataires ============
select set_config('tests.rec', (public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'receipts' -> 'recipients')::text, false);
select tests.expect_equal((current_setting('tests.rec')::jsonb -> tests.team('tests.d', 1)::text ->> 'email') || ' / ' || (current_setting('tests.rec')::jsonb -> tests.team('tests.d', 1)::text ->> 'source'),
  'lion@test.fr / account', 'compte : e-mail du compte');
select tests.expect_equal((current_setting('tests.rec')::jsonb -> tests.team('tests.d', 2)::text ->> 'email') || ' / ' || (current_setting('tests.rec')::jsonb -> tests.team('tests.d', 2)::text ->> 'source'),
  'delivered+baobab@resend.dev / contact', 'sans compte : e-mail de contact');
select tests.expect_equal((current_setting('tests.rec')::jsonb ? tests.team('tests.d', 3)::text)::text, 'false', 'sans e-mail : aucun destinataire');

-- ============ Encaisser : numéros séquentiels, reçu si la case est cochée ============
select tests.login(:'orga');
select set_config('tests.p1', public.record_payment(tests.team('tests.d', 2), 10000, 'mobile_money', current_date, 'Wave', true)::text, false);
select set_config('tests.p2', public.record_payment(tests.team('tests.d', 1), 5000, 'cash', current_date, null, false)::text, false);
select set_config('tests.p3', public.record_payment(tests.team('tests.d', 3), 20000, 'cash', current_date, null, true)::text, false);
select set_config('tests.p4', public.record_payment(tests.team('tests.d', 1), 15000, 'card', current_date, null, true)::text, false);
-- Ancienne app (5 paramètres) : enregistré, numéroté, sans reçu.
select set_config('tests.p5', public.record_payment(tests.team('tests.d', 2), 2500, 'cash', current_date, null)::text, false);
select tests.expect_equal(tests.numbers(tests.team('tests.d', 2)) || ' | ' || tests.numbers(tests.team('tests.d', 1)) || ' | ' || tests.numbers(tests.team('tests.d', 3)),
  'OPL-0001,OPL-0005 | OPL-0002,OPL-0004 | OPL-0003', 'numéros uniques et séquentiels, dans l''ordre de saisie');
reset role;
select tests.expect_equal((select string_agg(pr.receipt_number || ':' || pr.kind || ':' || pr.created_by_name, ' | ' order by pr.receipt_number) from public.payment_receipts pr),
  'OPL-0001:auto:Ousmane | OPL-0004:auto:Ousmane', 'reçus envoyés : case cochée et adresse connue seulement');
select tests.expect_equal((select count(*)::text from public.notification_deliveries where payment_receipt_id is not null and channel <> 'email'), '0', 'jamais de notification pour un reçu');
select tests.expect_equal((select string_agg(coalesce(reason, '-') || ':' || coalesce(user_id::text, '-') || ':' || locale, ' | ' order by label) from public.notification_deliveries where payment_receipt_id is not null),
  '-:' || :'lion' || ':en | no_account:-:fr', 'compte (langue du compte) et contact sans compte');
select tests.expect_equal((select string_agg(url, ' | ' order by id) from net.requests), 'https://tournaone.com/api/recus/emails | https://tournaone.com/api/recus/emails', 'e-mails : route des reçus');
select tests.expect_equal((select count(*)::text from net.requests where body::text like '%@%'), '0', 'aucune adresse envoyée par la base');
select tests.expect_equal((select count(*)::text from net.requests where body::text like '%lion-telephone%'), '0', 'aucune notification Expo');

-- Numéro jamais modifié (le propriétaire de la table lui-même ne le change pas) ; écriture directe refusée aux apps.
update public.payments set receipt_number = 'XXX-9999' where id = current_setting('tests.p1')::uuid;
select tests.expect_equal(tests.val(format('select receipt_number from public.payments where id = %L', current_setting('tests.p1'))), 'OPL-0001', 'numéro stable');
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format('update public.payments set receipt_number = ''X'' where id = %L', current_setting('tests.p1')), 'apps : écriture refusée', 'permission denied');
-- Correction et annulation : le numéro reste.
select public.update_payment(current_setting('tests.p5')::uuid, 3000, 'cash', current_date, null);
select public.cancel_payment(current_setting('tests.p5')::uuid);
select tests.expect_equal(tests.val(format('select receipt_number from public.payments where id = %L', current_setting('tests.p5'))), 'OPL-0005', 'annulé : numéro gardé');
select set_config('tests.p6', public.record_payment(tests.team('tests.d', 2), 2000, 'cash', current_date, null, false)::text, false);
select tests.expect_equal(tests.val(format('select receipt_number from public.payments where id = %L', current_setting('tests.p6'))), 'OPL-0006', 'la suite continue sans trou');
-- Nom du tournoi changé : préfixe gardé.
reset role;
update public.tournaments set name = 'Grand Open du Lac' where id = current_setting('tests.t')::uuid;
set role authenticated;
select tests.login(:'orga');
select set_config('tests.p7', public.record_payment(tests.team('tests.d', 3), 1000, 'cash', current_date, null, false)::text, false);
select tests.expect_equal(tests.val(format('select receipt_number from public.payments where id = %L', current_setting('tests.p7'))), 'OPL-0007', 'préfixe gardé après un changement de nom');
reset role;
update public.tournaments set name = 'Open de padel du Lac' where id = current_setting('tests.t')::uuid;

-- ============ Échange des jetons par le site ============
select set_config('tests.secrets', to_jsonb(tests.receipt_secrets())::text, false);
set role anon;
select tests.login(null);
select tests.expect_equal(public.take_notification_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, '[]', 'route des appels : jetons des reçus refusés');
select tests.expect_equal(public.take_payment_reminder_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, '[]', 'route des relances : jetons des reçus refusés');
select tests.expect_equal(public.take_payment_receipt_emails(array[gen_random_uuid()])::text, '[]', 'jeton inconnu : rien');
select set_config('tests.mails', public.take_payment_receipt_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, false);
select tests.expect_equal((select string_agg(concat_ws(':', m ->> 'number', m ->> 'email', m ->> 'locale', m ->> 'team', m ->> 'amount', m ->> 'method', m ->> 'paid_total', m ->> 'due', m ->> 'waived', m ->> 'currency', m ->> 'collected_by'), ' | ' order by m ->> 'number')
  from jsonb_array_elements(current_setting('tests.mails')::jsonb) m),
  'OPL-0001:delivered+baobab@resend.dev:fr:Team Baobab:10000.00:mobile_money:10000.00:20000.00:false:XOF:Ousmane | OPL-0004:lion@test.fr:en:Les Lions du Lac:15000.00:card:20000.00:20000.00:false:XOF:Ousmane',
  'contenu : numéro, adresse, langue, montant, moyen, total réglé jusqu''à ce paiement, dû, monnaie, encaissé par');
select tests.expect_equal((select string_agg(distinct concat_ws(' / ', m ->> 'tournament', m ->> 'venue', m ->> 'city', m ->> 'draw', (m ->> 'ends_on')::date - (m ->> 'starts_on')::date), ',')
  from jsonb_array_elements(current_setting('tests.mails')::jsonb) m), 'Open de padel du Lac / Club de padel du Lac / Dakar / P250 Mixte / 1', 'tournoi : lieu, dates, tableau');
select tests.expect_equal((select (m -> 'players')::text || ' / ' || (m -> 'sponsors')::text from jsonb_array_elements(current_setting('tests.mails')::jsonb) m where m ->> 'number' = 'OPL-0001'),
  '["Awa Diop", "Moussa Sarr"] / [{"logo": null, "name": "Teranga Sport"}, {"logo": null, "name": "Café Baobab"}]', 'joueurs et sponsors');
select tests.expect_equal(public.take_payment_receipt_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, '[]', 'jeton à usage unique');
select tests.expect_equal(public.finish_notification_emails((select jsonb_agg(jsonb_build_object('secret', m ->> 'secret', 'sent', true)) from jsonb_array_elements(current_setting('tests.mails')::jsonb) m))::text, '2', 'compte rendu du site');
reset role;
select tests.expect_equal((select string_agg(status, ',') from public.notification_deliveries where payment_receipt_id is not null), 'ok,ok', 'envois : ok');

-- ============ Renvoyer le reçu ============
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.resend_payment_receipt(%L)', current_setting('tests.p4')), 'arbitre : renvoi refusé', 'Seuls l''organisateur');
select tests.login(:'lion');
select tests.expect_error(format('select public.resend_payment_receipt(%L)', current_setting('tests.p4')), 'joueur : renvoi refusé', 'Seuls l''organisateur');
select tests.login(:'orga2');
select tests.expect_error(format('select public.resend_payment_receipt(%L)', current_setting('tests.p4')), 'autre organisateur : renvoi refusé', 'Seuls l''organisateur');
select tests.expect_error(format('select public.resend_payment_receipt(%L)', gen_random_uuid()), 'paiement inconnu', 'Seuls l''organisateur');
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.resend_payment_receipt(%L)', current_setting('tests.p4')), 'visiteur : renvoi refusé', 'permission denied');
set role authenticated;
select tests.login(:'sofia', true);
select tests.expect_equal((public.resend_payment_receipt(current_setting('tests.p2')::uuid) - 'next_at')::text,
  '{"email": "lion@test.fr", "number": "OPL-0002", "status": "sent"}', 'co-organisatrice par lien : reçu renvoyé');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p2')::uuid) ->> 'status', 'sent', '2e envoi');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p2')::uuid) ->> 'status', 'sent', '3e envoi');
select set_config('tests.lim', public.resend_payment_receipt(current_setting('tests.p2')::uuid)::text, false);
select tests.expect_equal(current_setting('tests.lim')::jsonb ->> 'status', 'limit', '4e envoi dans les 24 h : refusé');
select tests.expect_equal((((current_setting('tests.lim')::jsonb ->> 'next_at')::timestamptz - now()) between interval '23 hours 59 minutes' and interval '24 hours')::text, 'true', 'prochain renvoi dans 24 h');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p4')::uuid) ->> 'status', 'sent', 'autre paiement : limite à part');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p5')::uuid)::text, '{"number": "OPL-0005", "status": "cancelled"}', 'paiement annulé : pas de reçu');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p3')::uuid)::text, '{"number": "OPL-0003", "status": "no_email"}', 'sans e-mail : pas de reçu');
select tests.login(:'orga');
select public.cancel_payment(current_setting('tests.p6')::uuid, 'refunded');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p6')::uuid) ->> 'status', 'cancelled', 'paiement remboursé : pas de reçu');
reset role;
select tests.expect_equal((select string_agg(kind || ':' || created_by_name, ',' order by created_at) from public.payment_receipts where payment_id = current_setting('tests.p2')::uuid),
  'resend:Sofia,resend:Sofia,resend:Sofia', 'historique : renvois et auteur');
-- Le 1er envoi a plus de 24 h : un renvoi redevient possible.
update public.payment_receipts set created_at = now() - interval '25 hours'
where id = (select id from public.payment_receipts where payment_id = current_setting('tests.p2')::uuid order by created_at limit 1);
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(public.resend_payment_receipt(current_setting('tests.p2')::uuid) ->> 'status', 'sent', 'après 24 h : renvoi possible');

-- Paiement annulé entre l'envoi et l'échange : rien n'est envoyé.
select public.cancel_payment(current_setting('tests.p4')::uuid);
reset role;
select set_config('tests.secrets2', to_jsonb(tests.receipt_secrets())::text, false);
set role anon;
select tests.login(null);
select set_config('tests.mails2', public.take_payment_receipt_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets2')::jsonb)::uuid))::text, false);
select tests.expect_equal((select string_agg(distinct m ->> 'number', ',') from jsonb_array_elements(current_setting('tests.mails2')::jsonb) m), 'OPL-0002', 'reçus échangés : pas celui du paiement annulé');
select tests.expect_equal((select string_agg(distinct m ->> 'paid_total' || '/' || (m ->> 'locale'), ',') from jsonb_array_elements(current_setting('tests.mails2')::jsonb) m), '5000.00/en', 'total réglé jusqu''à ce paiement');
reset role;
select tests.expect_equal((select string_agg(distinct nd.status || ':' || nd.error, ',') from public.notification_deliveries nd join public.payment_receipts pr on pr.id = nd.payment_receipt_id
  where pr.payment_id = current_setting('tests.p4')::uuid and nd.status <> 'ok'), 'skipped:payment_cancelled', 'paiement annulé entre-temps : envoi abandonné');

-- ============ Route du site absente (pas encore déployée) : échec propre ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.p8', public.record_payment(tests.team('tests.d', 2), 500, 'cash', current_date, null, true)::text, false);
reset role;
insert into net._http_response (id, status_code, content) select max(id), 404, 'Not found' from net.requests where url like '%/api/recus/emails';
select public.process_notifications();
select tests.expect_equal((select nd.status || ':' || nd.error from public.notification_deliveries nd join public.payment_receipts pr on pr.id = nd.payment_receipt_id where pr.payment_id = current_setting('tests.p8')::uuid),
  'failed:email_unavailable', 'route absente : « le service d''e-mail n''a pas répondu »');
select tests.expect_equal(tests.val(format('select (cancelled_at is null)::text from public.payments where id = %L', current_setting('tests.p8'))), 'true', 'route absente : paiement enregistré');

-- ============ Historique (fiche équipe) ============
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.hist', (public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'receipts' -> 'payments')::text, false);
select tests.expect_equal((select string_agg(s ->> 'number' || ':' || (s ->> 'kind') || ':' || (s ->> 'status') || ':' || coalesce(s ->> 'error', '-'), ' | ')
  from jsonb_array_elements(current_setting('tests.hist')::jsonb -> current_setting('tests.p8')) s), 'OPL-0008:auto:failed:email_unavailable', 'historique : reçu non envoyé');
select tests.expect_equal((select string_agg(s ->> 'status', ',') from jsonb_array_elements(current_setting('tests.hist')::jsonb -> current_setting('tests.p1')) s), 'ok', 'historique : reçu envoyé');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(current_setting('tests.hist')::jsonb -> current_setting('tests.p2')) s), '4', 'historique : 4 reçus du paiement OPL-0002');
select tests.login(:'arbitre');
select tests.expect_error(format('select public.get_payment_reminders(%L)', current_setting('tests.t')), 'arbitre : historique refusé', 'Seuls l''organisateur');

-- ============ Duplication : réglage recopié, jamais la numérotation ni les reçus ============
select tests.login(:'orga');
select public.set_payment_receipt_settings(current_setting('tests.t')::uuid, false);
select set_config('tests.copy', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Masters du Lac', current_date + 364, true)::text, false);
reset role;
select tests.expect_equal(tests.val(format('select payment_receipts_default::text from public.tournaments where id = %L', current_setting('tests.copy'))), 'false', 'copie : réglage recopié');
select tests.expect_equal((select count(*)::text from public.payment_receipts where tournament_id = current_setting('tests.copy')::uuid), '0', 'copie : aucun reçu');
set role authenticated;
select tests.login(:'orga');
select set_config('tests.cd', (select id::text from public.draws where tournament_id = current_setting('tests.copy')::uuid), false);
select set_config('tests.cp', public.record_payment(tests.team('tests.cd', 1), 1000, 'cash', current_date, null, false)::text, false);
select tests.expect_equal(tests.val(format('select receipt_number from public.payments where id = %L', current_setting('tests.cp'))), 'MLA-0001', 'copie : sa propre numérotation (Masters du Lac)');

-- ============ Conservation : 1 an après la fin du tournoi ============
reset role;
select tests.expect_equal((public.retention_nightly() ->> 'payment_receipts'), '0', 'nuit : tournoi en cours, reçus gardés');
alter table public.tournaments disable trigger user;
update public.tournaments set starts_on = current_date - 400, ends_on = current_date - 399 where id = current_setting('tests.t')::uuid;
alter table public.tournaments enable trigger user;
select set_config('tests.n_rec', (select count(*)::text from public.payment_receipts where tournament_id = current_setting('tests.t')::uuid), false);
select tests.expect_equal((public.retention_nightly() ->> 'payment_receipts'), current_setting('tests.n_rec'), 'nuit : reçus supprimés 1 an après la fin');
select tests.expect_equal((select count(*)::text from public.notification_deliveries where tournament_id = current_setting('tests.t')::uuid and payment_receipt_id is not null), '0', 'nuit : envois des reçus supprimés');
select tests.expect_equal((select count(*)::text from public.payments where tournament_id = current_setting('tests.t')::uuid and receipt_number like 'OPL-%'), '8', 'paiements et numéros gardés');

-- ============ Suppression du tournoi ============
set role authenticated;
select tests.login(:'orga');
select public.resend_payment_receipt(current_setting('tests.cp')::uuid);
reset role;
delete from public.tournaments where id = current_setting('tests.copy')::uuid;
select tests.expect_equal((select count(*)::text from public.payment_receipts where tournament_id = current_setting('tests.copy')::uuid), '0', 'tournoi supprimé : reçus supprimés');
select tests.expect_equal((select count(*)::text from private.receipt_counters where tournament_id = current_setting('tests.copy')::uuid), '0', 'tournoi supprimé : compteur supprimé');

select 'REÇUS : tous les tests passent' as resultat;
