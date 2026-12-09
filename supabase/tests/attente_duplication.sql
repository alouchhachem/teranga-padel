-- Tests de la liste d'attente automatique et de la duplication d'un tournoi.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/attente_duplication.sql
-- Chaque échec lève une erreur ; « ATTENTE ET DUPLICATION : tous les tests passent » à la fin.
-- La concurrence réelle (deux sessions) est vérifiée par supabase/tests/attente_concurrence.sh.
\set ON_ERROR_STOP 1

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

create function tests.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
end;
$$;

-- Statut de l'équipe (lecture sans RLS : appelée après « reset role »).
create function tests.st(p_setting text) returns text
language sql as $$
  select status::text || coalesce(':' || waitlist_position, '') from public.teams where id = current_setting(p_setting)::uuid;
$$;

-- Ordre de la liste d'attente d'un tableau (noms), lecture sans RLS.
create function tests.waitlist(p_setting text) returns text
language sql as $$
  select coalesce(string_agg(name, ',' order by waitlist_position), '') from public.teams
  where draw_id = current_setting(p_setting)::uuid and status = 'waitlisted';
$$;

create function tests.confirmed(p_setting text) returns text
language sql as $$
  select count(*)::text from public.teams where draw_id = current_setting(p_setting)::uuid and status = 'confirmed';
$$;

-- Rang d'une équipe dans « Mes demandes » (compte connecté).
create function tests.rank(p_team text) returns text
language sql as $$
  select x ->> 'waitlist_rank' from jsonb_array_elements(public.my_registrations(null)) x where x ->> 'id' = current_setting(p_team);
$$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000b', 'joueur@test.fr', '{"display_name":"Joueur Un"}'),
  ('00000000-0000-4000-8000-00000000000c', 'joueuse@test.fr', '{"display_name":"Joueuse Deux"}'),
  ('00000000-0000-4000-8000-00000000000d', 'arbitre@test.fr', '{"display_name":"Arbitre"}'),
  ('00000000-0000-4000-8000-00000000000e', 'coorga@test.fr', '{"display_name":"Co Orga"}'),
  ('00000000-0000-4000-8000-00000000000f', 'autre@test.fr', '{"display_name":"Autre"}');
update public.profiles set locale = 'en' where id = '00000000-0000-4000-8000-00000000000c';

\set orga '00000000-0000-4000-8000-00000000000a'
\set joueur '00000000-0000-4000-8000-00000000000b'
\set joueuse '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000d'
\set coorga '00000000-0000-4000-8000-00000000000e'
\set autre '00000000-0000-4000-8000-00000000000f'

-- ============ Tournoi publié, tableau de 4 équipes avec lien d'inscription ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Coupe de printemps 2027', 'football', 'Club', '2027-05-08', '2027-05-09', 'Stade', 'Annecy',
  'public', array['Terrain A', 'Terrain B'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role) values
  (current_setting('tests.t')::uuid, :'arbitre', 'referee'),
  (current_setting('tests.t')::uuid, :'coorga', 'co_organizer');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":4,"pool_count":2,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false,
    "registration_link":true}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select tests.expect_equal((select waitlist_auto_accept::text from public.draws where id = current_setting('tests.d')::uuid), 'true',
  'acceptation automatique activée par défaut');
