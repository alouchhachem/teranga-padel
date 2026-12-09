-- Tests du lot 2 (inscriptions par lien, poules, matchs) : fonctions, contraintes et RLS.
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/lot2_rls.sql
-- Chaque échec lève une erreur ; « LOT2 : tous les tests passent » à la fin.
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

create function tests.expect_count(sql text, expected bigint, label text) returns void
language plpgsql as $$
declare
  n bigint;
begin
  execute 'select count(*) from (' || sql || ') x' into n;
  if n <> expected then
    raise exception 'ÉCHEC % : % ligne(s) au lieu de %', label, n, expected;
  end if;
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

-- Se connecter comme un utilisateur (null : anonyme).
create function tests.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
end;
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- orga : organisateur ; joueur : s'inscrit par lien ; autre : sans lien ; arbitre : referee.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'orga@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-00000000000b', 'joueur@test.fr', '{"display_name":"Joueur"}'),
  ('00000000-0000-4000-8000-00000000000c', 'autre@test.fr', '{"display_name":"Autre"}'),
  ('00000000-0000-4000-8000-00000000000d', 'arbitre@test.fr', '{"display_name":"Arbitre"}');

\set orga '00000000-0000-4000-8000-00000000000a'
\set joueur '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000d'

-- ============ Organisateur : tournoi de football, tableau U11 avec lien d'inscription ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t', public.create_tournament(
  'Tournoi des Jeunes', 'football', null, '2027-05-08', '2027-05-09', 'Stade', 'Annecy',
  'public', array['Terrain A', 'Terrain B'], '09:00', '18:00')::text, false);
insert into public.tournament_members (tournament_id, user_id, role)
values (current_setting('tests.t')::uuid, :'arbitre', 'referee');
select set_config('tests.d', public.save_draw(current_setting('tests.t')::uuid, null,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":6,"pool_count":2,"qualified_count":4,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false,
    "registration_link":true}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},
    "r4":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select tests.expect_equal((select registration_link::text from public.draws where id = current_setting('tests.d')::uuid), 'true', 'lien activé par save_draw');
select public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 1', 1, '[]');
select public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 2', 2, '[]');
select public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 3', null, '[]');
select tests.expect_equal((select string_agg(status::text, ',') from public.teams where draw_id = current_setting('tests.d')::uuid), 'confirmed,confirmed,confirmed', 'saisie organisateur = confirmée');

-- ============ Tournoi non publié : pas d'inscription, formulaire introuvable ============
select tests.login(:'joueur');
select tests.expect_error(format($$select public.register_team(%L, 'FC Joueur', null, '[]', null)$$, current_setting('tests.d')),
  'tournoi non publié', 'pas encore ouvertes');
reset role;
select set_config('tests.slug', (select public_slug from public.tournaments where id = current_setting('tests.t')::uuid), false);
set role anon;
select tests.login(null);
select tests.expect_equal(public.get_registration_form(current_setting('tests.slug'), current_setting('tests.d')::uuid)::text, null, 'formulaire caché avant publication');

set role authenticated;
select tests.login(:'orga');
update public.tournaments set status = 'published' where id = current_setting('tests.t')::uuid;

-- ============ Anonyme ============
set role anon;
select tests.login(null);
select tests.expect_equal(
  (public.get_registration_form(current_setting('tests.slug'), current_setting('tests.d')::uuid) -> 'draw' ->> 'confirmed_teams'), '3',
  'formulaire lisible sans compte');
select tests.expect_equal(public.get_registration_form('mauvais-slug', current_setting('tests.d')::uuid)::text, null, 'slug vérifié');
select tests.expect_error(format($$select public.register_team(%L, 'FC Anonyme', null, '[]', null)$$, current_setting('tests.d')),
  'anonyme ne s''inscrit pas', 'permission denied');

