-- Tests des relances de paiement : réglages « Tarifs et relances » (droits, validations), date de validation des
-- équipes (posée par la base), montants et dates écrits par la base dans 6 langues, relance manuelle (droits :
-- organisateur, co-organisateur par lien ; refus pour arbitre, arbitre par lien, joueur, visiteur, autre
-- organisateur), destinataires et canaux (compte → notification + e-mail, e-mail seulement, sans compte → e-mail de
-- contact, sans contact → téléphone), équipes non dues (payée, offerte, en attente, tableau gratuit), une relance par
-- 24 h, limite par heure, e-mails vers leur propre route (jetons à usage unique, jamais repris par la route des
-- appels), réponses d'Expo (pas d'e-mail de secours en double), historique, désinscription par lien, relances
-- automatiques (10:00, étapes, une fois, publié seulement), duplication (réglages, date limite décalée ou oubliée,
-- jamais l'historique), suppression de l'équipe, du compte de l'auteur et du tournoi, « Comment payer » public.
-- Sur un Postgres nu (pg_net simulé ci-dessous) :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/relances.sql
-- Chaque échec lève une erreur ; « RELANCES : tous les tests passent » à la fin.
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
-- Résultats d'un envoi « équipe:statut », triés par équipe.
create function tests.results(p jsonb) returns text
language sql as $$
  select string_agg((r ->> 'label') || ':' || (r ->> 'status'), ' | ' order by r ->> 'label') from jsonb_array_elements(p -> 'results') r
$$;
grant execute on all functions in schema tests to anon, authenticated;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set marc '00000000-0000-4000-8000-0000000000a2'
\set lion '00000000-0000-4000-8000-0000000000b1'
\set smash '00000000-0000-4000-8000-0000000000b2'
\set orga2 '00000000-0000-4000-8000-0000000000c1'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
  (:'orga', 'orga@test.fr', '{"display_name":"Olivia Orga"}', false),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Camille Co"}', false),
  (:'sofia', null, '{}', true),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arthur Arbitre"}', false),
  (:'marc', null, '{}', true),
  (:'lion', 'lion@test.fr', '{"display_name":"Lamine Lion"}', false),
  (:'smash', 'smash@test.fr', '{"display_name":"Sokhna Smash"}', false),
  (:'orga2', 'orga2@test.fr', '{"display_name":"Autre Orga"}', false);

-- ============ Montants et dates écrits par la base ============
select tests.expect_equal(private.format_money(20000, 'XOF', 'fr'), U&'20\202F000\00A0F\202FCFA', 'fr : 20 000 F CFA');
select tests.expect_equal(private.format_money(5, 'XOF', 'fr'), U&'5\00A0F\202FCFA', 'fr : 5 F CFA');
select tests.expect_equal(private.format_money(1234.5, 'EUR', 'en'), '€1,234.50', 'en : €1,234.50');
select tests.expect_equal(private.format_money(1234567.5, 'EUR', 'de'), U&'1.234.567,50\00A0€', 'de : 1.234.567,50 €');
select tests.expect_equal(private.format_money(2000, 'EUR', 'es'), U&'2000\00A0€', 'es : pas de séparateur à 4 chiffres');
select tests.expect_equal(private.format_money(20000, 'EUR', 'es'), U&'20.000\00A0€', 'es : 20.000 €');
select tests.expect_equal(private.format_money(20000, 'PLN', 'pl'), U&'20\00A0000\00A0zł', 'pl : 20 000 zł');
select tests.expect_equal(private.format_money(20, 'EUR', 'nl'), U&'€\00A020', 'nl : € 20');
select tests.expect_equal(private.format_money(20, 'EUR', 'xx'), U&'20\00A0€', 'langue inconnue : français');
select tests.expect_equal(private.format_day_month(date '2026-11-14', 'fr'), '14 novembre', 'fr : 14 novembre');
select tests.expect_equal(private.format_day_month(date '2026-11-14', 'es'), '14 de noviembre', 'es : 14 de noviembre');
select tests.expect_equal(private.format_day_month(date '2026-03-01', 'de'), '1. März', 'de : 1. März');
select tests.expect_equal(private.format_day_month(date '2026-11-14', 'pl'), '14 listopada', 'pl : génitif');

-- ============ Tournoi publié (franc CFA) : P250 Mixte payant (10 000 par joueur), Loisir gratuit ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament('Open des relances (test)', 'padel', null, current_date + 10, current_date + 11,
  'Club', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P250 Mixte', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 12,
    'pool_count', 2, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select set_config('tests.free', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'Loisir', 'kind', 'double', 'starts_on', current_date + 10, 'ends_on', current_date + 11, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select public.set_payment_settings(current_setting('tests.t')::uuid, 'XOF',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d'), 'amount', 10000, 'per', 'player')));
-- 1 Les Lions du Lac (compte, anglais, téléphone), 2 Team Baobab (sans compte, e-mail), 3 Smash Dakar (compte sans
-- téléphone), 4 Kane / Mbaye (payée), 5 Les Almadies (sans compte, téléphone seulement), 6 Fall / Thiam (offerte),
-- 7 Ndiaye / Sow (saisie, aucun contact)
select public.save_team(current_setting('tests.d')::uuid, null, v.name, null,
  jsonb_build_array(jsonb_build_object('full_name', v.p[1], 'seed', null), jsonb_build_object('full_name', v.p[2], 'seed', null)))
from (values ('Les Lions du Lac', array['Lamine', 'Lo']), ('Team Baobab', array['Fatou', 'Awa']), ('Smash Dakar', array['Sokhna', 'Seydou']),
  (null, array['Kane', 'Mbaye']), ('Les Almadies', array['Alioune', 'Abdou']), (null, array['Fall', 'Thiam']), (null, array['Ndiaye', 'Sow'])) v (name, p);
select public.save_team(current_setting('tests.free')::uuid, null, 'Loisirs FC', null, '[{"full_name":"A","seed":null},{"full_name":"B","seed":null}]');
reset role;
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', null, false, now()),
  (current_setting('tests.t')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now()),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee', null, false, now()),
  (current_setting('tests.t')::uuid, :'marc', 'referee', 'Marc', true, now());
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
update public.teams set registered_by = :'lion' where id = tests.team('tests.d', 1);
update public.teams set registered_by = :'smash' where id = tests.team('tests.d', 3);
update public.profiles set locale = 'en' where id = :'lion';
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[lion-telephone-1]', :'lion', 'ios');
insert into public.team_contacts (team_id, draw_id, email, phone, locale) values
  (tests.team('tests.d', 2), current_setting('tests.d')::uuid, 'delivered+baobab@resend.dev', null, 'fr'),
  (tests.team('tests.d', 5), current_setting('tests.d')::uuid, null, '+221 76 000 00 00', 'fr');

-- ============ Date de validation : posée par la base ============
select tests.expect_equal(tests.val(format('select (confirmed_at is not null)::text from public.teams where id = %L', tests.team('tests.d', 1))), 'true', 'équipe saisie confirmée : validée maintenant');
update public.teams set status = 'pending' where id = tests.team('tests.d', 7);
select tests.expect_equal(tests.val(format('select coalesce(confirmed_at::text, ''null'') from public.teams where id = %L', tests.team('tests.d', 7))), 'null', 'en attente : pas de date de validation');
update public.teams set confirmed_at = now() - interval '9 days' where id = tests.team('tests.d', 7);
select tests.expect_equal(tests.val(format('select coalesce(confirmed_at::text, ''null'') from public.teams where id = %L', tests.team('tests.d', 7))), 'null', 'date de validation non modifiable');
update public.teams set status = 'confirmed' where id = tests.team('tests.d', 7);
select tests.expect_equal(tests.val(format('select (confirmed_at > now() - interval ''1 minute'')::text from public.teams where id = %L', tests.team('tests.d', 7))), 'true', 'validation : date posée');
update public.teams set name = 'Ndiaye / Sow' where id = tests.team('tests.d', 7);
select tests.expect_equal(tests.val(format('select (confirmed_at > now() - interval ''1 minute'')::text from public.teams where id = %L', tests.team('tests.d', 7))), 'true', 'autre modification : date gardée');

-- Paiements : Baobab 10 000 (partiel), Kane / Mbaye 20 000 (payé), Fall / Thiam offerte.
set role authenticated;
select tests.login(:'orga');
select public.record_payment(tests.team('tests.d', 2), 10000, 'mobile_money', current_date, null);
select public.record_payment(tests.team('tests.d', 4), 20000, 'cash', current_date, null);
select public.set_team_payment_waived(tests.team('tests.d', 6), true);

-- ============ Tables et fonctions réservées ============
select tests.expect_error('select * from public.payment_reminders', 'historique illisible directement', 'permission denied');
select tests.expect_error('select * from public.payment_reminder_optouts', 'désinscriptions illisibles', 'permission denied');
select tests.expect_error(format('insert into public.payment_reminder_optouts (team_id, tournament_id) values (%L, %L)', tests.team('tests.d', 1), current_setting('tests.t')), 'désinscription directe refusée', 'permission denied');
select tests.expect_error('select public.run_payment_reminders()', 'relances automatiques : pg_cron seulement', 'permission denied');
select tests.expect_error('select private.format_money(1, ''EUR'', ''fr'')', 'fonctions privées', 'permission denied');

-- ============ Réglages « Tarifs et relances » ============
select tests.login(:'arbitre');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, ''x'', null, ''{}'')', current_setting('tests.t')), 'arbitre : réglages', 'Seuls l''organisateur et les co-organisateurs gèrent les paiements.');
select tests.login(:'marc', true);
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, ''x'', null, ''{}'')', current_setting('tests.t')), 'arbitre par lien : réglages', 'Seuls l''organisateur');
select tests.login(:'lion');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, ''x'', null, ''{}'')', current_setting('tests.t')), 'joueur : réglages', 'Seuls l''organisateur');
select tests.login(:'orga2');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, ''x'', null, ''{}'')', current_setting('tests.t')), 'autre organisateur : réglages', 'Seuls l''organisateur');
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, ''x'', null, ''{}'')', current_setting('tests.t')), 'visiteur : réglages', 'permission denied');
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, %L, null, ''{}'')', current_setting('tests.t'), repeat('x', 501)), 'comment payer : 500 caractères', '500 caractères au plus');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, null, null, ''{tomorrow}'')', current_setting('tests.t')), 'étape inconnue', 'Relance automatique inconnue.');
select tests.expect_error(format('select public.set_payment_reminder_settings(%L, null, ''1990-01-01'', ''{}'')', current_setting('tests.t')), 'date limite invalide', 'Date limite de paiement invalide.');
select tests.login(:'sofia', true);
select public.set_payment_reminder_settings(current_setting('tests.t')::uuid,
  '  Wave ou Orange Money au 77 000 00 00 (nom : Club du Lac) · espèces à l''accueil du club.  ', (current_date + 5), array['week_before', 'two_days_before', 'week_before']);
