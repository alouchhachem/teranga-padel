-- Tests « Suggestions et problèmes » : administrateur (attribué par la base, jamais par l'utilisateur),
-- envoi (compte requis, limites, capture dans son dossier), confidentialité des demandes et des captures,
-- boîte de réception, statut et réponse visible par l'auteur, données de notification (rôle service).
-- Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/retours.sql
-- Chaque échec lève une erreur ; « RETOURS : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1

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

create function tests.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
end;
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

\set admin '00000000-0000-4000-8000-0000000000a1'
\set joueur '00000000-0000-4000-8000-00000000000b'
\set autre '00000000-0000-4000-8000-00000000000c'

-- ============ Administrateur ============
-- Le compte administrateur est créé après la migration : la règle s'applique à la création du compte.
insert into auth.users (id, email, raw_user_meta_data) values
  (:'joueur', 'joueur@test.fr', '{"display_name":"Léa Martin","locale":"en"}'),
  (:'autre', 'autre@test.fr', '{"display_name":"Karim Benali"}');
select tests.expect_equal((select count(*)::text from public.app_admins), '0', 'aucun administrateur au départ');
insert into public.app_admin_emails (email) values ('admin@test.fr');
insert into auth.users (id, email, raw_user_meta_data) values (:'admin', 'Admin@Test.fr', '{"display_name":"Admin"}');
select tests.expect_equal((select string_agg(user_id::text, ',') from public.app_admins), :'admin', 'administrateur à la création du compte');
-- Changement d'adresse vers une adresse administrateur.
insert into public.app_admin_emails (email) values ('nouvel-admin@test.fr');
update auth.users set email = 'nouvel-admin@test.fr' where id = :'autre';
select tests.expect_equal((select count(*)::text from public.app_admins), '2', 'administrateur au changement d''adresse');
delete from public.app_admins where user_id = :'autre';
update auth.users set email = 'autre@test.fr' where id = :'autre';
delete from public.app_admin_emails where email = 'nouvel-admin@test.fr';

set role authenticated;
select tests.login(:'joueur');
select tests.expect_equal(public.is_app_admin()::text, 'false', 'joueur : pas administrateur');
select tests.expect_error(format($$insert into public.app_admins (user_id) values (%L)$$, :'joueur'), 'se rendre administrateur : refusé');
select tests.expect_error($$insert into public.app_admin_emails (email) values ('joueur@test.fr')$$, 'ajouter une adresse : refusé');
select tests.expect_error($$select count(*) from public.app_admin_emails$$, 'adresses illisibles');
select tests.expect_equal((select count(*)::text from public.app_admins), '0', 'liste des administrateurs illisible');
select tests.login(:'admin');
select tests.expect_equal(public.is_app_admin()::text, 'true', 'administrateur reconnu');
select tests.expect_equal((select count(*)::text from public.app_admins), '1', 'l''administrateur voit sa ligne');

-- ============ Envoi ============
set role anon;
select tests.login(null);
select tests.expect_error($$select public.submit_feedback('idea', 'Une idée géniale', null, true, '{}')$$, 'sans compte : refusé');
set role authenticated;
select tests.login(:'joueur');
select tests.expect_error($$select public.submit_feedback('idea', 'abc', null, true, '{}')$$, 'message trop court', 'Message');
select tests.expect_error(format($$select public.submit_feedback('idea', %L, null, true, '{}')$$, repeat('x', 2001)), 'message trop long', 'Message');
select tests.expect_error($$select public.submit_feedback('idea', 'Une idée géniale', null, true, '{"email":"x@y.fr"}')$$, 'contexte : clé inconnue', 'Contexte');
select tests.expect_error($$select public.submit_feedback('idea', 'Une idée géniale', null, true, '{"platform":"windows"}')$$, 'contexte : plateforme inconnue', 'Contexte');
select tests.expect_error($$insert into public.feedback (user_id, kind, message) values (auth.uid(), 'idea', 'Insertion directe')$$, 'insertion directe refusée');

select set_config('tests.f1', public.submit_feedback('idea', 'Imprimer les feuilles de match de chaque terrain', null, true,
  '{"route":"/tournoi/x/planning","platform":"ios","appVersion":"1.0.0","locale":"fr","tournamentName":"Open du Lac","device":"iPhone"}')::text, false);

-- Capture : dans son dossier (Storage), problème seulement, fichier existant.
select set_config('tests.shot', :'joueur' || '/11111111-1111-4111-8111-111111111111.png', false);
insert into storage.objects (bucket_id, name) values ('feedback-screenshots', current_setting('tests.shot'));
select tests.expect_error(format($$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', %L)$$, :'autre' || '/22222222-2222-4222-8222-222222222222.png'),
  'capture dans le dossier d''un autre : refusée');
select tests.expect_error(format($$select public.submit_feedback('idea', 'Avec une capture', %L, true, '{}')$$, current_setting('tests.shot')), 'capture sur une suggestion', 'Capture');
select tests.expect_error(format($$select public.submit_feedback('bug', 'Capture absente', %L, true, '{}')$$, :'joueur' || '/33333333-3333-4333-8333-333333333333.png'), 'capture inexistante', 'Capture');
select set_config('tests.f2', public.submit_feedback('bug', 'Le score ne s''enregistre pas sans réseau', current_setting('tests.shot'), false, '{"platform":"android"}')::text, false);
select tests.expect_equal((select string_agg(kind || ':' || status || ':' || reply_by_email, ',' order by created_at, kind) from public.feedback), 'idea:new:true,bug:new:false', 'deux demandes, statut Nouveau');

-- Confidentialité : un autre compte ne voit ni les demandes ni la capture.
select tests.login(:'autre');
select tests.expect_equal((select count(*)::text from public.feedback), '0', 'demandes des autres invisibles');
select tests.expect_equal((select count(*)::text from storage.objects), '0', 'captures des autres invisibles');
select tests.expect_error($$select public.admin_list_feedback()$$, 'boîte de réception refusée', 'Réservé');
select tests.expect_error(format($$select public.admin_update_feedback(%L, 'done', 'Réponse pirate')$$, current_setting('tests.f1')), 'réponse refusée', 'Réservé');
select tests.expect_error($$update public.feedback set status = 'done'$$, 'modification directe refusée');
select tests.expect_error(format($$select public.feedback_notification(%L)$$, current_setting('tests.f1')), 'notification : rôle service seulement');

-- Limite : 10 demandes par 24 h.
select public.submit_feedback('question', 'Question numéro ' || n, null, true, '{}') from generate_series(1, 10) n;
select tests.expect_error($$select public.submit_feedback('question', 'Une de trop ici', null, true, '{}')$$, '11e demande en 24 h', 'beaucoup de messages');

-- ============ Boîte de réception (administrateur) ============
select tests.login(:'admin');
select tests.expect_equal(jsonb_array_length(public.admin_list_feedback())::text, '12', 'l''administrateur voit tout');
select tests.expect_equal((select x ->> 'author_email' || '|' || (x ->> 'author_name') || '|' || (x ->> 'author_locale') from jsonb_array_elements(public.admin_list_feedback()) x where x ->> 'id' = current_setting('tests.f1')),
  'joueur@test.fr|Léa Martin|en', 'auteur : nom, e-mail, langue');
select tests.expect_equal((select count(*)::text from storage.objects where bucket_id = 'feedback-screenshots'), '1', 'l''administrateur lit la capture');
select tests.expect_equal((public.admin_update_feedback(current_setting('tests.f1')::uuid, 'planned', '  Bonne idée, prévue pour décembre.  ') ->> 'reply'), 'Bonne idée, prévue pour décembre.', 'réponse enregistrée');
select public.admin_update_feedback(current_setting('tests.f2')::uuid, 'in_progress', null);
select tests.expect_error($$select public.admin_update_feedback('00000000-0000-4000-8000-000000000999', 'done', null)$$, 'demande inconnue', 'introuvable');

-- L'auteur voit le statut et la réponse dans « Mes demandes ».
select tests.login(:'joueur');
select tests.expect_equal((select status || '|' || reply || '|' || (replied_at is not null) from public.feedback where id = current_setting('tests.f1')::uuid),
  'planned|Bonne idée, prévue pour décembre.|true', 'réponse visible par l''auteur');
select tests.expect_equal((select status::text from public.feedback where id = current_setting('tests.f2')::uuid), 'in_progress', 'statut visible par l''auteur');
select tests.expect_equal((select count(*)::text from storage.objects), '1', 'l''auteur relit sa capture');

-- ============ Notification (serveur, rôle service) : une seule fois ============
reset role;
set role service_role;
select tests.expect_equal((select string_agg(x ->> 'email', ',') from jsonb_array_elements(public.feedback_notification(current_setting('tests.f2')::uuid) -> 'admins') x), 'Admin@Test.fr', 'adresses des administrateurs');
select tests.expect_equal((public.feedback_notification(current_setting('tests.f2')::uuid) is null)::text, 'true', 'déjà notifiée');

reset role;
select 'RETOURS : tous les tests passent' as resultat;
