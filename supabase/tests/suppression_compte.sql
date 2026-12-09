-- Tests de la suppression du compte : résumé (tournois possédés, co-organisateurs avec compte), refus (sans session,
-- session anonyme par lien, transfert vers un arbitre / un anonyme / un inconnu, tournoi d'un autre), propriétaire
-- jamais modifiable hors transfert, transfert (propriétaire, organisateur, accès permanent), tournois supprimés avec
-- tout ce qui en dépend, données du compte supprimées (profil, jetons, pronostics, suivis, rôles, rappels, photos,
-- réactions), équipes inscrites gardées sans lien, suggestions anonymisées, autres comptes intacts, fichiers sans
-- ligne renvoyés à la tâche de nuit (photos, logos / affiches, captures).
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/suppression_compte.sql
-- Chaque échec lève une erreur ; « SUPPRESSION DU COMPTE : tous les tests passent » à la fin.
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

create function tests.team(d text, n integer) returns uuid
language sql security definer as $$ select id from public.teams where draw_id = current_setting(d)::uuid and position = n $$;
-- Compte des lignes d'une table pour un compte (lecture sans RLS).
create function tests.rows(p_table text, p_column text, p_user text) returns text
language plpgsql security definer as $$
declare
  v integer;
begin
  execute format('select count(*) from %s where %I = %L', p_table, p_column, p_user) into v;
  return v::text;
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

\set orga '00000000-0000-4000-8000-00000000000a'
\set coorga '00000000-0000-4000-8000-00000000000c'
\set arbitre '00000000-0000-4000-8000-00000000000e'
\set sofia '00000000-0000-4000-8000-0000000000a1'
\set joueur '00000000-0000-4000-8000-0000000000b1'
\set orga2 '00000000-0000-4000-8000-0000000000c1'

insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
  (:'orga', 'orga@test.fr', '{"display_name":"Olivia Orga"}', false),
  (:'coorga', 'coorga@test.fr', '{"display_name":"Camille Co"}', false),
  (:'arbitre', 'arbitre@test.fr', '{"display_name":"Arthur Arbitre"}', false),
  (:'sofia', null, '{}', true),
  (:'joueur', 'joueur@test.fr', '{"display_name":"Jules Joueur"}', false),
  (:'orga2', 'orga2@test.fr', '{"display_name":"Autre Orga"}', false);

-- ============ Tournois ============
-- T1 (Olivia) : co-organisateur avec compte (Camille, entrée par lien), co-organisatrice anonyme (Sofia), arbitre.
-- T2 (Olivia) : seulement une co-organisatrice anonyme → sera supprimé.
-- T3 (Autre Orga) : Jules y inscrit une équipe, pronostique, suit, réagit, ajoute une photo ; Olivia y est arbitre.
set role authenticated;
select tests.login(:'orga');
select set_config('tests.t1', public.create_tournament('Open à transférer (test)', 'padel', null, current_date, current_date + 1,
  'Club', 'Annecy', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.t2', public.create_tournament('Open à supprimer (test)', 'padel', null, current_date, current_date + 1,
  'Club', 'Annecy', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d2', public.save_draw(current_setting('tests.t2')::uuid, null,
  jsonb_build_object('name', 'P100', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5), '{}')::text, false);
select public.save_team(current_setting('tests.d2')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', 'Ana', 'seed', null), jsonb_build_object('full_name', 'Bea', 'seed', null)));
select tests.login(:'orga2');
select set_config('tests.t3', public.create_tournament('Open des autres (test)', 'padel', null, current_date, current_date + 1,
  'Club', 'Annecy', 'public', array['T1'], '09:00', '18:00')::text, false);
select set_config('tests.d3', public.save_draw(current_setting('tests.t3')::uuid, null,
  jsonb_build_object('name', 'P250', 'kind', 'double', 'starts_on', current_date, 'ends_on', current_date + 1, 'team_count', 4,
    'pool_count', 1, 'qualified_count', 2, 'points_per_win', 3, 'points_per_draw', 0, 'points_per_loss', 0,
    'match_minutes', 60, 'match_margin_minutes', 5),
  '{"r2":{"type":"sets_games","setsToWin":2,"gamesPerSet":6,"decidingSet":"super_tiebreak"}}')::text, false);
select public.save_team(current_setting('tests.d3')::uuid, null, null, null,
  jsonb_build_array(jsonb_build_object('full_name', p[1], 'seed', null), jsonb_build_object('full_name', p[2], 'seed', null)))
from (values (array['Jules', 'Jim']), (array['Paul', 'Pierre'])) v (p);
reset role;
update public.tournaments set status = 'published', gallery = '{"enabled": true, "contributors": "accounts", "moderation": false, "retentionDays": 7}'
where id in (current_setting('tests.t1')::uuid, current_setting('tests.t3')::uuid);
insert into public.tournament_members (tournament_id, user_id, role, display_name, joined_via_link, joined_at) values
  (current_setting('tests.t1')::uuid, :'coorga', 'co_organizer', 'Camille', true, now()),
  (current_setting('tests.t1')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now()),
  (current_setting('tests.t1')::uuid, :'arbitre', 'referee', null, false, now()),
  (current_setting('tests.t2')::uuid, :'sofia', 'co_organizer', 'Sofia', true, now()),
  (current_setting('tests.t3')::uuid, :'orga', 'referee', null, false, now());
-- Jules : équipe inscrite, pronostic, suivi, réaction, jeton, rappel, suggestion avec capture.
update public.teams set registered_by = :'joueur' where id = tests.team('tests.d3', 1);
insert into public.predictions (draw_id, user_id, picks) values (current_setting('tests.d3')::uuid, :'joueur', '{}');
insert into public.tournament_follows (user_id, tournament_id) values (:'joueur', current_setting('tests.t3')::uuid), (:'orga', current_setting('tests.t3')::uuid);
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[jules-telephone-1]', :'joueur', 'ios');
insert into public.gallery_reminders (tournament_id, user_id) values (current_setting('tests.t3')::uuid, :'joueur');
insert into storage.objects (bucket_id, name, owner) values ('feedback-screenshots', :'joueur' || '/11111111-1111-4111-8111-111111111111.png', :'joueur');
insert into public.feedback (user_id, kind, message, screenshot_path, reply_by_email)
values (:'joueur', 'bug', 'Le score ne s''affiche pas', :'joueur' || '/11111111-1111-4111-8111-111111111111.png', true);
-- Fichiers des tournois d'Olivia (logo de T2) et de T3 (logo).
insert into storage.objects (bucket_id, name) values
  ('tournament-media', current_setting('tests.t2') || '/logo-abcdefgh12.png'),
  ('tournament-media', current_setting('tests.t3') || '/logo-zyxwvuts98.png');

-- Photos : Jules en ajoute une à T3, Olivia une à T1 et une à T3.
create function tests.add_photo(p_tournament uuid) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := public.reserve_tournament_photo(p_tournament, 2000, 1500, 480000);
  insert into storage.objects (bucket_id, name) values ('tournament-photos', p_tournament || '/' || v_id || '.jpg'), ('tournament-photos', p_tournament || '/' || v_id || '-t.jpg');
  perform public.confirm_tournament_photo(v_id);
  return v_id;
end;
$$;
grant execute on function tests.add_photo(uuid) to authenticated;
set role authenticated;
select tests.login(:'joueur');
select set_config('tests.pj', tests.add_photo(current_setting('tests.t3')::uuid)::text, false);
select tests.login(:'orga');
select set_config('tests.po1', tests.add_photo(current_setting('tests.t1')::uuid)::text, false);
select set_config('tests.po3', tests.add_photo(current_setting('tests.t3')::uuid)::text, false);
reset role;
-- Réaction de Jules sur un match de T3 (marque par compte + compteur anonyme).
insert into public.matches (draw_id, phase, round, slot, number, team_a, team_b)
values (current_setting('tests.d3')::uuid, 'r2', 1, 1, 1, tests.team('tests.d3', 1), tests.team('tests.d3', 2));
insert into public.match_reaction_marks (match_id, actor, emoji)
select id, md5('u:' || :'joueur'), '👏' from public.matches where draw_id = current_setting('tests.d3')::uuid;
insert into public.match_reaction_counts (match_id, tournament_id, draw_id, emoji, count)
select id, current_setting('tests.t3')::uuid, draw_id, '👏', 1 from public.matches where draw_id = current_setting('tests.d3')::uuid;

-- ============ Refus ============
set role anon;
select tests.login(null);
select tests.expect_error('select public.delete_my_account()', 'visiteur sans compte', 'permission denied');
set role authenticated;
select tests.login(null);
select tests.expect_error('select public.delete_my_account()', 'sans session', 'Connectez-vous');
select tests.expect_error('select public.account_deletion_summary()', 'résumé sans session', 'Connectez-vous');
select tests.login(:'sofia', true);
select tests.expect_equal(public.account_deletion_summary() ->> 'anonymous', 'true', 'résumé : session anonyme signalée');
select tests.expect_error('select public.delete_my_account()', 'session anonyme (lien d''équipe) refusée', 'Un accès par lien');
select tests.expect_equal(tests.rows('auth.users', 'id', :'sofia'), '1', 'session anonyme : compte intact');

-- ============ Résumé ============
select tests.login(:'orga');
select set_config('tests.s', public.account_deletion_summary()::text, false);
select tests.expect_equal(current_setting('tests.s')::jsonb ->> 'anonymous', 'false', 'résumé : vrai compte');
select tests.expect_equal((select string_agg(t ->> 'name', ' | ' order by t ->> 'name') from jsonb_array_elements(current_setting('tests.s')::jsonb -> 'tournaments') t),
  'Open à supprimer (test) | Open à transférer (test)', 'résumé : seulement les tournois possédés');
select tests.expect_equal((select (t -> 'candidates')::text from jsonb_array_elements(current_setting('tests.s')::jsonb -> 'tournaments') t where t ->> 'id' = current_setting('tests.t1')),
  format('[{"name": "Camille Co", "user_id": "%s"}]', :'coorga'), 'résumé : co-organisateur avec compte seulement (ni anonyme ni arbitre)');
select tests.expect_equal((select (t -> 'candidates')::text from jsonb_array_elements(current_setting('tests.s')::jsonb -> 'tournaments') t where t ->> 'id' = current_setting('tests.t2')),
  '[]', 'résumé : aucun candidat (co-organisatrice anonyme)');
select tests.expect_equal((select t ->> 'has_logo' from jsonb_array_elements(current_setting('tests.s')::jsonb -> 'tournaments') t where t ->> 'id' = current_setting('tests.t2')),
  'false', 'résumé : sans logo enregistré');
select tests.expect_equal(current_setting('tests.s')::jsonb ->> 'staff_roles', '1', 'résumé : arbitre d''un autre tournoi');
select tests.expect_equal(current_setting('tests.s')::jsonb ->> 'photos', '2', 'résumé : 2 photos ajoutées');
select tests.expect_equal(jsonb_array_length(current_setting('tests.s')::jsonb -> 'photo_files')::text, '4', 'résumé : 4 fichiers (photos + vignettes)');

-- ============ Propriétaire jamais modifiable hors transfert ============
select tests.expect_error(format('update public.tournaments set owner_id = %L where id = %L', :'coorga', current_setting('tests.t1')),
  'organisatrice : propriétaire non modifiable', 'propriétaire du tournoi ne peut pas être changé');
select set_config('tournaone.owner_transfer', current_setting('tests.t1'), false);
select tests.expect_error(format('update public.tournaments set owner_id = %L where id = %L', :'coorga', current_setting('tests.t1')),
  'réglage posé hors fonction : toujours refusé (droits)', null);
select set_config('tournaone.owner_transfer', '', false);
reset role;
select tests.expect_equal((select owner_id::text from public.tournaments where id = current_setting('tests.t1')::uuid), :'orga', 'propriétaire inchangé');
set role authenticated;
select tests.login(:'orga');

-- ============ Transferts invalides : rien ne change ============
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t1'), :'arbitre')),
  'transfert à un arbitre refusé', 'Transfert impossible');
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t1'), :'sofia')),
  'transfert à une session anonyme refusé', 'Transfert impossible');
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t1'), :'joueur')),
  'transfert à un inconnu refusé', 'Transfert impossible');
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t3'), :'orga2')),
  'transfert d''un tournoi d''un autre refusé', 'Transfert impossible');
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t1'), :'orga')),
  'transfert à soi-même refusé', 'Transfert impossible');
