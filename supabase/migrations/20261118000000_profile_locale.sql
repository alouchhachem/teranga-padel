-- Langue de l'utilisateur (site et application en fr, en, es, de, pl, nl).
--
-- profiles.locale : langue choisie (ou détectée) sur le site ou l'application, enregistrée sur le
-- profil quand l'utilisateur est connecté. Elle est recopiée dans les métadonnées du compte
-- (auth.users.raw_user_meta_data.locale) : les modèles d'e-mail de Supabase (confirmation,
-- mot de passe oublié) ne lisent que ces métadonnées ({{ .Data.locale }}).

alter table public.profiles
  add column locale text not null default 'fr'
  constraint profiles_locale_check check (locale in ('fr', 'en', 'es', 'de', 'pl', 'nl'));

comment on column public.profiles.locale is
  'Langue de l''utilisateur (fr, en, es, de, pl, nl) : interface par défaut et e-mails. Recopiée dans auth.users.raw_user_meta_data.locale.';

-- Comptes existants : la langue éventuellement envoyée à l'inscription.
update public.profiles p
set locale = u.raw_user_meta_data ->> 'locale'
from auth.users u
where u.id = p.id and u.raw_user_meta_data ->> 'locale' in ('fr', 'en', 'es', 'de', 'pl', 'nl');

-- Inscription : la langue vient de options.data.locale (web et mobile) ; inconnue → français.
-- Nom de repli (moins de 2 caractères) dans la langue du compte.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_locale text;
begin
  v_locale := coalesce(new.raw_user_meta_data ->> 'locale', 'fr');
  if v_locale not in ('fr', 'en', 'es', 'de', 'pl', 'nl') then
    v_locale := 'fr';
  end if;
  v_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_name := btrim(left(btrim(v_name), 50));
  if char_length(v_name) < 2 then
    v_name := case v_locale
      when 'en' then 'Player' when 'es' then 'Jugador' when 'de' then 'Spieler'
      when 'pl' then 'Gracz' when 'nl' then 'Speler' else 'Joueur' end;
  end if;

  insert into public.profiles (id, display_name, locale) values (new.id, v_name, v_locale);
  return new;
end;
$$;

-- Changement de langue (profil) : recopie dans les métadonnées du compte, lues par les e-mails.
create function public.sync_profile_locale() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update auth.users
  set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('locale', new.locale)
  where id = new.id and (raw_user_meta_data ->> 'locale') is distinct from new.locale;
  return new;
end;
$$;

revoke execute on function public.sync_profile_locale() from public, anon, authenticated;

create trigger profiles_sync_locale after update of locale on public.profiles
  for each row when (old.locale is distinct from new.locale)
  execute function public.sync_profile_locale();
