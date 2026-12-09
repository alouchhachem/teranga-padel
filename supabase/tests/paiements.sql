-- Tests du suivi des paiements : monnaie et prix par tableau (par équipe / par joueur, franc CFA sans décimales),
-- paiements (acompte, solde, correction, annulation, « remettre à pas payé »), exonération, droits (organisateur et
-- co-organisateurs y compris par lien ; refus pour arbitre, arbitre par lien, joueur, visiteur, autre organisateur,
-- accès par lien expiré), écriture directe interdite, prix publics (get_entry_fees), équipe et tableau supprimés
-- (paiements gardés, à rembourser), monnaie figée par les paiements, duplication (prix et monnaie copiés, pas les
-- paiements), suppression du compte de l'auteur (auteur à null, prénom gardé), temps réel.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/paiements.sql
-- Chaque échec lève une erreur ; « PAIEMENTS : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1
set timezone to 'Africa/Dakar';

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
grant execute on all functions in schema tests to anon, authenticated, service_role;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set marc '00000000-0000-4000-8000-0000000000a2'
\set joueur '00000000-0000-4000-8000-0000000000b1'
\set orga2 '00000000-0000-4000-8000-0000000000c1'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
  (:'orga', 'orga@test.fr', '{"display_name":"Olivia Orga"}', false),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Camille Co"}', false),
  (:'sofia', null, '{}', true),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arthur Arbitre"}', false),
  (:'marc', null, '{}', true),
  (:'joueur', 'joueur@test.fr', '{"display_name":"Jules Joueur"}', false),
  (:'orga2', 'orga2@test.fr', '{"display_name":"Autre Orga"}', false);

-- ============ Tournoi : P500 (double, par équipe), U11 (équipes, par joueur), Loisir (gratuit) ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament('Open des paiements (test)', 'padel', null, current_date, current_date + 1,
  'Club', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d1', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'P500 H', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select set_config('tests.d2', public.save_draw(current_setting('tests.t')::uuid, null,
  jsonb_build_object('name', 'Loisir', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select public.save_team(current_setting('tests.d1')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', p[1], 'seed', null), jsonb_build_object('full_name', p[2], 'seed', null)))
from (values (array['Lambert', 'Roche']), (array['Martin', 'Roux']), (array['Sy', 'Diop'])) v (p);
reset role;
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer', null, false, now()),
  (current_setting('tests.t')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now()),
  (current_setting('tests.t')::uuid, :'arbitre', 'referee', null, false, now()),
  (current_setting('tests.t')::uuid, :'marc', 'referee', 'Marc', true, now());
update public.teams set registered_by = :'joueur' where id = tests.team('tests.d1', 1);

-- Monnaie par défaut, tableau gratuit par défaut.
select tests.expect_equal(tests.val(format('select currency from public.tournaments where id = %L', current_setting('tests.t'))), 'EUR', 'monnaie par défaut : euro');
select tests.expect_equal(tests.val(format('select coalesce(entry_fee::text, ''gratuit'') || '' '' || entry_fee_per from public.draws where id = %L', current_setting('tests.d1'))),
  'gratuit team', 'tableau gratuit par défaut');

-- ============ Tarifs : refus ============
set role anon;
select tests.login(null);
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', ''[]'')', current_setting('tests.t')), 'visiteur : tarifs', 'permission denied');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', ''[]'')', current_setting('tests.t')), 'arbitre : tarifs', 'Seuls l''organisateur et les co-organisateurs gèrent les paiements.');
select tests.login(:'marc', true);
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', ''[]'')', current_setting('tests.t')), 'arbitre par lien : tarifs', 'Seuls l''organisateur');
select tests.login(:'joueur');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', ''[]'')', current_setting('tests.t')), 'joueur : tarifs', 'Seuls l''organisateur');
select tests.login(:'orga2');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', ''[]'')', current_setting('tests.t')), 'autre organisateur : tarifs', 'Seuls l''organisateur');