select tests.expect_error($$select public.delete_my_account('["x"]')$$, 'forme invalide', 'Valeur invalide');
select tests.expect_error(format('select public.delete_my_account(%L)', jsonb_build_object(current_setting('tests.t1'), 12)), 'valeur invalide', 'Valeur invalide');
reset role;
select tests.expect_equal(tests.rows('auth.users', 'id', :'orga'), '1', 'échec : compte intact (transaction annulée)');
select tests.expect_equal(tests.rows('public.tournaments', 'owner_id', :'orga'), '2', 'échec : tournois intacts');

-- ============ Suppression d'Olivia : T1 transféré à Camille, T2 supprimé ============
set role authenticated;
select tests.login(:'orga');
select set_config('tests.r', public.delete_my_account(jsonb_build_object(current_setting('tests.t1'), :'coorga'))::text, false);
reset role;
select tests.expect_equal(current_setting('tests.r'), '{"deleted": true, "transferred": 1, "photos_deleted": 2, "tournaments_deleted": 1}', 'résultat');
select tests.expect_equal(tests.rows('auth.users', 'id', :'orga'), '0', 'compte supprimé');
select tests.expect_equal(tests.rows('public.profiles', 'id', :'orga'), '0', 'profil supprimé');
select tests.expect_equal((select owner_id::text from public.tournaments where id = current_setting('tests.t1')::uuid), :'coorga', 'T1 : Camille propriétaire');
select tests.expect_equal((select role || '/' || joined_via_link from public.tournament_members where tournament_id = current_setting('tests.t1')::uuid and user_id = :'coorga'),
  'organizer/false', 'T1 : Camille organisatrice, accès permanent');