select set_config('tests.o1', public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 1', 1, '[]')::text, false);
select set_config('tests.o2', public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 2', 2, '[]')::text, false);
select set_config('tests.o3', public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 3', null, '[]')::text, false);
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;
reset role;
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);
set role authenticated;

-- ============ Liste d'attente refusée tant que le tableau n'est pas complet ============
select tests.expect_error(format($$select public.add_waitlist_team(%L, 'FC Trop tôt', null, '[]')$$, current_setting('tests.d')),
  'liste d''attente manuelle sur un tableau incomplet', 'reste des places');
select tests.login(:'joueur');
-- p_waitlist alors qu'il reste une place : demande ordinaire.
select set_config('tests.j1', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur 1', null, '[{"full_name":"Hugo Petit"}]', null, true)::text, false);
reset role;
select tests.expect_equal(tests.st('tests.j1'), 'pending', 'place libre : demande en attente de validation');
set role authenticated;
select tests.login(:'orga');
update public.teams set status = 'confirmed' where id = current_setting('tests.j1')::uuid;
reset role;
select tests.expect_equal(tests.confirmed('tests.d'), '4', 'tableau complet (4/4)');
set role authenticated;

-- ============ Tableau complet : inscription en liste d'attente, dans l'ordre d'arrivée ============
select tests.login(:'joueuse');
select tests.expect_error(format($$select public.register_team(%L, 'FC Joueuse 1', null, '[]', null)$$, current_setting('tests.d')),
  'complet sans liste d''attente', 'complet');
select tests.expect_error(format($$select public.register_team(%L, 'FC Joueuse 1', null, '[]', null, false)$$, current_setting('tests.d')),
  'complet, liste d''attente non demandée', 'complet');
select set_config('tests.w1', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 1', null, '[]', '06 11 22 33 44', true)::text, false);
select tests.login(:'joueur');
select set_config('tests.w2', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur 2', 5, '[]', null, true)::text, false);
select tests.login(:'joueuse');
select set_config('tests.w3', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 3', null, '[]', null, true)::text, false);
reset role;
select tests.expect_equal(tests.st('tests.w1') || ' ' || tests.st('tests.w2') || ' ' || tests.st('tests.w3'),
  'waitlisted:1 waitlisted:2 waitlisted:3', 'positions dans l''ordre d''arrivée');
select tests.expect_equal(tests.confirmed('tests.d'), '4', 'la liste d''attente ne compte pas dans l''effectif');
select tests.expect_equal((select count(*)::text from public.draw_teams_ranked(current_setting('tests.d')::uuid)), '4',
  'têtes de série : équipes confirmées seulement');
set role authenticated;
select tests.expect_error(format($$select public.register_team(%L, ' fc joueuse 1 ', null, '[]', null, true)$$, current_setting('tests.d')),
  'doublon en liste d''attente', 'déjà inscrit');
select tests.expect_equal(tests.rank('tests.w3'), '3', 'Mes demandes : 3e sur la liste');
select tests.expect_equal(tests.rank('tests.w1'), '1', 'Mes demandes : 1re sur la liste');
select tests.expect_equal((select count(*)::text from jsonb_array_elements(public.my_registrations(current_setting('tests.d')::uuid))), '2',
  'Mes demandes du tableau : les siennes seulement');
select tests.login(:'joueur');
select tests.expect_equal(tests.rank('tests.w2'), '2', 'joueur : 2e sur la liste');
select tests.expect_equal((select string_agg(x ->> 'status', ',' order by x ->> 'name') from jsonb_array_elements(public.my_registrations(null)) x),
  'confirmed,waitlisted', 'joueur : son équipe confirmée et sa place en liste d''attente');

-- Limite : demandes en attente + liste d'attente = 3 au plus.
select tests.login(:'joueuse');
select set_config('tests.w4', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 4', null, '[]', null, true)::text, false);
select tests.expect_error(format($$select public.register_team(%L, 'FC Joueuse 5', null, '[]', null, true)$$, current_setting('tests.d')),
  'limite de 3 (liste d''attente comprise)', '3 demandes en attente');
-- Elle se retire de la liste d'attente (la 4e).
select public.withdraw_registration(current_setting('tests.w4')::uuid);
reset role;
select tests.expect_equal(tests.waitlist('tests.d'), 'FC Joueuse 1,FC Joueur 2,FC Joueuse 3', 'retrait de la liste d''attente');
set role authenticated;

-- ============ Confidentialité : la liste d'attente n'est jamais publique ============
select tests.login(:'autre');
select tests.expect_equal((select count(*)::text from public.teams where draw_id = current_setting('tests.d')::uuid), '4', 'autre : confirmées seulement');
select tests.expect_equal(public.get_public_waitlist(current_setting('tests.slug')) ->> current_setting('tests.d'), '3', 'compteur public : 3');
select tests.expect_error(format($$select public.withdraw_registration(%L)$$, current_setting('tests.w1')), 'autre ne retire pas', 'introuvable');
select tests.expect_error(format($$select public.reorder_waitlist(%L, array[%L, %L, %L]::uuid[])$$, current_setting('tests.d'),
  current_setting('tests.w3'), current_setting('tests.w1'), current_setting('tests.w2')), 'autre ne réordonne pas', 'ne pouvez pas');
select tests.expect_error(format($$select public.promote_waitlist(%L)$$, current_setting('tests.d')), 'promotion non appelable', 'permission denied');
select tests.expect_error(format($$select public.take_waitlist_notifications(%L)$$, current_setting('tests.d')), 'e-mails réservés', 'ne pouvez pas');
select tests.expect_error('select * from public.waitlist_notifications', 'boîte d''envoi illisible', 'permission denied');
set role anon;
select tests.login(null);
select tests.expect_equal((select count(*)::text from public.teams where status = 'waitlisted'), '0', 'anonyme : aucune équipe en liste d''attente');
select tests.expect_equal((public.get_registration_form(current_setting('tests.slug'), current_setting('tests.d')::uuid) -> 'draw' ->> 'waitlisted_teams'),
  '3', 'formulaire : nombre en liste d''attente');
-- Le tableau caché : pas de compteur public.
set role authenticated;
select tests.login(:'orga');
update public.draws set teams_public = false where id = current_setting('tests.d')::uuid;
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_public_waitlist(current_setting('tests.slug'))::text, '{}', 'équipes cachées : pas de compteur');
set role authenticated;
select tests.login(:'orga');
update public.draws set teams_public = true where id = current_setting('tests.d')::uuid;

-- Le joueur ne se confirme pas lui-même.
select tests.login(:'joueuse');
update public.teams set status = 'confirmed', waitlist_position = null where id = current_setting('tests.w1')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w1'), 'waitlisted:1', 'pas d''auto-confirmation');
set role authenticated;

-- ============ Organisateur : ajout manuel, réordonner ============
select tests.login(:'orga');
select set_config('tests.m1', public.add_waitlist_team(current_setting('tests.d')::uuid, 'FC Manuel', 3, '[{"full_name":"Léa"}]')::text, false);
reset role;
select tests.expect_equal(tests.st('tests.m1'), 'waitlisted:4', 'ajout manuel en fin de liste');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.add_waitlist_team(%L, 'FC Arbitre', null, '[]')$$, current_setting('tests.d')), 'arbitre n''ajoute pas', 'ne pouvez pas');
select tests.login(:'orga');
select tests.expect_error(format($$select public.reorder_waitlist(%L, array[%L, %L]::uuid[])$$, current_setting('tests.d'),
  current_setting('tests.w1'), current_setting('tests.w2')), 'réordonner : liste incomplète', 'a changé');
select tests.expect_error(format($$select public.reorder_waitlist(%L, array[%L, %L, %L, %L]::uuid[])$$, current_setting('tests.d'),
  current_setting('tests.w1'), current_setting('tests.w1'), current_setting('tests.w2'), current_setting('tests.m1')), 'réordonner : doublon', 'a changé');
select public.reorder_waitlist(current_setting('tests.d')::uuid,
  array[current_setting('tests.w3'), current_setting('tests.w1'), current_setting('tests.m1'), current_setting('tests.w2')]::uuid[]);
reset role;
select tests.expect_equal(tests.waitlist('tests.d'), 'FC Joueuse 3,FC Joueuse 1,FC Manuel,FC Joueur 2', 'nouvel ordre');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal(tests.rank('tests.w2'), '4', 'le joueur voit son nouveau rang');

-- ============ Promotion : équipe confirmée supprimée ============
select tests.login(:'orga');
delete from public.teams where id = current_setting('tests.o3')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w3'), 'confirmed', 'suppression : la 1re de la liste est confirmée');
select tests.expect_equal((select (promoted_at is not null)::text from public.teams where id = current_setting('tests.w3')::uuid), 'true', 'date de promotion');
select tests.expect_equal(tests.confirmed('tests.d'), '4', 'tableau de nouveau complet');
select tests.expect_equal(tests.waitlist('tests.d'), 'FC Joueuse 1,FC Manuel,FC Joueur 2', 'la liste avance');
select tests.expect_equal((select count(*)::text from public.waitlist_notifications where team_id = current_setting('tests.w3')::uuid and status = 'confirmed'),
  '1', 'e-mail préparé pour la joueuse promue');
set role authenticated;
select tests.login(:'joueuse');
select tests.expect_equal((select (x ->> 'promoted_at' is not null)::text || '/' || (x ->> 'status') from jsonb_array_elements(public.my_registrations(null)) x
  where x ->> 'id' = current_setting('tests.w3')), 'true/confirmed', 'Mes demandes : promue et confirmée');
select tests.expect_equal(tests.rank('tests.w1'), '1', 'joueuse : désormais 1re');

-- ============ Promotion : le joueur retire son équipe confirmée ============
select tests.login(:'joueur');
select public.withdraw_registration(current_setting('tests.j1')::uuid);
reset role;
select tests.expect_equal(tests.st('tests.w1'), 'confirmed', 'retrait par le joueur : promotion');
select tests.expect_equal(tests.waitlist('tests.d'), 'FC Manuel,FC Joueur 2', 'liste après retrait');
set role authenticated;

-- ============ Promotion : équipe refusée ============
select tests.login(:'orga');
update public.teams set status = 'rejected' where id = current_setting('tests.w1')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.m1'), 'confirmed', 'refus : promotion (équipe saisie à la main, sans e-mail)');
select tests.expect_equal((select count(*)::text from public.waitlist_notifications where team_id = current_setting('tests.m1')::uuid), '0', 'pas d''e-mail sans compte');
set role authenticated;

-- ============ Acceptation automatique désactivée : en attente de validation ============
select tests.login(:'orga');
update public.draws set waitlist_auto_accept = false where id = current_setting('tests.d')::uuid;
delete from public.teams where id = current_setting('tests.o2')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w2'), 'pending', 'option désactivée : en attente de validation');
select tests.expect_equal((select count(*)::text from public.waitlist_notifications where team_id = current_setting('tests.w2')::uuid and status = 'pending'),
  '1', 'e-mail « place réservée »');
set role authenticated;
select tests.login(:'joueuse');
select set_config('tests.w5', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 5', null, '[]', null, true)::text, false);
select set_config('tests.w6', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 6', null, '[]', null, true)::text, false);
reset role;
select tests.expect_equal(tests.st('tests.w5'), 'waitlisted:1', 'place réservée par la promue : la suivante reste en liste');
set role authenticated;
-- Refus de la promue : la place passe à la suivante.
select tests.login(:'orga');
update public.teams set status = 'rejected' where id = current_setting('tests.w2')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w5'), 'pending', 'refus de la promue : la suivante est promue');
set role authenticated;
-- Acceptation par l'organisateur.
select tests.login(:'orga');
update public.teams set status = 'confirmed' where id = current_setting('tests.w5')::uuid;
update public.draws set waitlist_auto_accept = true where id = current_setting('tests.d')::uuid;
reset role;
select tests.expect_equal(tests.confirmed('tests.d'), '4', 'acceptée : complet');
select tests.expect_equal(tests.waitlist('tests.d'), 'FC Joueuse 6', 'reste une équipe en liste');

-- ============ Promotion : effectif augmenté, plusieurs places d'un coup ============
set role authenticated;
select tests.login(:'joueur');
select set_config('tests.w7', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur 7', null, '[]', null, true)::text, false);
select set_config('tests.w8', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur 8', null, '[]', null, true)::text, false);
select tests.login(:'orga');
update public.draws set team_count = 6 where id = current_setting('tests.d')::uuid;
reset role;
select tests.expect_equal(tests.confirmed('tests.d'), '6', 'effectif augmenté : deux équipes promues');
select tests.expect_equal(tests.st('tests.w6') || ' ' || tests.st('tests.w7') || ' ' || tests.st('tests.w8'),
  'confirmed confirmed waitlisted:4', 'les deux premières, dans l''ordre');
-- Deux places libérées dans la même instruction : deux équipes différentes.
set role authenticated;
select tests.login(:'joueuse');
select set_config('tests.w9', public.register_team(current_setting('tests.d')::uuid, 'FC Joueuse 9', null, '[]', null, true)::text, false);
select tests.login(:'orga');
delete from public.teams where id in (current_setting('tests.o1')::uuid, current_setting('tests.m1')::uuid);
reset role;
select tests.expect_equal(tests.st('tests.w8') || ' ' || tests.st('tests.w9'), 'confirmed confirmed', 'deux places, deux promues');
select tests.expect_equal(tests.confirmed('tests.d'), '6', 'toujours 6');

-- ============ E-mails des promus : lus une seule fois par l'organisation ============
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.mails', public.take_waitlist_notifications(current_setting('tests.d')::uuid)::text, false);
select tests.expect_equal((select count(*)::text from jsonb_array_elements(current_setting('tests.mails')::jsonb)), '8', 'e-mails à envoyer');
select tests.expect_equal((select x ->> 'email' || '/' || (x ->> 'locale') || '/' || (x ->> 'team') || '/' || (x ->> 'status')
  from jsonb_array_elements(current_setting('tests.mails')::jsonb) x where x ->> 'team' = 'FC Joueuse 3'),
  'joueuse@test.fr/en/FC Joueuse 3/confirmed', 'destinataire, langue et équipe');
select tests.expect_equal(public.take_waitlist_notifications(current_setting('tests.d')::uuid)::text, '[]', 'déjà envoyés');

-- ============ Après la génération des poules : plus de promotion automatique ============
select tests.login(:'joueur');
select set_config('tests.w10', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur 10', null, '[]', null, true)::text, false);
select tests.login(:'orga');
insert into public.pools (draw_id, position, name) values (current_setting('tests.d')::uuid, 1, 'Poule A');
insert into public.pool_teams (pool_id, team_id, position)
select p.id, current_setting('tests.w6')::uuid, 1 from public.pools p where p.draw_id = current_setting('tests.d')::uuid;
-- Une équipe confirmée hors poule est supprimée : la place reste libre.
delete from public.teams where id = current_setting('tests.w9')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w10'), 'waitlisted:1', 'après génération : pas de promotion');
select tests.expect_equal(tests.confirmed('tests.d'), '5', 'place libre');
set role authenticated;
select tests.login(:'joueuse');
select tests.expect_error(format($$select public.withdraw_registration(%L)$$, current_setting('tests.w6')), 'retrait d''une équipe placée', 'placée dans une poule');
select tests.expect_equal((select x -> 'draw' ->> 'generated' from jsonb_array_elements(public.my_registrations(null)) x
  where x ->> 'id' = current_setting('tests.w6')), 'true', 'Mes demandes : poules générées');
select tests.login(:'orga');
update public.draws set team_count = 8 where id = current_setting('tests.d')::uuid;
reset role;
select tests.expect_equal(tests.st('tests.w10'), 'waitlisted:1', 'effectif augmenté après génération : pas de promotion');
set role authenticated;

-- ============ Duplication ============
-- Source : 2e tableau (double impossible en football : tableau d'équipes), formats, réglages, membres, suivi,
-- matchs, liste d'attente et demande en attente.
select tests.login(:'orga');
select set_config('tests.d2', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U13","kind":"team","starts_on":"2027-05-09","ends_on":"2027-05-09","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":25,"match_margin_minutes":5,"golden_point":false,
    "registration_link":false,"consolation":"none"}',
  '{"poules":{"type":"timed","periods":2,"minutes":10,"tiebreak":"none"},"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select public.save_team(current_setting('tests.d2')::uuid, null, 'U13 A', 1, '[{"full_name":"Alice"},{"full_name":"Bob"}]');
update public.draws set teams_public = false, waitlist_auto_accept = false, registration_closes_at = '2027-05-01 18:00+02'
where id = current_setting('tests.d2')::uuid;
update public.tournament_days set first_match_at = '10:00', last_match_at = '17:30' where tournament_id = current_setting('tests.t')::uuid and day = '2027-05-09';
update public.tournaments set
  display_settings = jsonb_build_object('standingsDrawIds', jsonb_build_array(current_setting('tests.d2')), 'announcement', 'Bienvenue'),
  predictions = jsonb_build_object('enabled', true, 'drawIds', jsonb_build_array(current_setting('tests.d')), 'prize', 'Un ballon'),
  public_page = '{"description":"Le tournoi du printemps","theme":"stade"}',
  player_score_entry = true
where id = current_setting('tests.t')::uuid;
insert into public.matches (draw_id, phase, pool_id, round, slot, number, team_a, team_b)
select current_setting('tests.d')::uuid, 'poules', p.id, 1, 1, 1, current_setting('tests.w6')::uuid, current_setting('tests.w7')::uuid
from public.pools p where p.draw_id = current_setting('tests.d')::uuid;
select tests.login(:'autre');
select public.follow_tournament(current_setting('tests.slug'), true);
select set_config('tests.p1', public.register_team(current_setting('tests.d')::uuid, 'FC Autre', null, '[]', null)::text, false);

-- Droits : arbitre, autre compte, anonyme refusés.
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', '2028-05-06')$$, current_setting('tests.t')), 'autre ne duplique pas', 'dupliquer');
select tests.login(:'arbitre');
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', '2028-05-06')$$, current_setting('tests.t')), 'arbitre ne duplique pas', 'dupliquer');
select tests.login(:'coorga');
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'ab', '2028-05-06')$$, current_setting('tests.t')), 'nom trop court', 'Nom du tournoi');
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', null)$$, current_setting('tests.t')), 'date obligatoire', 'date de début');
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', '2028-05-06')$$, gen_random_uuid()), 'tournoi inconnu', 'dupliquer');
set role anon;
select tests.login(null);
select tests.expect_error(format($$select public.duplicate_tournament(%L, 'Copie', '2028-05-06')$$, current_setting('tests.t')), 'anonyme', 'permission denied');

-- Le co-organisateur duplique, avec les équipes, un an plus tard (52 semaines : même jour de la semaine).
set role authenticated;
select tests.login(:'coorga');
select set_config('tests.c', public.duplicate_tournament(current_setting('tests.t')::uuid, '  Coupe de printemps 2028 ', '2028-05-06', true)::text, false);
reset role;
select tests.expect_equal((select name || '/' || status || '/' || starts_on || '/' || ends_on || '/' || owner_id || '/' || sport || '/' || venue || '/' || city
  || '/' || organizer_name || '/' || visibility || '/' || player_score_entry from public.tournaments where id = current_setting('tests.c')::uuid),
  'Coupe de printemps 2028/draft/2028-05-06/2028-05-07/00000000-0000-4000-8000-00000000000e/football/Stade/Annecy/Club/public/true',
  'copie : informations, brouillon, dates décalées, auteur propriétaire');
select tests.expect_equal((select (public_slug <> current_setting('tests.slug'))::text from public.tournaments where id = current_setting('tests.c')::uuid), 'true', 'nouvelle adresse');
select tests.expect_equal((select string_agg(user_id::text || ':' || role, ',') from public.tournament_members where tournament_id = current_setting('tests.c')::uuid),
  '00000000-0000-4000-8000-00000000000e:organizer', 'seul l''auteur est organisateur');
select tests.expect_equal((select string_agg(day || ' ' || first_match_at || '-' || last_match_at, ',' order by day) from public.tournament_days where tournament_id = current_setting('tests.c')::uuid),
  '2028-05-06 09:00:00-18:00:00,2028-05-07 10:00:00-17:30:00', 'jours et plages horaires décalés');
select tests.expect_equal((select string_agg(name, ',' order by position) from public.courts where tournament_id = current_setting('tests.c')::uuid), 'Terrain A,Terrain B', 'terrains');
select tests.expect_equal((select string_agg(name || ' ' || starts_on || '/' || ends_on || ' ' || team_count || ' ' || pool_count || ' ' || qualified_count || ' ' || match_minutes
  || ' ' || teams_public || ' ' || waitlist_auto_accept || ' ' || registration_link || ' ' || coalesce(registration_closes_at::date::text, '-'), ',' order by name)
  from public.draws where tournament_id = current_setting('tests.c')::uuid),
  'U11 2028-05-06/2028-05-07 8 2 2 20 true true true -,U13 2028-05-07/2028-05-07 4 1 2 25 false false false 2028-04-29',
  'tableaux : options, durée, visibilité et dates décalées');
select tests.expect_equal((select count(*)::text from public.draw_phase_formats f join public.draws d on d.id = f.draw_id where d.tournament_id = current_setting('tests.c')::uuid), '4',
  'formats de score par phase');
select tests.expect_equal((select f.score_format::text from public.draw_phase_formats f join public.draws d on d.id = f.draw_id
  where d.tournament_id = current_setting('tests.c')::uuid and d.name = 'U13' and f.phase = 'poules'),
  '{"type": "timed", "minutes": 10, "periods": 2, "tiebreak": "none"}', 'format recopié à l''identique');
select tests.expect_equal((select string_agg(coalesce(x.name, '?') || ':' || x.status || ':' || coalesce(x.seed::text, '-') || ':' || (x.registered_by is null) || ':' || (x.contact_phone is null), ',' order by d.name, x.position)
  from public.teams x join public.draws d on d.id = x.draw_id where d.tournament_id = current_setting('tests.c')::uuid),
  'FC Joueuse 3:confirmed:-:true:true,FC Joueuse 5:confirmed:-:true:true,FC Joueuse 6:confirmed:-:true:true,FC Joueur 7:confirmed:-:true:true,FC Joueur 8:confirmed:-:true:true,U13 A:confirmed:1:true:true',
  'équipes confirmées seulement, sans compte ni téléphone');
select tests.expect_equal((select string_agg(p.full_name, ',' order by p.slot) from public.team_players p join public.teams x on x.id = p.team_id
  join public.draws d on d.id = x.draw_id where d.tournament_id = current_setting('tests.c')::uuid and x.name = 'U13 A'), 'Alice,Bob', 'joueurs recopiés');
select tests.expect_equal((select count(*)::text from public.pools p join public.draws d on d.id = p.draw_id where d.tournament_id = current_setting('tests.c')::uuid)
  || '/' || (select count(*) from public.matches m join public.draws d on d.id = m.draw_id where d.tournament_id = current_setting('tests.c')::uuid)
  || '/' || (select count(*) from public.tournament_follows where tournament_id = current_setting('tests.c')::uuid)
  || '/' || (select count(*) from public.waitlist_notifications n join public.draws d on d.id = n.draw_id where d.tournament_id = current_setting('tests.c')::uuid),
  '0/0/0/0', 'ni poules, ni matchs, ni suivis, ni e-mails');
select tests.expect_equal((select public_page::text from public.tournaments where id = current_setting('tests.c')::uuid),
  '{"theme": "stade", "description": "Le tournoi du printemps"}', 'page publique recopiée');
select tests.expect_equal((select (display_settings ->> 'announcement') || '/' || (display_settings -> 'standingsDrawIds' ->> 0 = (select id::text from public.draws where tournament_id = current_setting('tests.c')::uuid and name = 'U13'))
  from public.tournaments where id = current_setting('tests.c')::uuid), 'Bienvenue/true', 'écran : réglages et tableaux remappés');
select tests.expect_equal((select (predictions ->> 'enabled') || '/' || (predictions ->> 'prize') || '/' || (predictions -> 'drawIds' ->> 0 = (select id::text from public.draws where tournament_id = current_setting('tests.c')::uuid and name = 'U11'))
  from public.tournaments where id = current_setting('tests.c')::uuid), 'false/Un ballon/true', 'pronostics désactivés, tableaux remappés');
select tests.expect_equal((select string_agg(status::text, ',' order by status::text) from public.teams x join public.draws d on d.id = x.draw_id
  where d.tournament_id = current_setting('tests.t')::uuid and d.name = 'U11' and x.status <> 'confirmed'), 'pending,rejected,rejected,waitlisted', 'source intacte');
-- La copie est lisible et modifiable par son auteur (RLS), invisible pour les autres (brouillon).
set role authenticated;
select tests.expect_equal((select count(*)::text from public.draws where tournament_id = current_setting('tests.c')::uuid), '2', 'auteur : tableaux visibles');
select tests.login(:'orga');
select tests.expect_equal((select count(*)::text from public.tournaments where id = current_setting('tests.c')::uuid), '0', 'organisateur source : copie invisible');

-- Sans les équipes, même date (« (copie) ») : aucune équipe.
select set_config('tests.c2', public.duplicate_tournament(current_setting('tests.t')::uuid, 'Coupe de printemps 2027 (copie)', '2027-05-08')::text, false);
reset role;
select tests.expect_equal((select count(*)::text from public.teams x join public.draws d on d.id = x.draw_id where d.tournament_id = current_setting('tests.c2')::uuid), '0',
  'sans les équipes');
select tests.expect_equal((select starts_on::text || '/' || owner_id from public.tournaments where id = current_setting('tests.c2')::uuid),
  '2027-05-08/00000000-0000-4000-8000-00000000000a', 'mêmes dates');
-- Un tournoi supprimé avec sa liste d'attente : rien ne casse.
delete from public.tournaments where id = current_setting('tests.c')::uuid;
set role authenticated;
select tests.login(:'orga');
delete from public.tournaments where id = current_setting('tests.t')::uuid;
reset role;
select tests.expect_equal((select count(*)::text from public.teams x where x.draw_id = current_setting('tests.d')::uuid), '0', 'suppression du tournoi source');

select 'ATTENTE ET DUPLICATION : tous les tests passent' as resultat;