select tests.expect_equal(tests.val(format('select payment_instructions || '' / '' || (payment_deadline - current_date) || '' / '' || payment_auto_reminders::text from public.tournaments where id = %L', current_setting('tests.t'))),
  'Wave ou Orange Money au 77 000 00 00 (nom : Club du Lac) · espèces à l''accueil du club. / 5 / {two_days_before,week_before}', 'co-organisatrice par lien : réglages enregistrés (espaces retirés, étapes uniques)');

-- « Comment payer » public : prix d'inscription et récapitulatif des e-mails d'inscription.
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_entry_fees((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid)) ->> 'instructions',
  'Wave ou Orange Money au 77 000 00 00 (nom : Club du Lac) · espèces à l''accueil du club.', 'comment payer public');
reset role;
select tests.expect_equal(public.team_mail_summary(tests.team('tests.d', 2)) ->> 'payment_deadline', (current_date + 5)::text, 'récapitulatif : date limite');
select tests.expect_equal(coalesce(public.team_mail_summary((select id from public.teams where draw_id = current_setting('tests.free')::uuid)) ->> 'payment_instructions', 'aucun'), 'aucun', 'tableau gratuit : pas de comment payer');

-- ============ Relance manuelle : droits ============
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[])', current_setting('tests.t'), tests.team('tests.d', 1)), 'arbitre : relance', 'Seuls l''organisateur');
select tests.expect_error(format('select public.get_payment_reminders(%L)', current_setting('tests.t')), 'arbitre : historique', 'Seuls l''organisateur');
select tests.login(:'marc', true);
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[])', current_setting('tests.t'), tests.team('tests.d', 1)), 'arbitre par lien : relance', 'Seuls l''organisateur');
select tests.login(:'lion');
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[])', current_setting('tests.t'), tests.team('tests.d', 1)), 'joueur : relance', 'Seuls l''organisateur');
select tests.expect_error(format('select public.get_payment_reminders(%L)', current_setting('tests.t')), 'joueur : historique', 'Seuls l''organisateur');
select tests.login(:'orga2');
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[])', current_setting('tests.t'), tests.team('tests.d', 1)), 'autre organisateur : relance', 'Seuls l''organisateur');
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[])', current_setting('tests.t'), tests.team('tests.d', 1)), 'visiteur : relance', 'permission denied');
select tests.expect_error(format('select public.get_payment_reminders(%L)', current_setting('tests.t')), 'visiteur : historique', 'permission denied');
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[], ''sms'')', current_setting('tests.t'), tests.team('tests.d', 1)), 'canal inconnu', 'Canal de relance inconnu.');
select tests.expect_error(format('select public.send_payment_reminders(%L, ''{}''::uuid[])', current_setting('tests.t')), 'aucune équipe', 'Choisissez entre 1 et 200 équipes');
select tests.expect_error(format('select public.send_payment_reminders(%L, array[%L]::uuid[], ''email'', %L)', current_setting('tests.t'), tests.team('tests.d', 1), repeat('x', 1001)), 'message trop long', '1000 caractères au plus');