-- ============ Tarifs : organisateur ============
select tests.login(:'orga');
select tests.expect_error(format('select public.set_payment_settings(%L, ''JPY'', ''[]'')', current_setting('tests.t')), 'monnaie inconnue', 'Monnaie inconnue.');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', %L)', current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 0, 'per', 'team'))), 'prix nul refusé', 'Montant invalide.');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', %L)', current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 20, 'per', 'pair'))), 'unité inconnue', 'Prix : par équipe ou par joueur.');
select tests.expect_error(format('select public.set_payment_settings(%L, ''XOF'', %L)', current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 12.5, 'per', 'team'))), 'franc CFA : pas de décimales', 'cette monnaie n''a pas de décimales');
select public.set_payment_settings(current_setting('tests.t')::uuid, 'EUR',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 40.5, 'per', 'team')));
select tests.expect_equal(tests.val(format('select entry_fee::text || '' '' || entry_fee_per from public.draws where id = %L', current_setting('tests.d1'))), '40.50 team', 'prix par équipe enregistré');
-- Passer au franc CFA avec un prix à décimales : refusé (rien n'est changé).
select tests.expect_error(format('select public.set_payment_settings(%L, ''XOF'', ''[]'')', current_setting('tests.t')), 'franc CFA : prix existant à décimales', 'pas de décimales');
select tests.expect_equal(tests.val(format('select currency from public.tournaments where id = %L', current_setting('tests.t'))), 'EUR', 'refus : monnaie inchangée');
-- Prix entier et franc CFA dans la même demande : accepté.
select public.set_payment_settings(current_setting('tests.t')::uuid, 'XOF',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 10000, 'per', 'player')));
select tests.expect_equal(tests.val(format('select t.currency || '' '' || d.entry_fee::text || '' '' || d.entry_fee_per from public.draws d join public.tournaments t on t.id = d.tournament_id where d.id = %L', current_setting('tests.d1'))),
  'XOF 10000.00 player', 'franc CFA et prix par joueur');
-- Écriture directe dans le tableau (règle des tableaux) : décimales refusées par le déclencheur.
select tests.expect_error(format('update public.draws set entry_fee = 10.5 where id = %L', current_setting('tests.d1')), 'déclencheur : décimales en franc CFA', 'pas de décimales');
-- Co-organisatrice par lien (session anonyme) : peut régler les tarifs.
select tests.login(:'sofia', true);
select public.set_payment_settings(current_setting('tests.t')::uuid, 'EUR',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 20, 'per', 'player')));
select tests.expect_equal(tests.val(format('select currency from public.tournaments where id = %L', current_setting('tests.t'))), 'EUR', 'co-organisatrice par lien : monnaie changée');
-- Tableau d'un autre tournoi : refusé.
select tests.login(:'orga2');
select set_config('tests.t2', public.create_tournament('Autre open (test)', 'padel', null, current_date, current_date + 1,
  'Club', 'Annecy', 'public', array['T1'], '09:00', '18:00')::text, false);