-- ============ Joueur : demandes d'inscription ============
set role authenticated;
select tests.login(:'joueur');
select set_config('tests.r1', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur', 4, '[{"full_name":"Hugo Petit"}]', '06 12 34 56 78')::text, false);
select tests.expect_equal((select status::text || '/' || registered_by::text || '/' || coalesce(contact_phone, '-') from public.teams where id = current_setting('tests.r1')::uuid),
  'pending/00000000-0000-4000-8000-00000000000b/-', 'demande en attente');
-- Téléphone de contact : dans team_contacts (privé), relu par le demandeur dans « Mes demandes ».
select tests.expect_equal((select x ->> 'contact_phone' from jsonb_array_elements(public.my_registrations(current_setting('tests.d')::uuid)) x
  where x ->> 'id' = current_setting('tests.r1')), '06 12 34 56 78', 'téléphone de la demande');
select tests.expect_count(format($$select * from public.team_players where team_id = %L$$, current_setting('tests.r1')), 1, 'joueur voit les joueurs de sa demande');
select tests.expect_error(format($$select public.register_team(%L, ' fc joueur ', null, '[]', null)$$, current_setting('tests.d')),
  'doublon refusé', 'déjà inscrit cette équipe');
select tests.expect_error(format($$select public.register_team(%L, 'X', null, '[]', null)$$, current_setting('tests.d')),
  'nom trop court', 'Nommez');
select tests.expect_error(format($$select public.register_team(%L, 'FC Tel', null, '[]', 'abc')$$, current_setting('tests.d')),
  'téléphone invalide', 'téléphone');
select set_config('tests.r2', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur B', null, '[]', null)::text, false);
select set_config('tests.r3', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur C', null, '[]', null)::text, false);
select tests.expect_error(format($$select public.register_team(%L, 'FC Joueur D', null, '[]', null)$$, current_setting('tests.d')),
  'limite de 3 demandes en attente', '3 demandes en attente');
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.d')), 6, 'joueur : 3 confirmées publiques + ses 3 demandes');
-- Le demandeur ne valide pas lui-même sa demande
update public.teams set status = 'confirmed' where id = current_setting('tests.r1')::uuid;
reset role;
select tests.expect_equal((select status::text from public.teams where id = current_setting('tests.r1')::uuid), 'pending', 'pas d''auto-validation');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_error(format($$insert into public.teams (draw_id, position, name, status) values (%L, 99, 'Directe', 'confirmed')$$, current_setting('tests.d')),
  'pas d''insertion directe');
-- Il annule une demande en attente
delete from public.teams where id = current_setting('tests.r3')::uuid;
reset role;
select tests.expect_count(format($$select * from public.teams where id = %L$$, current_setting('tests.r3')), 0, 'demande annulée');
set role authenticated;

-- ============ Autre compte et anonyme : les demandes ne sont jamais publiques ============
select tests.login(:'autre');
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.d')), 3, 'autre : équipes confirmées seulement');
select tests.expect_count(format($$select * from public.team_players where team_id = %L$$, current_setting('tests.r1')), 0, 'autre : joueurs d''une demande cachés');
delete from public.teams where id = current_setting('tests.r1')::uuid;
set role anon;
select tests.login(null);
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.d')), 3, 'anonyme : équipes confirmées seulement');
select tests.expect_count($$select * from public.teams where status <> 'confirmed'$$, 0, 'anonyme : aucune demande');

-- ============ Organisateur et arbitre voient les demandes ============
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_count(format($$select * from public.teams where draw_id = %L and status = 'pending'$$, current_setting('tests.d')), 2, 'arbitre voit les demandes');
update public.teams set status = 'confirmed' where id = current_setting('tests.r1')::uuid;
select tests.login(:'orga');
select tests.expect_equal((select status::text from public.teams where id = current_setting('tests.r1')::uuid), 'pending', 'arbitre ne valide pas');
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.d')), 5, 'orga voit tout');
update public.teams set status = 'confirmed' where id = current_setting('tests.r1')::uuid;
update public.teams set status = 'rejected' where id = current_setting('tests.r2')::uuid;
set role anon;
select tests.login(null);
select tests.expect_count(format($$select * from public.teams where draw_id = %L$$, current_setting('tests.d')), 4, 'anonyme : refusée invisible, acceptée visible');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal((select status::text from public.teams where id = current_setting('tests.r2')::uuid), 'rejected', 'joueur voit le refus');
delete from public.teams where id = current_setting('tests.r2')::uuid;
select tests.login(:'orga');
select tests.expect_count(format($$select * from public.teams where id = %L$$, current_setting('tests.r2')), 1, 'refusée non supprimable par le joueur');

-- ============ Fermeture, date de clôture, tableau complet ============
select public.set_draw_registration(current_setting('tests.d')::uuid, false, null);
select tests.login(:'joueur');
select tests.expect_error(format($$select public.register_team(%L, 'FC Fermé', null, '[]', null)$$, current_setting('tests.d')),
  'lien fermé', 'fermées');
select tests.expect_error(format($$select public.set_draw_registration(%L, true, null)$$, current_setting('tests.d')),
  'joueur ne rouvre pas', 'ne pouvez pas');
select tests.login(:'orga');
select public.set_draw_registration(current_setting('tests.d')::uuid, true, now() - interval '1 hour');
select tests.login(:'joueur');
select tests.expect_error(format($$select public.register_team(%L, 'FC Tard', null, '[]', null)$$, current_setting('tests.d')),
  'date de clôture passée', 'date limite');
select tests.login(:'orga');
select public.set_draw_registration(current_setting('tests.d')::uuid, true, now() + interval '1 day');
select tests.login(:'joueur');
select set_config('tests.r4', public.register_team(current_setting('tests.d')::uuid, 'FC Joueur E', null, '[]', null)::text, false);
select tests.login(:'orga');
select public.save_team(current_setting('tests.d')::uuid, null, 'FC Orga 5', null, '[]');
update public.teams set status = 'confirmed' where id = current_setting('tests.r4')::uuid;
select tests.expect_count(format($$select * from public.teams where draw_id = %L and status = 'confirmed'$$, current_setting('tests.d')), 6, 'tableau complet (6)');
select tests.login(:'joueur');
select tests.expect_error(format($$select public.register_team(%L, 'FC Trop', null, '[]', null)$$, current_setting('tests.d')),
  'tableau complet', 'complet');
reset role;
select set_config('tests.r5', (select id::text from public.teams where id = current_setting('tests.r2')::uuid), false);
set role authenticated;
select tests.login(:'orga');
select tests.expect_error(format($$update public.teams set status = 'confirmed' where id = %L$$, current_setting('tests.r2')),
  'accepter au-delà de l''effectif', 'complet');
select tests.expect_count(format($$select * from public.draw_teams_ranked(%L)$$, current_setting('tests.d')), 6, 'TS : confirmées seulement');

-- ============ Génération des poules et des matchs ============
select set_config('tests.teams', (select jsonb_agg(team_id order by ts)::text from public.draw_teams_ranked(current_setting('tests.d')::uuid)), false);
-- Poules A = TS1, TS4, TS5 ; B = TS2, TS3, TS6 (serpentin)
create temp table g as
select t ->> 0 as t1, t ->> 1 as t2, t ->> 2 as t3, t ->> 3 as t4, t ->> 4 as t5, t ->> 5 as t6
from (select current_setting('tests.teams')::jsonb as t) x;
create temp table payload as
select jsonb_build_array(jsonb_build_array(t1, t4, t5), jsonb_build_array(t2, t3, t6)) as pools,
  jsonb_build_array(
    jsonb_build_object('number', 1, 'phase', 'poules', 'pool', 0, 'round', 1, 'slot', 1, 'team_a', t4, 'team_b', t5),
    jsonb_build_object('number', 2, 'phase', 'poules', 'pool', 1, 'round', 1, 'slot', 1, 'team_a', t3, 'team_b', t6),
    jsonb_build_object('number', 3, 'phase', 'poules', 'pool', 0, 'round', 2, 'slot', 2, 'team_a', t1, 'team_b', t5),
    jsonb_build_object('number', 4, 'phase', 'poules', 'pool', 1, 'round', 2, 'slot', 2, 'team_a', t2, 'team_b', t6),
    jsonb_build_object('number', 5, 'phase', 'poules', 'pool', 0, 'round', 3, 'slot', 3, 'team_a', t1, 'team_b', t4),
    jsonb_build_object('number', 6, 'phase', 'poules', 'pool', 1, 'round', 3, 'slot', 3, 'team_a', t2, 'team_b', t3),
    jsonb_build_object('number', 7, 'phase', 'r4', 'slot', 1, 'source_a', '{"type":"pool_rank","pool":1,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":2,"rank":2}'::jsonb),
    jsonb_build_object('number', 8, 'phase', 'r4', 'slot', 2, 'source_a', '{"type":"pool_rank","pool":2,"rank":1}'::jsonb, 'source_b', '{"type":"pool_rank","pool":1,"rank":2}'::jsonb),
    jsonb_build_object('number', 9, 'phase', 'r2', 'slot', 1, 'source_a', '{"type":"winner","phase":"r4","slot":1}'::jsonb, 'source_b', '{"type":"winner","phase":"r4","slot":2}'::jsonb)
  ) as matches
from g;
grant select on g, payload to authenticated, anon;

select tests.login(:'joueur');
select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'), (select pools from payload), (select matches from payload)),
  'joueur ne génère pas', 'ne pouvez pas');
select tests.login(:'orga');
select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'),
  (select jsonb_build_array(jsonb_build_array(t1, t4), jsonb_build_array(t2, t3, t6)) from g), (select matches from payload)),
  'équipe manquante', 'toutes les équipes confirmées');