-- Joignabilité avant la relance.
select set_config('tests.over', public.get_payment_reminders(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select string_agg(v ->> 'reach' || ':' || (v ->> 'push') || ':' || coalesce(v ->> 'email', '-') || ':' || coalesce(v ->> 'phone', '-'), ' | ' order by v ->> 'reach', v ->> 'email')
  from jsonb_each(current_setting('tests.over')::jsonb -> 'teams') e (k, v) where k::uuid in (tests.team('tests.d', 1), tests.team('tests.d', 2), tests.team('tests.d', 3), tests.team('tests.d', 5))),
  'account:true:lion@test.fr:- | account:false:smash@test.fr:- | guest:false:delivered+baobab@resend.dev:- | none:false:-:+221 76 000 00 00', 'joignabilité : compte, sans compte, téléphone seulement');
select tests.expect_equal((select count(*)::text from jsonb_object_keys(current_setting('tests.over')::jsonb -> 'teams')), '7', 'seulement les équipes confirmées des tableaux payants');

-- ============ Relance manuelle : toutes les équipes du tableau ============
select set_config('tests.r1', public.send_payment_reminders(current_setting('tests.t')::uuid,
  (select array_agg(id) from public.teams where draw_id in (current_setting('tests.d')::uuid, current_setting('tests.free')::uuid)) || gen_random_uuid(),
  'push_email', null)::text, false);