select tests.expect_equal((select string_agg(role::text, ',' order by role) from public.tournament_members where tournament_id = current_setting('tests.t1')::uuid),
  'organizer,co_organizer,referee', 'T1 : le reste de l''équipe garde ses rôles');
select tests.expect_equal(tests.rows('public.tournaments', 'id', current_setting('tests.t2')), '0', 'T2 supprimé');
select tests.expect_equal(tests.rows('public.draws', 'tournament_id', current_setting('tests.t2')), '0', 'T2 : tableaux supprimés');
select tests.expect_equal(tests.rows('public.tournament_members', 'user_id', :'orga'), '0', 'rôles (arbitre de T3) supprimés');
select tests.expect_equal(tests.rows('public.tournament_follows', 'user_id', :'orga'), '0', 'suivis supprimés');
select tests.expect_equal(tests.rows('public.tournament_photos', 'author_id', :'orga'), '0', 'photos d''Olivia supprimées (T1 et T3)');
select tests.expect_equal(tests.rows('public.tournament_photos', 'tournament_id', current_setting('tests.t3')), '1', 'T3 : la photo de Jules reste');
select tests.expect_equal(tests.rows('auth.users', 'id', :'sofia'), '1', 'Sofia (anonyme) intacte');

-- Camille (nouvelle propriétaire) gère T1.
set role authenticated;
select tests.login(:'coorga');
select tests.expect_equal(public.is_tournament_member(current_setting('tests.t1')::uuid, array['organizer']::public.member_role[])::text, 'true', 'Camille organisatrice de T1');
select tests.expect_equal(jsonb_array_length(public.account_deletion_summary() -> 'tournaments')::text, '1', 'Camille : T1 dans son résumé');