select tests.login(:'orga');
select tests.expect_error(format('select public.set_payment_settings(%L, ''EUR'', %L)', current_setting('tests.t'),
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.t2'), 'amount', 20, 'per', 'team'))), 'tableau d''un autre tournoi', 'Tableau introuvable.');

-- ============ Prix publics ============
reset role;
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_entry_fees((select public_slug from public.tournaments where id = current_setting('tests.t')::uuid))::text,
  jsonb_build_object('currency', 'EUR', 'fees', jsonb_build_object(current_setting('tests.d1'), jsonb_build_object('amount', 20.00, 'per', 'player')))::text,
  'prix publics : monnaie et tableaux payants seulement');
reset role;
select tests.expect_equal(public.get_entry_fees((select public_slug from public.tournaments where id = current_setting('tests.t2')::uuid))::text, null, 'tournoi en brouillon : pas de prix publics');
set role anon;
select tests.expect_equal(public.get_entry_fees('inconnu')::text, null, 'adresse inconnue');

-- ============ Paiements : refus ============
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'')', tests.team('tests.d1', 1)), 'visiteur : paiement', 'permission denied');
select tests.expect_error('select count(*) from public.payments', 'visiteur : lecture des paiements', 'permission denied');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'')', tests.team('tests.d1', 1)), 'arbitre : paiement', 'Seuls l''organisateur');
select tests.login(:'marc', true);
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'')', tests.team('tests.d1', 1)), 'arbitre par lien : paiement', 'Seuls l''organisateur');
select tests.login(:'joueur');
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'')', tests.team('tests.d1', 1)), 'joueur de l''équipe : paiement', 'Seuls l''organisateur');
select tests.login(:'orga2');
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'')', tests.team('tests.d1', 1)), 'autre organisateur : paiement', 'Seuls l''organisateur');
select tests.expect_error('select public.record_payment(gen_random_uuid(), 20, ''cash'')', 'équipe inconnue', 'Seuls l''organisateur');

-- ============ Paiements : validation ============
select tests.login(:'orga');
select tests.expect_error(format('select public.record_payment(%L, 0, ''cash'')', tests.team('tests.d1', 1)), 'montant nul', 'Montant invalide.');
select tests.expect_error(format('select public.record_payment(%L, 20000000, ''cash'')', tests.team('tests.d1', 1)), 'montant trop grand', 'Montant invalide.');
select tests.expect_error(format('select public.record_payment(%L, 20, ''bitcoin'')', tests.team('tests.d1', 1)), 'moyen inconnu', 'Moyen de paiement inconnu.');
select tests.expect_error(format('select public.record_payment(%L, 20, ''online'')', tests.team('tests.d1', 1)), 'en ligne : jamais saisi à la main', 'Moyen de paiement inconnu.');
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'', current_date + 10)', tests.team('tests.d1', 1)), 'date future', 'Date de paiement invalide.');
select tests.expect_error(format('select public.record_payment(%L, 20, ''cash'', null, %L)', tests.team('tests.d1', 1), repeat('x', 201)), 'note trop longue', 'Note : 200 caractères au plus.');
select tests.expect_error(format('select public.record_payment(%L, 12.345, ''cash'')', tests.team('tests.d1', 1)), 'trois décimales', 'pas de décimales');

-- ============ Paiements : acompte, solde, co-organisateurs ============
select set_config('tests.p1', public.record_payment(tests.team('tests.d1', 1), 20, 'cash', current_date - 1, '  reçu n° 12  ')::text, false);
select tests.login(:'sofia', true);
select set_config('tests.p2', public.record_payment(tests.team('tests.d1', 1), 20, 'mobile_money')::text, false);
select tests.login(:'coorga');
select set_config('tests.p3', public.record_payment(tests.team('tests.d1', 2), 15.5, 'card')::text, false);
select tests.expect_equal(tests.val(format('select team_label || '' | '' || draw_label || '' | '' || amount || '' | '' || method || '' | '' || note || '' | '' || created_by_name || '' | '' || paid_on from public.payments where id = %L', current_setting('tests.p1'))),
  'Lambert / Roche | P500 H | 20.00 | cash | reçu n° 12 | Olivia Orga | ' || (current_date - 1), 'acompte : équipe, tableau, montant, moyen, note, auteur, date');
select tests.expect_equal(tests.val(format('select created_by_name || '' '' || paid_on from public.payments where id = %L', current_setting('tests.p2'))), 'Sofia ' || current_date, 'prénom de la co-organisatrice par lien, date du jour');
select tests.expect_equal(tests.val(format('select created_by_name from public.payments where id = %L', current_setting('tests.p3'))), 'Camille Co', 'nom du profil du co-organisateur');