select tests.expect_equal(tests.results(current_setting('tests.r1')::jsonb),
  'Fall / Thiam:not_due | Kane / Mbaye:not_due | Les Almadies:no_contact | Les Lions du Lac:sent | Loisirs FC:not_due | Ndiaye / Sow:no_contact | Smash Dakar:sent | Team Baobab:sent',
  'relance : 3 envoyées, payées / offertes / gratuites non dues, sans contact');
select tests.expect_equal((select string_agg(r ->> 'status', ',') from jsonb_array_elements(current_setting('tests.r1')::jsonb -> 'results') r where r ->> 'label' is null), 'not_found', 'équipe inconnue : ignorée');
select tests.expect_equal((select r ->> 'phone' from jsonb_array_elements(current_setting('tests.r1')::jsonb -> 'results') r where r ->> 'label' = 'Les Almadies'), '+221 76 000 00 00', 'sans contact : téléphone pour l''organisation');
select tests.expect_equal((select (r ->> 'push') || '/' || (r ->> 'email') from jsonb_array_elements(current_setting('tests.r1')::jsonb -> 'results') r where r ->> 'label' = 'Les Lions du Lac'), 'true/true', 'compte avec l''app : notification + e-mail');
select tests.expect_equal((select (r ->> 'push') || '/' || (r ->> 'email') from jsonb_array_elements(current_setting('tests.r1')::jsonb -> 'results') r where r ->> 'label' = 'Smash Dakar'), 'false/true', 'compte sans l''app : e-mail');
select tests.expect_equal(current_setting('tests.r1')::jsonb ->> 'sent', '3', 'trois relances');
reset role;
-- Historique : montants au moment de la relance, auteur, réglages.
select tests.expect_equal((select string_agg(team_label || ':' || kind || ':' || due || '/' || paid || '/' || remaining || ':' || created_by_name || ':' || (deadline - current_date), ' | ' order by team_label)
  from public.payment_reminders where tournament_id = current_setting('tests.t')::uuid),
  'Les Lions du Lac:manual:20000.00/0.00/20000.00:Olivia Orga:5 | Smash Dakar:manual:20000.00/0.00/20000.00:Olivia Orga:5 | Team Baobab:manual:20000.00/10000.00/10000.00:Olivia Orga:5',
  'historique : dû / payé / reste');
