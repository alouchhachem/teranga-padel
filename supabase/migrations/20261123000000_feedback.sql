-- =============================================================================
-- « Suggestions et problèmes » : demandes des personnes connectées et boîte de réception de l'administrateur.
--
--   app_admins        : comptes administrateurs de Teranga Padel (jamais modifiable par un utilisateur : pas de
--                       règle d'écriture ; seulement par SQL / la base).
--   app_admin_emails  : adresses à rendre administrateur à la création du compte (lue par un déclencheur).
--   feedback          : demandes (type, message, capture facultative, réponse par e-mail, contexte technique,
--                       statut, réponse de l'administrateur).
--   Storage           : bucket PRIVÉ `feedback-screenshots` (captures d'écran, 5 Mo, PNG / JPEG / WebP) ;
--                       chacun dépose et relit ses fichiers dans le dossier de son compte ; l'administrateur
--                       lit tout.
--   submit_feedback(...)                 : envoi (compte connecté ; 10 demandes par 24 h au plus).
--   admin_list_feedback()                : boîte de réception (administrateur ; nom et e-mail de l'auteur).
--   admin_update_feedback(id, statut, réponse) : statut et réponse (administrateur).
--   feedback_notification(id)           : données de l'e-mail à l'administrateur (rôle service seulement).
--
-- Ajouter un administrateur plus tard (SQL, éditeur du projet) :
--   insert into public.app_admins (user_id) select id from auth.users where lower(email) = lower('<adresse>');
-- ou, si le compte n'existe pas encore :
--   insert into public.app_admin_emails (email) values (lower('<adresse>'));
-- =============================================================================

-- ---------- Administrateurs ----------------------------------------------------------------------------

create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table public.app_admins is 'Administrateurs de Teranga Padel (boîte de réception des suggestions). Modifiable seulement en SQL.';
alter table public.app_admins enable row level security;
create policy "Chacun sait s'il est administrateur"
  on public.app_admins for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.app_admins from anon, authenticated;
revoke all on public.app_admins from anon;

create table public.app_admin_emails (
  email text primary key check (email = lower(btrim(email)) and email like '%@%')
);
comment on table public.app_admin_emails is 'Adresses rendues administrateur à la création (ou au changement d''adresse) du compte.';
alter table public.app_admin_emails enable row level security;
revoke all on public.app_admin_emails from anon, authenticated;

insert into public.app_admin_emails (email) values ('hachem-10@hotmail.fr');
-- Compte déjà créé : administrateur tout de suite (aucun compte : rien à faire, le déclencheur s'en charge).
insert into public.app_admins (user_id)
select u.id from auth.users u where lower(u.email) in (select email from public.app_admin_emails)
on conflict do nothing;

create function public.grant_admin_by_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null and exists (select 1 from public.app_admin_emails e where e.email = lower(btrim(new.email))) then
    insert into public.app_admins (user_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.grant_admin_by_email() from public, anon, authenticated;

-- Après la création du profil (on_auth_user_created) : les déclencheurs s'exécutent par ordre alphabétique.
create trigger on_auth_user_created_grant_admin after insert on auth.users
  for each row execute function public.grant_admin_by_email();
create trigger on_auth_user_email_grant_admin after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public.grant_admin_by_email();

create function public.is_app_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where a.user_id = (select auth.uid()));
$$;
revoke execute on function public.is_app_admin() from public;
grant execute on function public.is_app_admin() to anon, authenticated;

-- ---------- Demandes -----------------------------------------------------------------------------------

create type public.feedback_kind as enum ('idea', 'bug', 'question');
create type public.feedback_status as enum ('new', 'in_progress', 'planned', 'done', 'rejected');

-- Contexte technique : écran, plateforme, version, langue, tournoi, appareil (rien d'autre).
create function public.is_feedback_context(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and jsonb_typeof(p) = 'object' and octet_length(p::text) <= 2000
    and not exists (
      select 1 from jsonb_each(p) e
      where e.key not in ('route', 'platform', 'appVersion', 'locale', 'tournamentId', 'tournamentName', 'device')
        or jsonb_typeof(e.value) not in ('string', 'null')
    )
    and coalesce(p ->> 'platform', 'web') in ('web', 'ios', 'android');
$$;

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.feedback_kind not null,
  message text not null check (char_length(btrim(message)) between 5 and 2000),
  -- Capture d'écran (problème) : `<compte>/<fichier>.png|jpg|webp` dans le bucket feedback-screenshots
  screenshot_path text check (screenshot_path is null or screenshot_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  reply_by_email boolean not null default true,
  context jsonb not null default '{}'::jsonb check (public.is_feedback_context(context)),
  status public.feedback_status not null default 'new',
  reply text check (reply is null or char_length(reply) <= 4000),
  replied_at timestamptz,
  -- E-mail de notification envoyé à l'administrateur (une seule fois)
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint feedback_screenshot_bug_check check (screenshot_path is null or kind = 'bug')
);
create index feedback_user_idx on public.feedback (user_id, created_at desc);
create index feedback_inbox_idx on public.feedback (status, created_at desc);
create trigger feedback_set_updated_at before update on public.feedback
  for each row execute function public.set_updated_at();
comment on table public.feedback is 'Suggestions, problèmes et questions envoyés par les personnes connectées.';

alter table public.feedback enable row level security;
create policy "Ses demandes ; toutes pour l'administrateur"
  on public.feedback for select to authenticated
  using (user_id = (select auth.uid()) or public.is_app_admin());
-- Aucune écriture directe : submit_feedback et admin_update_feedback.
revoke insert, update, delete, truncate on public.feedback from anon, authenticated;
revoke all on public.feedback from anon;

-- Envoi d'une demande. Renvoie son id.
create function public.submit_feedback(
  p_kind public.feedback_kind, p_message text, p_screenshot_path text, p_reply_by_email boolean, p_context jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour envoyer un message.' using errcode = '42501';
  end if;
  if (select count(*) from public.feedback f where f.user_id = v_uid and f.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'Vous avez envoyé beaucoup de messages aujourd''hui : réessayez demain.' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_message, ''))) not between 5 and 2000 then
    raise exception 'Message : 5 à 2000 caractères.' using errcode = '23514';
  end if;
  if p_screenshot_path is not null and (
    p_kind <> 'bug' or split_part(p_screenshot_path, '/', 1) <> v_uid::text
    or not exists (select 1 from storage.objects o where o.bucket_id = 'feedback-screenshots' and o.name = p_screenshot_path)
  ) then
    raise exception 'Capture d''écran introuvable : joignez-la à nouveau.' using errcode = 'P0001';
  end if;
  if not public.is_feedback_context(coalesce(p_context, '{}'::jsonb)) then
    raise exception 'Contexte technique invalide.' using errcode = '23514';
  end if;
  insert into public.feedback (user_id, kind, message, screenshot_path, reply_by_email, context)
  values (v_uid, p_kind, btrim(p_message), p_screenshot_path, coalesce(p_reply_by_email, true), coalesce(p_context, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;

-- Ligne de la boîte de réception (administrateur) : demande + nom, e-mail et langue de l'auteur.
create function public.feedback_admin_row(f public.feedback) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(f) - 'notified_at' || jsonb_build_object(
    'author_name', (select p.display_name from public.profiles p where p.id = f.user_id),
    'author_locale', (select p.locale from public.profiles p where p.id = f.user_id),
    'author_email', (select u.email from auth.users u where u.id = f.user_id)
  );
$$;
revoke execute on function public.feedback_admin_row(public.feedback) from public, anon, authenticated;

create function public.admin_list_feedback() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then
    raise exception 'Réservé à l''administrateur.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(public.feedback_admin_row(f) order by f.created_at desc), '[]'::jsonb) from public.feedback f);
end;
$$;

-- Statut et réponse (visible par l'auteur dans « Mes demandes »). Renvoie la demande à jour.
create function public.admin_update_feedback(p_id uuid, p_status public.feedback_status, p_reply text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.feedback;
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  if not public.is_app_admin() then
    raise exception 'Réservé à l''administrateur.' using errcode = '42501';
  end if;
  if char_length(v_reply) > 4000 then
    raise exception 'Réponse : 4000 caractères au plus.' using errcode = '23514';
  end if;
  update public.feedback x set
    status = p_status,
    reply = v_reply,
    replied_at = case when v_reply is distinct from x.reply then (case when v_reply is null then null else now() end) else x.replied_at end
  where x.id = p_id
  returning * into f;
  if not found then
    raise exception 'Demande introuvable.' using errcode = 'P0002';
  end if;
  return public.feedback_admin_row(f);
end;
$$;

-- E-mail de notification (serveur du site, clé « service ») : la demande, son auteur et les adresses des
-- administrateurs ; marque la demande comme notifiée (null si déjà fait ou introuvable).
create function public.feedback_notification(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.feedback;
begin
  update public.feedback set notified_at = now() where id = p_id and notified_at is null returning * into f;
  if not found then
    return null;
  end if;
  return public.feedback_admin_row(f) || jsonb_build_object(
    'admins', (
      select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'locale', coalesce(p.locale, 'fr'))), '[]'::jsonb)
      from public.app_admins a join auth.users u on u.id = a.user_id left join public.profiles p on p.id = a.user_id
      where u.email is not null)
  );
end;
$$;

revoke execute on function public.submit_feedback(public.feedback_kind, text, text, boolean, jsonb) from public, anon;
revoke execute on function public.admin_list_feedback() from public, anon;
revoke execute on function public.admin_update_feedback(uuid, public.feedback_status, text) from public, anon;
revoke execute on function public.feedback_notification(uuid) from public, anon, authenticated;
grant execute on function public.submit_feedback(public.feedback_kind, text, text, boolean, jsonb) to authenticated;
grant execute on function public.admin_list_feedback() to authenticated;
grant execute on function public.admin_update_feedback(uuid, public.feedback_status, text) to authenticated;
grant execute on function public.feedback_notification(uuid) to service_role;

-- ---------- Captures d'écran (Storage, bucket privé) ---------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback-screenshots', 'feedback-screenshots', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "Captures : dépôt dans son dossier"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Captures : lecture par l'auteur et l'administrateur"
  on storage.objects for select to authenticated
  using (bucket_id = 'feedback-screenshots' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_app_admin()));
create policy "Captures : suppression par l'auteur"
  on storage.objects for delete to authenticated
  using (bucket_id = 'feedback-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