-- Lecture : organisateur et co-organisateurs (y compris par lien) ; personne d'autre.
select tests.login(:'orga');
select tests.expect_equal((select count(*) from public.payments)::text, '3', 'organisateur : voit les paiements');
select tests.login(:'sofia', true);
select tests.expect_equal((select count(*) from public.payments)::text, '3', 'co-organisatrice par lien : voit les paiements');
select tests.login(:'arbitre');
select tests.expect_equal((select count(*) from public.payments)::text, '0', 'arbitre : ne voit aucun paiement');
select tests.login(:'marc', true);
select tests.expect_equal((select count(*) from public.payments)::text, '0', 'arbitre par lien : ne voit aucun paiement');
select tests.login(:'joueur');
select tests.expect_equal((select count(*) from public.payments)::text, '0', 'joueur : ne voit aucun paiement');
select tests.login(:'orga2');
select tests.expect_equal((select count(*) from public.payments)::text, '0', 'autre organisateur : ne voit aucun paiement');

-- Écriture directe : interdite à tous, même à l'organisateur.
select tests.login(:'orga');
select tests.expect_error(format('insert into public.payments (tournament_id, team_label, draw_label, amount, method) values (%L, ''x'', ''y'', 5, ''cash'')', current_setting('tests.t')),
  'insertion directe', 'permission denied');
select tests.expect_error(format('update public.payments set amount = 1 where id = %L', current_setting('tests.p1')), 'modification directe', 'permission denied');
select tests.expect_error(format('delete from public.payments where id = %L', current_setting('tests.p1')), 'suppression directe', 'permission denied');
select tests.expect_error(format('insert into public.team_payment_waivers (team_id, tournament_id) values (%L, %L)', tests.team('tests.d1', 3), current_setting('tests.t')),
  'exonération directe', 'permission denied');

-- ============ Correction, annulation, exonération ============
select tests.login(:'arbitre');
select tests.expect_error(format('select public.update_payment(%L, 1, ''cash'', current_date)', current_setting('tests.p1')), 'arbitre : correction', 'Seuls l''organisateur');
select tests.expect_error(format('select public.cancel_payment(%L)', current_setting('tests.p1')), 'arbitre : annulation', 'Seuls l''organisateur');
select tests.expect_error(format('select public.reset_team_payments(%L)', tests.team('tests.d1', 1)), 'arbitre : remettre à pas payé', 'Seuls l''organisateur');
select tests.expect_error(format('select public.set_team_payment_waived(%L, true)', tests.team('tests.d1', 3)), 'arbitre : exonération', 'Seuls l''organisateur');
select tests.login(:'orga');
select public.update_payment(current_setting('tests.p3')::uuid, 16, 'cheque', current_date, null);
select tests.expect_equal(tests.val(format('select amount || '' '' || method || '' '' || coalesce(note, ''-'') || '' '' || updated_by_name from public.payments where id = %L', current_setting('tests.p3'))),
  '16.00 cheque - Olivia Orga', 'paiement corrigé (auteur de la correction)');
select public.cancel_payment(current_setting('tests.p3')::uuid);
select tests.expect_equal(tests.val(format('select cancel_reason || '' '' || cancelled_by_name || '' '' || (cancelled_at is not null) from public.payments where id = %L', current_setting('tests.p3'))),
  'cancelled Olivia Orga true', 'paiement annulé, gardé dans l''historique');
select tests.expect_error(format('select public.update_payment(%L, 1, ''cash'', current_date)', current_setting('tests.p3')), 'paiement annulé : plus de correction', 'Ce paiement est annulé.');
select tests.expect_error(format('select public.cancel_payment(%L, ''perdu'')', current_setting('tests.p1')), 'motif inconnu', 'Motif d''annulation inconnu.');
select public.set_team_payment_waived(tests.team('tests.d1', 3), true);
select tests.login(:'coorga');
select tests.expect_equal((select waived::text || ' ' || waived_by_name from public.team_payment_waivers where team_id = tests.team('tests.d1', 3)), 'true Olivia Orga', 'équipe offerte');
select public.set_team_payment_waived(tests.team('tests.d1', 3), false);
select tests.expect_equal((select waived::text || ' ' || waived_by_name from public.team_payment_waivers where team_id = tests.team('tests.d1', 3)), 'false Camille Co', 'exonération retirée');
select tests.login(:'arbitre');
select tests.expect_equal((select count(*) from public.team_payment_waivers)::text, '0', 'arbitre : ne voit pas les exonérations');