-- Notification des Lions (anglais) vers Expo, ouvre le tournoi.
select tests.expect_equal((select url from net.requests where body::text like '%lion-telephone%'), 'https://exp.host/--/api/v2/push/send', 'notification vers Expo');
select tests.expect_equal((select body -> 0 ->> 'title' from net.requests where body::text like '%lion-telephone%'), '💳 Entry fee due · Open des relances (test)', 'titre en anglais');
select tests.expect_equal((select body -> 0 ->> 'body' from net.requests where body::text like '%lion-telephone%'),
  U&'F\202FCFA\00A020,000 still to pay for Les Lions du Lac, by ' || private.format_day_month(current_date + 5, 'en') || '.', 'texte : reste, équipe, date limite');
select tests.expect_equal((select (body -> 0 -> 'data' ->> 'type') || '/' || (body -> 0 -> 'data' ->> 'slug') from net.requests where body::text like '%lion-telephone%'),
  'payment_reminder/' || (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), 'données : ouvrir le tournoi');
-- E-mails : une requête vers la route des relances (jamais celle des appels), 3 jetons, aucune adresse.
select tests.expect_equal((select count(*)::text from net.requests where url = 'https://tournaone.com/api/relances/emails'), '1', 'e-mails : route des relances');
select tests.expect_equal((select count(*)::text from net.requests where url like '%/api/appels/emails'), '0', 'pas la route des appels');
select tests.expect_equal((select jsonb_array_length(body -> 'secrets')::text from net.requests where url like '%/api/relances/emails'), '3', 'trois jetons');
select tests.expect_equal((select count(*)::text from net.requests where body::text like '%@%'), '0', 'aucune adresse envoyée par la base');

-- ============ Une relance par équipe et par 24 h ============
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.r2', public.send_payment_reminders(current_setting('tests.t')::uuid, array[tests.team('tests.d', 2)], 'email', 'Bonjour {team}, reste {amount}.')::text, false);
select tests.expect_equal(tests.results(current_setting('tests.r2')::jsonb), 'Team Baobab:too_soon', 'deuxième relance dans les 24 h : refusée');
select tests.expect_equal((select ((r ->> 'next_at')::timestamptz - now() between interval '23 hours 59 minutes' and interval '24 hours')::text
  from jsonb_array_elements(current_setting('tests.r2')::jsonb -> 'results') r), 'true', 'prochaine relance possible dans 24 h');
select tests.expect_equal(((public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'teams' -> tests.team('tests.d', 2)::text ->> 'next_at') is not null)::text, 'true', 'fiche équipe : prochaine relance');

-- ============ Échange des jetons par le site ============
reset role;
select set_config('tests.secrets', (select (body -> 'secrets')::text from net.requests where url like '%/api/relances/emails'), false);
set role anon;
select tests.login(null);
select tests.expect_equal(public.take_notification_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, '[]', 'route des appels : jetons des relances refusés');
select tests.expect_equal(public.take_payment_reminder_emails(array[gen_random_uuid()])::text, '[]', 'jeton inconnu : rien');
select set_config('tests.mails', public.take_payment_reminder_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, false);
select tests.expect_equal((select string_agg(m ->> 'email' || ':' || (m ->> 'locale') || ':' || (m ->> 'team') || ':' || (m ->> 'remaining') || ':' || (m ->> 'currency') || ':' || (m ->> 'kind'), ' | ' order by m ->> 'email')
  from jsonb_array_elements(current_setting('tests.mails')::jsonb) m),
  'delivered+baobab@resend.dev:fr:Team Baobab:10000.00:XOF:manual | lion@test.fr:en:Les Lions du Lac:20000.00:XOF:manual | smash@test.fr:fr:Smash Dakar:20000.00:XOF:manual',
  'e-mails : compte ou contact de l''équipe, langue, reste');
select tests.expect_equal((select string_agg(distinct (m ->> 'instructions') || ' / ' || (m ->> 'draw'), ',') from jsonb_array_elements(current_setting('tests.mails')::jsonb) m),
  'Wave ou Orange Money au 77 000 00 00 (nom : Club du Lac) · espèces à l''accueil du club. / P250 Mixte', 'e-mails : comment payer, tableau');
