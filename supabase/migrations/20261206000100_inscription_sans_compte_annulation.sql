-- Inscription sans compte : page d'annulation. `get_guest_registration` renvoyait « status = ok » à la place du
-- statut de l'équipe (même clé que le récapitulatif) : le résultat de la recherche passe dans `found`.
--   { found: false } | récapitulatif (status = statut de l'équipe) + { found: true, in_pool, can_cancel, locale }
create or replace function public.get_guest_registration(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.team_contacts;
  x public.teams;
begin
  c := public.guest_contact_by_token(p_token);
  if c.team_id is null then
    return jsonb_build_object('found', false);
  end if;
  select * into x from public.teams where id = c.team_id;
  return public.team_mail_summary(c.team_id) || jsonb_build_object(
    'found', true,
    'in_pool', exists (select 1 from public.pool_teams pt where pt.team_id = x.id),
    'can_cancel', x.status in ('pending', 'waitlisted', 'confirmed') and not exists (select 1 from public.pool_teams pt where pt.team_id = x.id),
    'locale', c.locale
  );
end;
$$;
revoke execute on function public.get_guest_registration(text) from public;
grant execute on function public.get_guest_registration(text) to anon, authenticated;