-- Monnaie figée par un paiement actif (même en écriture directe sur le tournoi).
select tests.login(:'orga');
select tests.expect_error(format('select public.set_payment_settings(%L, ''GBP'', ''[]'')', current_setting('tests.t')), 'monnaie figée', 'La monnaie ne peut plus être changée');
select tests.expect_error(format('update public.tournaments set currency = ''GBP'' where id = %L', current_setting('tests.t')), 'monnaie figée (écriture directe)', 'La monnaie ne peut plus être changée');
-- Les prix restent modifiables.
select public.set_payment_settings(current_setting('tests.t')::uuid, 'EUR',
  jsonb_build_array(jsonb_build_object('draw_id', current_setting('tests.d1'), 'amount', 25, 'per', 'player')));

-- Remettre à pas payé : tous les paiements actifs de l'équipe annulés.
select tests.login(:'sofia', true);
select tests.expect_equal(public.reset_team_payments(tests.team('tests.d1', 2))::text, '0', 'équipe sans paiement actif');
select set_config('tests.p4', public.record_payment(tests.team('tests.d1', 2), 50, 'transfer')::text, false);
select tests.expect_equal(public.reset_team_payments(tests.team('tests.d1', 2))::text, '1', 'remettre à pas payé : un paiement annulé');
select tests.expect_equal(tests.val(format('select cancelled_by_name from public.payments where id = %L', current_setting('tests.p4'))), 'Sofia', 'annulé par la co-organisatrice');