select tests.expect_equal((select count(distinct m ->> 'unsubscribe_token')::text from jsonb_array_elements(current_setting('tests.mails')::jsonb) m where m ->> 'unsubscribe_token' ~ '^[0-9a-f]{64}$'), '3', 'un lien de désinscription par e-mail');
select tests.expect_equal(public.take_payment_reminder_emails(array(select jsonb_array_elements_text(current_setting('tests.secrets')::jsonb)::uuid))::text, '[]', 'jeton à usage unique');
select tests.expect_equal(public.finish_notification_emails((select jsonb_agg(jsonb_build_object('secret', m ->> 'secret', 'sent', true)) from jsonb_array_elements(current_setting('tests.mails')::jsonb) m))::text, '3', 'compte rendu du site');
reset role;
select tests.expect_equal((select count(*)::text from public.payment_reminders where unsubscribe_hash is not null and tournament_id = current_setting('tests.t')::uuid), '3', 'empreinte du lien seulement');

-- Réponse d'Expo : appareil désinscrit → jeton retiré, notification en échec, pas d'e-mail en double.
insert into net._http_response (id, status_code, content)
select id, 200, '{"data":[{"status":"error","details":{"error":"DeviceNotRegistered"}}]}' from net.requests where body::text like '%lion-telephone%';
set role authenticated;
select tests.login(:'orga');
select set_config('tests.over', public.get_payment_reminders(current_setting('tests.t')::uuid)::text, false);
select tests.expect_equal((select string_agg(d ->> 'channel' || ':' || (d ->> 'status') || ':' || coalesce(d ->> 'error', '-'), ' | ')
  from jsonb_array_elements(current_setting('tests.over')::jsonb -> 'teams' -> tests.team('tests.d', 1)::text -> 'history' -> 0 -> 'deliveries') d),
  'push:failed:device_not_registered | email:ok:-', 'historique : notification refusée, e-mail envoyé');
reset role;
select tests.expect_equal((select count(*)::text from public.notification_deliveries where team_id = tests.team('tests.d', 1)), '2', 'pas d''e-mail de secours en double');
select tests.expect_equal((select count(*)::text from public.push_tokens where user_id = :'lion'), '0', 'jeton désinscrit retiré');
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal((select v ->> 'kind' || ':' || (v ->> 'channel') || ':' || (v ->> 'by') || ':' || (v ->> 'remaining')
  from jsonb_array_elements(current_setting('tests.over')::jsonb -> 'teams' -> tests.team('tests.d', 2)::text -> 'history') v),
  'manual:push_email:Olivia Orga:10000.00', 'historique de Baobab');

-- ============ Route du site en erreur (pas encore déployée) : échec propre ============
reset role;
delete from public.payment_reminders where team_id = tests.team('tests.d', 3);
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.results(public.send_payment_reminders(current_setting('tests.t')::uuid, array[tests.team('tests.d', 3)], 'email', 'Bonjour {team}, il reste {amount}.')), 'Smash Dakar:sent', 'e-mail seulement');
reset role;
select tests.expect_equal((select message from public.payment_reminders where team_id = tests.team('tests.d', 3)), 'Bonjour {team}, il reste {amount}.', 'message de l''organisation gardé');
insert into net._http_response (id, status_code, content) select max(id), 404, 'Not found' from net.requests where url like '%/api/relances/emails';
select public.process_notifications();
select tests.expect_equal((select status || ':' || error from public.notification_deliveries where team_id = tests.team('tests.d', 3) and payment_reminder_id is not null and channel = 'email'),
  'failed:email_unavailable', 'route absente : « le service d''e-mail n''a pas répondu »');

-- ============ Désinscription par le lien de l'e-mail ============
set role anon;
select tests.login(null);
select set_config('tests.token', (select m ->> 'unsubscribe_token' from jsonb_array_elements(current_setting('tests.mails')::jsonb) m where m ->> 'team' = 'Team Baobab'), false);
select tests.expect_equal(public.get_payment_reminder_optout('abc')::text, '{"found": false}', 'lien invalide');
select tests.expect_equal(public.get_payment_reminder_optout(repeat('a', 64))::text, '{"found": false}', 'lien inconnu');
select tests.expect_equal((select x ->> 'team' || ' / ' || (x ->> 'tournament') || ' / ' || (x ->> 'opted_out') from (select public.get_payment_reminder_optout(current_setting('tests.token')) x) q),
  'Team Baobab / Open des relances (test) / false', 'page du lien : ouvrir ne change rien');