-- ============ Suppression de Jules (joueur) ============
select tests.login(:'joueur');
select tests.expect_equal(public.account_deletion_summary() ->> 'teams', '1', 'résumé : 1 équipe inscrite');
select tests.expect_equal(public.account_deletion_summary() ->> 'feedback', '1', 'résumé : 1 suggestion');
select tests.expect_equal(public.delete_my_account() ->> 'tournaments_deleted', '0', 'joueur : aucun tournoi');
reset role;
select tests.expect_equal(tests.rows('auth.users', 'id', :'joueur'), '0', 'compte supprimé');
select tests.expect_equal(tests.rows('public.profiles', 'id', :'joueur'), '0', 'profil et préférences supprimés');
select tests.expect_equal(tests.rows('public.push_tokens', 'user_id', :'joueur'), '0', 'jetons de notification supprimés');
select tests.expect_equal(tests.rows('public.predictions', 'user_id', :'joueur'), '0', 'pronostics supprimés');
select tests.expect_equal(tests.rows('public.tournament_follows', 'user_id', :'joueur'), '0', 'suivis supprimés');
select tests.expect_equal(tests.rows('public.gallery_reminders', 'user_id', :'joueur'), '0', 'rappels supprimés');
select tests.expect_equal(tests.rows('public.tournament_photos', 'tournament_id', current_setting('tests.t3')), '0', 'photo de Jules supprimée');
select tests.expect_equal(tests.rows('public.match_reaction_marks', 'actor', md5('u:' || :'joueur')), '0', 'réactions du compte supprimées');
select tests.expect_equal((select sum(count)::text from public.match_reaction_counts where tournament_id = current_setting('tests.t3')::uuid), '1', 'compteur anonyme du match gardé');
select tests.expect_equal((select coalesce(registered_by::text, 'null') || '/' || status from public.teams where id = tests.team('tests.d3', 1)),
  'null/confirmed', 'équipe inscrite gardée, sans lien vers le compte');
