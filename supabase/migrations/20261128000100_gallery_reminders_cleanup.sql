-- =============================================================================
-- Galerie photos : la tâche de nuit (`gallery_purge`) retire aussi les rappels « suppression dans 2 jours » des
-- galeries fermées (expirées ou désactivées), envoyés ou non : la file ne garde pas d'adresses inutiles.
-- =============================================================================

create or replace function public.gallery_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  with gone as (
    delete from public.tournament_photos p
    using public.tournaments t
    where t.id = p.tournament_id
      and (not public.gallery_open(t.ends_on, t.gallery)
        or (p.status = 'uploading' and p.created_at < now() - interval '1 hour')
        or (p.status <> 'uploading' and p.created_at < now() - interval '1 hour' and not exists (
          select 1 from storage.objects o where o.bucket_id = 'tournament-photos' and o.name = p.tournament_id || '/' || p.id || '.jpg')))
    returning p.id
  )
  select count(*) into v_count from gone;

  -- Rappels des galeries fermées (expirées ou désactivées) : plus utiles, adresses retirées de la file.
  delete from public.gallery_reminders r
  using public.tournaments t
  where t.id = r.tournament_id and not public.gallery_open(t.ends_on, t.gallery);

  -- Rappels : suppression dans 2 jours au plus (la veille du dernier jour, ou le dernier jour si la galerie a
  -- été activée tard), une fois par contributeur (compte non anonyme ayant une photo).
  insert into public.gallery_reminders (tournament_id, user_id)
  select distinct p.tournament_id, p.author_id
  from public.tournament_photos p
  join public.tournaments t on t.id = p.tournament_id
  join auth.users u on u.id = p.author_id and not coalesce(u.is_anonymous, false)
  where p.status <> 'uploading'
    and public.gallery_open(t.ends_on, t.gallery)
    and (now() at time zone 'Europe/Paris')::date >= public.gallery_until(t.ends_on, t.gallery) - 1
  on conflict do nothing;
  return v_count;
end;
$$;
revoke execute on function public.gallery_purge() from public, anon, authenticated;
