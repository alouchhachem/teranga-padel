-- =============================================================================
-- Appels et annonces : e-mail de secours « indisponible » dès que le site répond en erreur (404, 5xx, délai
-- dépassé), au lieu d'attendre 3 minutes. Le reste de `process_notifications` est inchangé.
-- =============================================================================

-- Lit les réponses d'Expo (net._http_response), retire les appareils désinscrits, bascule sur l'e-mail de
-- secours, et clôt les envois restés sans réponse. Appelée chaque minute (pg_cron) et à chaque lecture du détail.
create or replace function public.process_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d public.notification_deliveries;
  r record;
  v_tickets jsonb;
  v_ticket jsonb;
  v_ok boolean;
  v_error text;
  v_index integer;
  v_fallback uuid[] := '{}';
  v_count integer := 0;
begin
  for d in
    select * from public.notification_deliveries x
    where x.channel = 'push' and x.status = 'pending' and x.push_request is not null
    for update skip locked
  loop
    select * into r from net._http_response h where h.id = d.push_request;
    if r.id is null then
      if d.updated_at < now() - interval '2 minutes' then
        if private.push_failed(d.id, 'timeout') then v_fallback := v_fallback || d.id; end if;
        v_count := v_count + 1;
      end if;
      continue;
    end if;
    v_count := v_count + 1;
    if coalesce(r.timed_out, false) or r.status_code is distinct from 200 then
      if private.push_failed(d.id, case when r.timed_out then 'timeout' else 'push_error' end) then v_fallback := v_fallback || d.id; end if;
      continue;
    end if;
    begin
      v_tickets := coalesce(r.content::jsonb -> 'data', '[]'::jsonb);
    exception when others then
      v_tickets := '[]'::jsonb;
    end;
    if jsonb_typeof(v_tickets) <> 'array' then
      v_tickets := jsonb_build_array(v_tickets);
    end if;
    v_ok := false;
    v_error := null;
    v_index := 0;
    for v_ticket in select value from jsonb_array_elements(v_tickets) loop
      v_index := v_index + 1;
      if v_ticket ->> 'status' = 'ok' then
        v_ok := true;
      elsif v_ticket -> 'details' ->> 'error' = 'DeviceNotRegistered' then
        delete from public.push_tokens where token = d.push_tokens[v_index];
        v_error := coalesce(v_error, 'device_not_registered');
      else
        v_error := coalesce(v_error, 'push_error');
      end if;
    end loop;
    if v_ok then
      update public.notification_deliveries set status = 'ok', error = null, updated_at = now() where id = d.id;
    elsif private.push_failed(d.id, coalesce(v_error, 'push_error')) then
      v_fallback := v_fallback || d.id;
    end if;
  end loop;
  if cardinality(v_fallback) > 0 then
    perform private.dispatch_emails(v_fallback);
  end if;
  -- Le site a répondu en erreur (adresse sans la route, panne) ou pas dans le délai : e-mail indisponible.
  update public.notification_deliveries e
  set status = 'failed', error = 'email_unavailable', email_secret = null, updated_at = now()
  from net._http_response h
  where e.channel = 'email' and e.status in ('pending', 'sending') and h.id = e.email_request
    and (coalesce(h.timed_out, false) or h.status_code is null or h.status_code not between 200 and 299);
  -- E-mails sans compte rendu du site au bout de 3 minutes (site injoignable, envoi interrompu).
  update public.notification_deliveries
  set status = 'failed', error = 'email_unavailable', email_secret = null, updated_at = now()
  where channel = 'email' and status in ('pending', 'sending') and updated_at < now() - interval '3 minutes';
  return v_count;
end;
$$;

revoke execute on function public.process_notifications() from public, anon, authenticated;