select tests.expect_equal((select coalesce(user_id::text, 'null') || '/' || coalesce(screenshot_path, 'null') || '/' || reply_by_email || '/' || message from public.feedback),
  'null/null/false/Le score ne s''affiche pas', 'suggestion anonymisée, capture retirée');
select tests.expect_equal((select count(*)::text from auth.users), '4', 'autres comptes intacts (Camille, arbitre, Sofia, Autre Orga)');
select tests.expect_equal(tests.rows('public.tournaments', 'owner_id', :'orga2'), '1', 'tournoi d''un autre intact');

-- ============ Fichiers sans ligne : tâche de nuit ============
-- Capture récente d'un compte existant, sans suggestion (formulaire en cours) : gardée.
insert into storage.objects (bucket_id, name) values ('feedback-screenshots', :'coorga' || '/22222222-2222-4222-8222-222222222222.png');
select set_config('tests.secret', (select secret from private.gallery_cleanup), false);
set role service_role;
select set_config('tests.c', public.gallery_cleanup_files(current_setting('tests.secret'))::text, false);
reset role;
select tests.expect_equal((select string_agg(x, ',' order by x) from jsonb_array_elements_text(current_setting('tests.c')::jsonb -> 'files') x),
  (select string_agg(x, ',' order by x) from unnest(array[
    current_setting('tests.t1') || '/' || current_setting('tests.po1') || '.jpg', current_setting('tests.t1') || '/' || current_setting('tests.po1') || '-t.jpg',
    current_setting('tests.t3') || '/' || current_setting('tests.po3') || '.jpg', current_setting('tests.t3') || '/' || current_setting('tests.po3') || '-t.jpg',
    current_setting('tests.t3') || '/' || current_setting('tests.pj') || '.jpg', current_setting('tests.t3') || '/' || current_setting('tests.pj') || '-t.jpg']) x),
  'nuit : fichiers des photos supprimées');
select tests.expect_equal(current_setting('tests.c')::jsonb ->> 'media', format('["%s/logo-abcdefgh12.png"]', current_setting('tests.t2')), 'nuit : logo du tournoi supprimé seulement');
select tests.expect_equal(current_setting('tests.c')::jsonb ->> 'screenshots', format('["%s/11111111-1111-4111-8111-111111111111.png"]', :'joueur'),
  'nuit : capture de la suggestion anonymisée seulement');
update storage.objects set created_at = now() - interval '2 days' where name like :'coorga' || '/%';
set role service_role;
select tests.expect_equal(jsonb_array_length(public.gallery_cleanup_files(current_setting('tests.secret')) -> 'screenshots')::text, '2', 'nuit : capture abandonnée depuis plus d''un jour');
reset role;

select 'SUPPRESSION DU COMPTE : tous les tests passent' as resultat;