-- ============ Accès par lien expiré (lendemain de la fin du tournoi passé) ============
select tests.login(:'orga');
select set_config('tests.t4', public.create_tournament('Open passé (test)', 'padel', null, current_date - 10, current_date - 9,
  'Club', 'Dakar', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d4', public.save_draw(current_setting('tests.t4')::uuid, null,
  jsonb_build_object('name', 'P100', 'kind', 'double', 'starts_on', current_date - 10, 'ends_on', current_date - 9, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select public.save_team(current_setting('tests.d4')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Ana', 'seed', null), jsonb_build_object('full_name', 'Bea', 'seed', null)));
select public.record_payment(tests.team('tests.d4', 1), 30, 'cash', current_date - 10);
reset role;
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at)
values (current_setting('tests.t4')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now() - interval '10 days');
set role authenticated;
select tests.login(:'sofia', true);
select tests.expect_equal((select count(*) from public.payments where tournament_id = current_setting('tests.t4')::uuid)::text, '0', 'lien expiré : paiements invisibles');
select tests.expect_error(format('select public.record_payment(%L, 5, ''cash'')', tests.team('tests.d4', 1)), 'lien expiré : paiement refusé', 'Seuls l''organisateur');
select tests.login(:'orga');
select tests.expect_equal((select count(*) from public.payments where tournament_id = current_setting('tests.t4')::uuid)::text, '1', 'organisateur : accès permanent');

-- ============ Duplication : prix et monnaie, pas les paiements ============
select tests.login(:'orga');
select set_config('tests.copy', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Open des paiements 2027 (test)', current_date + 7, true)::text, false);
select tests.expect_equal(tests.val(format('select currency from public.tournaments where id = %L', current_setting('tests.copy'))), 'EUR', 'copie : monnaie');
select tests.expect_equal(tests.val(format('select string_agg(name || '' '' || coalesce(entry_fee::text, ''gratuit'') || '' '' || entry_fee_per, '', '' order by name) from public.draws where tournament_id = %L', current_setting('tests.copy'))),
  'Loisir gratuit team, P500 H 25.00 player', 'copie : prix des tableaux');
select tests.expect_equal(tests.val(format('select count(*) from public.payments where tournament_id = %L', current_setting('tests.copy'))), '0', 'copie : aucun paiement');
select tests.expect_equal(tests.val(format('select count(*) from public.team_payment_waivers where tournament_id = %L', current_setting('tests.copy'))), '0', 'copie : aucune exonération');
reset role;
-- Copie d'un tournoi en franc CFA : prix entiers acceptés par le déclencheur.
update public.tournaments set currency = 'XOF' where id = current_setting('tests.copy')::uuid;
set role authenticated;
select tests.login(:'orga');
select set_config('tests.copy2', public.duplicate_tournament(current_setting('tests.copy')::uuid, 'Open CFA (test)', current_date + 14, false)::text, false);
select tests.expect_equal(tests.val(format('select currency from public.tournaments where id = %L', current_setting('tests.copy2'))), 'XOF', 'copie : franc CFA');

-- ============ Équipe et tableau supprimés : paiements gardés (à rembourser) ============
select tests.login(:'joueur');
select public.withdraw_registration(tests.team('tests.d1', 1));
select tests.login(:'orga');
select tests.expect_equal((select count(*)::text || ' ' || bool_and(team_id is null)::text || ' ' || min(team_label) from public.payments where id in (current_setting('tests.p1')::uuid, current_setting('tests.p2')::uuid)),
  '2 true Lambert / Roche', 'équipe retirée : paiements gardés, nom gardé');
select public.cancel_payment(current_setting('tests.p2')::uuid, 'refunded');
select tests.expect_equal(tests.val(format('select cancel_reason from public.payments where id = %L', current_setting('tests.p2'))), 'refunded', 'remboursé');
select set_config('tests.p5', public.record_payment(tests.team('tests.d1', 2), 10, 'other')::text, false);
reset role;
delete from public.draws where id = current_setting('tests.d1')::uuid;
select tests.expect_equal(tests.val(format('select (team_id is null and draw_id is null)::text || '' '' || team_label || '' | '' || draw_label from public.payments where id = %L', current_setting('tests.p5'))),
  'true Martin / Roux | P500 H', 'tableau supprimé : paiement gardé avec ses noms');

-- ============ Suppression du compte de l'auteur ============
set role authenticated;
select tests.login(:'coorga');
select public.delete_my_account('{}'::jsonb);
reset role;
select tests.expect_equal(tests.val(format('select (created_by is null)::text || '' '' || created_by_name from public.payments where id = %L', current_setting('tests.p3'))),
  'true Camille Co', 'compte supprimé : auteur à null, nom gardé');
select tests.expect_equal((select count(*)::text from public.payments where tournament_id = current_setting('tests.t')::uuid), '5', 'paiements gardés dans le tournoi');
-- Clés étrangères vers les comptes : toutes en « set null ».
select tests.expect_equal((
  select string_agg(c.conrelid::regclass || '.' || a.attname || '=' || c.confdeltype::text, ', ' order by c.conrelid::regclass::text, a.attname)
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.conrelid in ('public.payments'::regclass, 'public.team_payment_waivers'::regclass)),
  'payments.created_by=n, team_payment_waivers.waived_by=n', 'clés étrangères des auteurs : set null');

-- ============ Tournoi supprimé : paiements supprimés avec lui ============
delete from public.tournaments where id = current_setting('tests.t')::uuid;
select tests.expect_equal((select count(*)::text from public.payments where tournament_id = current_setting('tests.t')::uuid), '0', 'tournoi supprimé : paiements supprimés');

-- ============ Temps réel ============
select tests.expect_equal((select string_agg(tablename, ',' order by tablename) from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('payments', 'team_payment_waivers')),
  'payments,team_payment_waivers', 'temps réel : paiements et exonérations publiés');

select 'PAIEMENTS : tous les tests passent' as resultat;