select tests.expect_equal(public.optout_payment_reminders(repeat('b', 64)) ->> 'status', 'unknown', 'désinscription : lien inconnu');
select tests.expect_equal(public.optout_payment_reminders(current_setting('tests.token')) ->> 'status', 'done', 'désinscription');
select tests.expect_equal(public.optout_payment_reminders(current_setting('tests.token')) ->> 'status', 'done', 'désinscription : deux fois sans erreur');
select tests.expect_equal(public.get_payment_reminder_optout(current_setting('tests.token')) ->> 'opted_out', 'true', 'page du lien : déjà désinscrite');
reset role;
update public.payment_reminders set created_at = created_at - interval '2 days' where team_id = tests.team('tests.d', 2);
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.results(public.send_payment_reminders(current_setting('tests.t')::uuid, array[tests.team('tests.d', 2)])), 'Team Baobab:opted_out', 'désinscrite : plus de relance');
select tests.expect_equal(public.get_payment_reminders(current_setting('tests.t')::uuid) -> 'teams' -> tests.team('tests.d', 2)::text ->> 'opted_out', 'true', 'organisation : relances coupées');

-- ============ Limite par heure et par tournoi ============
reset role;
insert into public.payment_reminders (tournament_id, team_id, team_label, kind, channel, currency, due, paid, remaining, created_at)
select current_setting('tests.t')::uuid, null, 'Ancienne', 'manual', 'email', 'XOF', 1, 0, 1, now() - interval '30 minutes' from generate_series(1, 200);
update public.payment_reminders set created_at = created_at - interval '2 days' where team_id = tests.team('tests.d', 1);
set role authenticated;
select tests.login(:'orga');
select tests.expect_equal(tests.results(public.send_payment_reminders(current_setting('tests.t')::uuid, array[tests.team('tests.d', 1)])), 'Les Lions du Lac:limit', '200 relances par heure');
select tests.expect_equal(public.get_payment_reminders(current_setting('tests.t')::uuid) ->> 'hour_count', '201', 'compteur de la dernière heure');
reset role;
delete from public.payment_reminders where team_label = 'Ancienne';

-- ============ Relances automatiques ============
-- Lions et Smash relancés il y a 2 jours ; Baobab désinscrite.
update public.payment_reminders set created_at = created_at - interval '2 days' where team_id = tests.team('tests.d', 3);
-- Avant 10:00 : rien. J-7 avec l'étape choisie : Lions et Smash (une fois).
select tests.expect_equal(public.run_payment_reminders(((current_date + 3)::timestamp + time '09:59') at time zone 'Europe/Paris')::text, '0', 'avant 10:00 : rien');
set session_replication_role = replica; update public.tournaments set starts_on = current_date + 7, ends_on = current_date + 8 where id = current_setting('tests.t')::uuid; set session_replication_role = origin;
select tests.expect_equal(public.run_payment_reminders((current_date::timestamp + time '09:59') at time zone 'Europe/Paris')::text, '0', 'J-7 avant 10:00 : rien');
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '2', 'J-7 à 10:00 : deux relances');
select tests.expect_equal((select string_agg(team_label || ':' || kind || ':' || coalesce(created_by_name, 'auto') || ':' || coalesce(message, 'défaut'), ' | ' order by team_label)
  from public.payment_reminders where kind <> 'manual' and tournament_id = current_setting('tests.t')::uuid),
  'Les Lions du Lac:week_before:auto:défaut | Smash Dakar:week_before:auto:défaut', 'relances J-7 : texte par défaut, sans auteur');
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '0', 'J-7 : une seule fois');
-- Étape non choisie (jour même) : rien.
update public.payment_reminders set created_at = created_at - interval '3 days' where kind = 'week_before';
set session_replication_role = replica; update public.tournaments set starts_on = current_date, ends_on = current_date + 1 where id = current_setting('tests.t')::uuid; set session_replication_role = origin;
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '0', 'jour même non choisi : rien');
-- 3 jours après la validation (Ndiaye / Sow a un contact maintenant).
set session_replication_role = replica; update public.tournaments set starts_on = current_date + 20, ends_on = current_date + 21, payment_auto_reminders = '{after_confirmation,day_of}' where id = current_setting('tests.t')::uuid; set session_replication_role = origin;
insert into public.team_contacts (team_id, draw_id, email, locale) values (tests.team('tests.d', 7), current_setting('tests.d')::uuid, 'delivered+ndiaye@resend.dev', 'pl');
alter table public.teams disable trigger teams_set_confirmed_at;
update public.teams set confirmed_at = now() - interval '3 days' where id = tests.team('tests.d', 7);
alter table public.teams enable trigger teams_set_confirmed_at;
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '1', '3 jours après la validation');
select tests.expect_equal((select team_label || ':' || kind from public.payment_reminders where kind = 'after_confirmation'), 'Ndiaye / Sow:after_confirmation', 'étape après validation');
-- Tournoi en brouillon : rien.
update public.payment_reminders set created_at = created_at - interval '3 days' where tournament_id = current_setting('tests.t')::uuid;
set session_replication_role = replica; update public.tournaments set status = 'draft', starts_on = current_date, ends_on = current_date + 1 where id = current_setting('tests.t')::uuid; set session_replication_role = origin;
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '0', 'brouillon : pas de relance automatique');
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '3', 'matin du tournoi');
-- Relances désactivées : rien.
update public.payment_reminders set created_at = created_at - interval '3 days' where tournament_id = current_setting('tests.t')::uuid;
delete from public.payment_reminders where kind = 'day_of';
update public.tournaments set payment_auto_reminders = '{}' where id = current_setting('tests.t')::uuid;
select tests.expect_equal(public.run_payment_reminders(greatest(now(), (current_date::timestamp + time '10:00') at time zone 'Europe/Paris'))::text, '0', 'désactivées : rien');