select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'), (select pools from payload),
  (select matches - 0 from payload)), 'rencontre manquante', 'incomplètes');
select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'), (select pools from payload),
  (select matches - 8 from payload)), 'finale manquante', 'phase finale');
select public.save_draw_generation(current_setting('tests.d')::uuid, (select pools from payload), (select matches from payload));
select tests.expect_count(format($$select * from public.pools where draw_id = %L$$, current_setting('tests.d')), 2, '2 poules');
select tests.expect_equal((select string_agg(name, ',' order by position) from public.pools where draw_id = current_setting('tests.d')::uuid), 'Poule A,Poule B', 'noms des poules');
select tests.expect_count(format($$select * from public.matches where draw_id = %L and court_id is null and starts_at is null and status = 'scheduled'$$, current_setting('tests.d')), 9, '9 matchs à planifier');
-- Régénération (remplace)
select public.save_draw_generation(current_setting('tests.d')::uuid, (select pools from payload), (select matches from payload));
select tests.expect_count(format($$select * from public.matches where draw_id = %L$$, current_setting('tests.d')), 9, 'régénération : toujours 9 matchs');
select tests.expect_error(format($$insert into public.matches (draw_id, phase, slot, number, source_a) values (%L, 'r2', 5, 50, '{"type":"bidon"}')$$, current_setting('tests.d')),
  'source typée', 'matches_source_a_check');
