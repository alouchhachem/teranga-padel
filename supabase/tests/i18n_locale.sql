-- Tests de la langue des profils (profiles.locale) : inscription, contrainte, RLS et recopie dans
-- les métadonnées du compte (lues par les modèles d'e-mail). Sur un Postgres nu :
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/… -f supabase/tests/i18n_locale.sql
-- Chaque échec lève une erreur ; « LANGUES : tous les tests passent » à la fin.
\set ON_ERROR_STOP 1

create schema tests_i18n;
grant usage on schema tests_i18n to anon, authenticated;

create function tests_i18n.expect_equal(actual text, expected text, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'ÉCHEC % : « % » au lieu de « % »', label, actual, expected;
  end if;
end;
$$;

create function tests_i18n.expect_error(sql text, label text) returns void
language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'ÉCHEC % : aucune erreur levée', label;
end;
$$;

create function tests_i18n.login(p_user text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
end;
$$;

grant execute on all functions in schema tests_i18n to anon, authenticated;

-- Inscriptions : langue envoyée dans options.data.locale, absente ou inconnue.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000e1', 'anna@test.de', '{"display_name":"Anna","locale":"de"}'),
  ('00000000-0000-4000-8000-0000000000e2', 'jan@test.pl', '{"display_name":"Jan","locale":"pl"}'),
  ('00000000-0000-4000-8000-0000000000e3', 'paul@test.fr', '{"display_name":"Paul"}'),
  ('00000000-0000-4000-8000-0000000000e4', 'gio@test.it', '{"display_name":"Gio","locale":"it"}'),
  ('00000000-0000-4000-8000-0000000000e5', 'x@test.nl', '{"display_name":"","locale":"nl"}');

\set anna '00000000-0000-4000-8000-0000000000e1'
\set jan '00000000-0000-4000-8000-0000000000e2'

select tests_i18n.expect_equal((select locale from public.profiles where id = :'anna'), 'de', 'inscription en allemand');
select tests_i18n.expect_equal((select locale from public.profiles where id = :'jan'), 'pl', 'inscription en polonais');
select tests_i18n.expect_equal((select locale from public.profiles where id = '00000000-0000-4000-8000-0000000000e3'), 'fr', 'sans langue : français');
select tests_i18n.expect_equal((select locale from public.profiles where id = '00000000-0000-4000-8000-0000000000e4'), 'fr', 'langue inconnue : français');
select tests_i18n.expect_equal((select display_name from public.profiles where id = '00000000-0000-4000-8000-0000000000e5'), 'Speler', 'nom de repli dans la langue du compte');

-- Contrainte : seulement les 6 langues.
select tests_i18n.expect_error(format($$update public.profiles set locale = 'it' where id = %L$$, :'anna'), 'langue non prise en charge refusée');

-- Chacun change sa propre langue (RLS), et elle est recopiée dans les métadonnées du compte.
set role authenticated;
select tests_i18n.login(:'anna');
update public.profiles set locale = 'en' where id = :'anna';
update public.profiles set locale = 'es' where id = :'jan';
reset role;
select tests_i18n.expect_equal((select locale from public.profiles where id = :'anna'), 'en', 'changement de sa propre langue');
select tests_i18n.expect_equal((select locale from public.profiles where id = :'jan'), 'pl', 'langue d''un autre compte inchangée (RLS)');
select tests_i18n.expect_equal((select raw_user_meta_data ->> 'locale' from auth.users where id = :'anna'), 'en', 'langue recopiée pour les e-mails');
select tests_i18n.expect_equal((select raw_user_meta_data ->> 'display_name' from auth.users where id = :'anna'), 'Anna', 'autres métadonnées conservées');

-- La fonction de recopie n'est pas appelable directement.
set role authenticated;
select tests_i18n.expect_error('select public.sync_profile_locale()', 'recopie non exposée');
reset role;

select 'LANGUES : tous les tests passent' as resultat;