-- ============ Duplication : réglages, date limite décalée (ou oubliée), jamais l'historique ============
update public.tournaments set payment_auto_reminders = '{week_before}', payment_deadline = current_date - 3, starts_on = current_date + 10, ends_on = current_date + 11 where id = current_setting('tests.t')::uuid;
set role authenticated;
select tests.login(:'orga');
select set_config('tests.copy', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open des relances 2', current_date + 364, false)::text, false);
select set_config('tests.copy2', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open des relances 3', current_date - 1, false)::text, false);
reset role;
select tests.expect_equal(tests.val(format('select (payment_instructions is not null) || '' / '' || payment_auto_reminders::text || '' / '' || (payment_deadline - current_date) from public.tournaments where id = %L', current_setting('tests.copy'))),
  'true / {week_before} / 351', 'copie : comment payer, relances auto, date limite décalée');
select tests.expect_equal(tests.val(format('select coalesce(payment_deadline::text, ''aucune'') from public.tournaments where id = %L', current_setting('tests.copy2'))), 'aucune', 'copie : date limite passée oubliée');
select tests.expect_equal((select count(*)::text from public.payment_reminders where tournament_id in (current_setting('tests.copy')::uuid, current_setting('tests.copy2')::uuid)), '0', 'copie : jamais l''historique');

-- ============ Suppressions ============
-- Équipe supprimée : historique gardé (nom), désinscription supprimée.
select set_config('tests.n_hist', (select count(*)::text from public.payment_reminders where team_id = tests.team('tests.d', 2)), false);
delete from public.teams where id = tests.team('tests.d', 2);
select tests.expect_equal((select count(*)::text from public.payment_reminders where team_label = 'Team Baobab' and team_id is null), current_setting('tests.n_hist'), 'équipe supprimée : historique gardé');
select tests.expect_equal((select count(*)::text from public.payment_reminder_optouts where tournament_id = current_setting('tests.t')::uuid), '0', 'équipe supprimée : désinscription supprimée');
-- Compte de l'auteur supprimé : auteur à null, nom gardé.
update public.payment_reminders set created_by = :'coorga', created_by_name = 'Camille Co'
where id = (select id from public.payment_reminders where kind = 'manual' and team_id = tests.team('tests.d', 1) limit 1);
delete from auth.users where id = :'coorga';
select tests.expect_equal((select count(*)::text from public.payment_reminders where created_by_name = 'Camille Co' and created_by is null), '1', 'compte de l''auteur supprimé : nom gardé');
-- Tournoi supprimé : historique, désinscriptions et envois supprimés.
delete from public.tournaments where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select count(*)::text from public.payment_reminders where tournament_id = current_setting('tests.t')::uuid), '0', 'tournoi supprimé : historique supprimé');
select tests.expect_equal((select count(*)::text from public.notification_deliveries where tournament_id = current_setting('tests.t')::uuid), '0', 'tournoi supprimé : envois supprimés');

select 'RELANCES : tous les tests passent' as resultat;