select tests.expect_error(format($$insert into public.matches (draw_id, phase, slot, number) values (%L, 'r16', 1, 51)$$, current_setting('tests.d')),
  'format de la phase obligatoire', 'matches_phase_format_fkey');

-- Lecture : public (tournoi publié et public), arbitre
set role anon;
select tests.login(null);
select tests.expect_count(format($$select * from public.matches where draw_id = %L$$, current_setting('tests.d')), 9, 'anonyme lit les matchs');
select tests.expect_count(format($$select pt.* from public.pool_teams pt join public.pools p on p.id = pt.pool_id where p.draw_id = %L$$, current_setting('tests.d')), 6, 'anonyme lit les poules');
set role authenticated;
select tests.login(:'arbitre');
select tests.expect_count(format($$select * from public.matches where draw_id = %L$$, current_setting('tests.d')), 9, 'arbitre lit les matchs');
select tests.expect_error(format($$select public.clear_draw_generation(%L)$$, current_setting('tests.d')), 'arbitre ne supprime pas', 'ne pouvez pas');

-- Échange d'équipes entre poules
select tests.login(:'orga');
select public.swap_pool_teams((select t1::uuid from g), (select t2::uuid from g));
select tests.expect_equal((select p.name from public.pool_teams pt join public.pools p on p.id = pt.pool_id where pt.team_id = (select t1::uuid from g)), 'Poule B', 'TS1 passe en poule B');
select tests.expect_count(format($$select * from public.matches m join public.pool_teams pt on pt.team_id in (m.team_a, m.team_b) where m.draw_id = %L and m.phase = 'poules' and pt.pool_id <> m.pool_id$$, current_setting('tests.d')),
  0, 'rencontres suivent l''échange');
