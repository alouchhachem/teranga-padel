-- Le nom affiché calculé à l'inscription doit toujours respecter la contrainte
-- profiles.display_name (2 à 50 caractères), sinon l'inscription échoue :
--  - nom fourni (raw_user_meta_data.display_name) ou, à défaut, partie locale de l'e-mail ;
--  - espaces superflus retirés, troncature à 50 caractères ;
--  - moins de 2 caractères (ex. « a@x.fr ») : repli sur « Joueur ».
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_name := btrim(left(btrim(v_name), 50));
  if char_length(v_name) < 2 then
    v_name := 'Joueur';
  end if;

  insert into public.profiles (id, display_name) values (new.id, v_name);
  return new;
end;
$$;