select tests.expect_error(format($$select public.swap_pool_teams(%L, %L)$$, (select t1 from g), (select t3 from g)), 'même poule', 'autre poule');

-- Intégrité : équipe placée non supprimable, statut figé, format du tableau figé
select tests.expect_error(format($$delete from public.teams where id = %L$$, (select t1 from g)), 'équipe placée non supprimable', 'placée dans une poule');
select tests.expect_error(format($$update public.teams set status = 'rejected' where id = %L$$, (select t1 from g)), 'équipe placée reste confirmée', 'placée dans une poule');
select tests.expect_error(format($$update public.draws set pool_count = 1 where id = %L$$, current_setting('tests.d')), 'nombre de poules figé', 'poules sont générées');
-- Modifier le tableau (effectif, formats) reste possible après la génération
select public.save_draw(current_setting('tests.t')::uuid, current_setting('tests.d')::uuid,
  '{"name":"U11","kind":"team","starts_on":"2027-05-08","ends_on":"2027-05-09","team_count":8,"pool_count":2,"qualified_count":4,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false}',
  '{"poules":{"type":"timed","periods":1,"minutes":20,"tiebreak":"none"},
    "r4":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"},
    "r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}');
select tests.expect_equal((select registration_link::text from public.draws where id = current_setting('tests.d')::uuid), 'true', 'lien conservé sans la clé');

-- Score saisi : plus de régénération ni d'échange
update public.matches set score = '{"a":1,"b":0}', status = 'finished' where draw_id = current_setting('tests.d')::uuid and number = 1;
select tests.expect_error(format($$select public.save_draw_generation(%L, %L, %L)$$, current_setting('tests.d'), (select pools from payload), (select matches from payload)),
  'régénération bloquée', 'déjà un score');
select tests.expect_error(format($$select public.swap_pool_teams(%L, %L)$$, (select t1 from g), (select t4 from g)), 'échange bloqué', 'déjà un score');
select tests.expect_error(format($$select public.clear_draw_generation(%L)$$, current_setting('tests.d')), 'suppression bloquée', 'déjà un score');
update public.matches set score = null, status = 'scheduled' where draw_id = current_setting('tests.d')::uuid and number = 1;
select public.clear_draw_generation(current_setting('tests.d')::uuid);
select tests.expect_count(format($$select * from public.matches where draw_id = %L$$, current_setting('tests.d')), 0, 'poules et matchs supprimés');
update public.draws set pool_count = 1 where id = current_setting('tests.d')::uuid;

-- Suppression du tableau généré (cascade) puis du tournoi
update public.draws set pool_count = 2 where id = current_setting('tests.d')::uuid;
select public.save_draw_generation(current_setting('tests.d')::uuid, (select pools from payload), (select matches from payload));
delete from public.draws where id = current_setting('tests.d')::uuid;
reset role;
select tests.expect_count('select * from public.matches', 0, 'cascade : matchs supprimés');
select tests.expect_count('select * from public.pools', 0, 'cascade : poules supprimées');
select tests.expect_count('select * from public.teams', 0, 'cascade : équipes supprimées');

select 'LOT2 : tous les tests passent' as resultat;
