-- =============================================================================
-- Suivi des paiements des inscriptions (sans paiement en ligne) — maquettes Paiements-Web et Paiements-Mobile.
--
--   tournaments.currency          : monnaie du tournoi (EUR par défaut ; XOF sans décimales, GBP, CHF, PLN, USD)
--   draws.entry_fee / entry_fee_per : prix d'inscription du tableau (facultatif), par équipe ou par joueur
--   payments                      : paiements enregistrés (acomptes possibles), annulés plutôt que supprimés
--   team_payment_waivers          : équipes « offertes / exonérées » (waived)
--
-- Le prix et la monnaie sont publics (page publique, formulaire d'inscription : get_entry_fees). Les paiements et
-- les exonérations ne sont lisibles et modifiables que par l'organisateur et les co-organisateurs (y compris
-- entrés par lien) : RLS en lecture, écriture uniquement par des fonctions security definer qui vérifient le rôle.
-- Une équipe supprimée (retirée) garde ses paiements (team_id à null, nom gardé) : ils sont « à rembourser ».
-- Duplication : le prix et la monnaie suivent les colonnes copiées par duplicate_tournament, jamais les paiements.
-- Suppression de compte : created_by passe à null (le prénom affiché reste).
-- =============================================================================

-- ---------- Monnaie et prix ----------------------------------------------------------------------------------

alter table public.tournaments
  add column currency text not null default 'EUR'
    constraint tournaments_currency_check check (currency in ('EUR', 'XOF', 'GBP', 'CHF', 'PLN', 'USD'));

alter table public.draws
  add column entry_fee numeric(12, 2)
    constraint draws_entry_fee_check check (entry_fee is null or (entry_fee > 0 and entry_fee <= 10000000)),
  add column entry_fee_per text not null default 'team'
    constraint draws_entry_fee_per_check check (entry_fee_per in ('team', 'player'));

comment on column public.tournaments.currency is 'Monnaie des prix et des paiements (code ISO 4217).';
comment on column public.draws.entry_fee is 'Prix d''inscription (null : tableau gratuit, pas de suivi des paiements).';
comment on column public.draws.entry_fee_per is 'team : prix par équipe ; player : prix par joueur (dû = joueurs × prix).';

-- Nombre de décimales d'une monnaie (le franc CFA n'en a pas).
create function public.currency_decimals(p_currency text) returns integer
language sql immutable set search_path = '' as $$
  select case when p_currency = 'XOF' then 0 else 2 end;
$$;
grant execute on function public.currency_decimals(text) to anon, authenticated;

-- Prix d'un tableau : sans décimales si la monnaie du tournoi n'en a pas.
create function public.check_draw_entry_fee() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_currency text;
begin
  if new.entry_fee is not null then
    select t.currency into v_currency from public.tournaments t where t.id = new.tournament_id;
    if new.entry_fee <> round(new.entry_fee, public.currency_decimals(v_currency)) then
      raise exception 'Montant invalide : cette monnaie n''a pas de décimales.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger draws_check_entry_fee before insert or update of entry_fee on public.draws
  for each row execute function public.check_draw_entry_fee();

-- Monnaie : fixe dès qu'un paiement est enregistré ; prix déjà saisis compatibles.
create function public.check_tournament_currency() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.currency is distinct from old.currency then
    if exists (select 1 from public.payments p where p.tournament_id = new.id and p.cancelled_at is null) then
      raise exception 'La monnaie ne peut plus être changée : des paiements sont enregistrés.' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.draws d
      where d.tournament_id = new.id and d.entry_fee is not null
        and d.entry_fee <> round(d.entry_fee, public.currency_decimals(new.currency))
    ) then
      raise exception 'Montant invalide : cette monnaie n''a pas de décimales.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- ---------- Paiements --------------------------------------------------------------------------------------------

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  -- null : équipe supprimée (retirée) ; le paiement reste visible, à rembourser.
  team_id uuid references public.teams (id) on delete set null,
  draw_id uuid references public.draws (id) on delete set null,
  -- Noms gardés pour une équipe ou un tableau supprimés.
  team_label text not null,
  draw_label text not null,
  amount numeric(12, 2) not null constraint payments_amount_check check (amount > 0 and amount <= 10000000),
  -- 'online' : réservé au paiement en ligne (plus tard), jamais saisi à la main.
  method text not null constraint payments_method_check
    check (method in ('cash', 'card', 'transfer', 'cheque', 'mobile_money', 'other', 'online')),
  paid_on date not null default current_date,
  note text constraint payments_note_check check (note is null or char_length(note) <= 200),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_name text,
  -- Annulation (historique gardé) : erreur de saisie ou remboursement.
  cancelled_at timestamptz,
  cancelled_by_name text,
  cancel_reason text constraint payments_cancel_reason_check check (cancel_reason is null or cancel_reason in ('cancelled', 'refunded'))
);
create index payments_tournament_idx on public.payments (tournament_id, created_at);
create index payments_team_idx on public.payments (team_id) where team_id is not null;
create index payments_draw_idx on public.payments (draw_id) where draw_id is not null;
create index payments_created_by_idx on public.payments (created_by) where created_by is not null;
comment on table public.payments is
  'Paiements des inscriptions saisis par l''organisation (acomptes possibles). Lus et écrits par l''organisateur et les co-organisateurs uniquement.';

create table public.team_payment_waivers (
  team_id uuid primary key references public.teams (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  -- false : exonération retirée (ligne gardée : le temps réel ne transmet que les ajouts et modifications filtrés).
  waived boolean not null default true,
  waived_by uuid default auth.uid() references auth.users (id) on delete set null,
  waived_by_name text,
  updated_at timestamptz not null default now()
);
create index team_payment_waivers_tournament_idx on public.team_payment_waivers (tournament_id);
create index team_payment_waivers_waived_by_idx on public.team_payment_waivers (waived_by) where waived_by is not null;
comment on table public.team_payment_waivers is 'Équipes offertes / exonérées : rien n''est dû.';

create trigger tournaments_check_currency before update of currency on public.tournaments
  for each row execute function public.check_tournament_currency();

alter table public.payments enable row level security;
alter table public.team_payment_waivers enable row level security;

create policy "Paiements visibles par l'organisateur et les co-organisateurs"
  on public.payments for select to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]));
create policy "Exonérations visibles par l'organisateur et les co-organisateurs"
  on public.team_payment_waivers for select to authenticated
  using (public.is_tournament_member(tournament_id, array['organizer', 'co_organizer']::public.member_role[]));

-- Écriture uniquement par les fonctions ci-dessous.
revoke all on public.payments, public.team_payment_waivers from anon;
revoke insert, update, delete, truncate, references, trigger on public.payments, public.team_payment_waivers from authenticated;
grant select on public.payments, public.team_payment_waivers to authenticated;

-- ---------- Fonctions --------------------------------------------------------------------------------------------

create schema if not exists private;

-- Organisateur ou co-organisateur du tournoi, sinon erreur.
create function private.require_payment_manager(p_tournament_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_tournament_id is null
    or not public.is_tournament_member(p_tournament_id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Seuls l''organisateur et les co-organisateurs gèrent les paiements.' using errcode = '42501';
  end if;
end;
$$;

-- Nom affiché d'une équipe : private.team_label (migration des appels).

-- Équipe ou tableau supprimés : noms recopiés sur leurs paiements avant la suppression.
create function public.payments_keep_team_label() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.payments p
  set team_label = private.team_label(old.id),
      draw_label = coalesce((select d.name from public.draws d where d.id = old.draw_id), p.draw_label)
  where p.team_id = old.id;
  return old;
end;
$$;
create trigger teams_keep_payment_labels before delete on public.teams
  for each row execute function public.payments_keep_team_label();

-- Montant, moyen, date et note d'un paiement : vérifiés avant toute écriture.
create function private.check_payment_input(p_tournament_id uuid, p_amount numeric, p_method text, p_paid_on date, p_note text)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_currency text;
begin
  select t.currency into v_currency from public.tournaments t where t.id = p_tournament_id;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then
    raise exception 'Montant invalide.' using errcode = '23514';
  end if;
  if p_amount <> round(p_amount, public.currency_decimals(v_currency)) then
    raise exception 'Montant invalide : cette monnaie n''a pas de décimales.' using errcode = '23514';
  end if;
  if p_method is null or p_method not in ('cash', 'card', 'transfer', 'cheque', 'mobile_money', 'other') then
    raise exception 'Moyen de paiement inconnu.' using errcode = '23514';
  end if;
  if p_paid_on is null or p_paid_on < date '2000-01-01' or p_paid_on > current_date + 1 then
    raise exception 'Date de paiement invalide.' using errcode = '23514';
  end if;
  if p_note is not null and char_length(btrim(p_note)) > 200 then
    raise exception 'Note : 200 caractères au plus.' using errcode = '23514';
  end if;
end;
$$;

-- Enregistre un paiement (acompte ou solde) pour une équipe. Renvoie son id.
create function public.record_payment(p_team_id uuid, p_amount numeric, p_method text, p_paid_on date default null, p_note text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams;
  v_draw public.draws;
  v_id uuid;
begin
  select * into v_team from public.teams where id = p_team_id;
  select * into v_draw from public.draws where id = v_team.draw_id;
  perform private.require_payment_manager(v_draw.tournament_id);
  perform private.check_payment_input(v_draw.tournament_id, p_amount, p_method, coalesce(p_paid_on, current_date), p_note);
  insert into public.payments (tournament_id, team_id, draw_id, team_label, draw_label, amount, method, paid_on, note, created_by, created_by_name)
  values (
    v_draw.tournament_id, v_team.id, v_draw.id, private.team_label(v_team.id), v_draw.name, p_amount, p_method,
    coalesce(p_paid_on, current_date), nullif(btrim(p_note), ''), auth.uid(), public.staff_name(v_draw.tournament_id, auth.uid())
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Corrige un paiement non annulé (montant, moyen, date, note).
create function public.update_payment(p_payment_id uuid, p_amount numeric, p_method text, p_paid_on date, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.payments;
begin
  select * into v from public.payments where id = p_payment_id;
  perform private.require_payment_manager(v.tournament_id);
  if v.cancelled_at is not null then
    raise exception 'Ce paiement est annulé.' using errcode = '23514';
  end if;
  perform private.check_payment_input(v.tournament_id, p_amount, p_method, p_paid_on, p_note);
  update public.payments set
    amount = p_amount, method = p_method, paid_on = p_paid_on, note = nullif(btrim(p_note), ''),
    updated_at = now(), updated_by_name = public.staff_name(v.tournament_id, auth.uid())
  where id = p_payment_id;
end;
$$;

-- Annule un paiement (erreur de saisie, ou remboursement : p_reason = 'refunded'). Il reste dans l'historique.
create function public.cancel_payment(p_payment_id uuid, p_reason text default 'cancelled')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.payments;
begin
  select * into v from public.payments where id = p_payment_id;
  perform private.require_payment_manager(v.tournament_id);
  if coalesce(p_reason, '') not in ('cancelled', 'refunded') then
    raise exception 'Motif d''annulation inconnu.' using errcode = '23514';
  end if;
  update public.payments set
    cancelled_at = now(), cancel_reason = p_reason, cancelled_by_name = public.staff_name(v.tournament_id, auth.uid()), updated_at = now()
  where id = p_payment_id and cancelled_at is null;
end;
$$;

-- « Remettre à pas payé » : annule tous les paiements de l'équipe (et son exonération). Renvoie le nombre annulé.
create function public.reset_team_payments(p_team_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
  v_count integer;
begin
  select d.tournament_id into v_tournament from public.teams t join public.draws d on d.id = t.draw_id where t.id = p_team_id;
  perform private.require_payment_manager(v_tournament);
  update public.payments set
    cancelled_at = now(), cancel_reason = 'cancelled', cancelled_by_name = public.staff_name(v_tournament, auth.uid()), updated_at = now()
  where team_id = p_team_id and cancelled_at is null;
  get diagnostics v_count = row_count;
  update public.team_payment_waivers set waived = false, updated_at = now() where team_id = p_team_id and waived;
  return v_count;
end;
$$;

-- « Offert / exonéré » : rien n'est dû pour l'équipe (p_waived = false : retire l'exonération).
create function public.set_team_payment_waived(p_team_id uuid, p_waived boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tournament uuid;
begin
  select d.tournament_id into v_tournament from public.teams t join public.draws d on d.id = t.draw_id where t.id = p_team_id;
  perform private.require_payment_manager(v_tournament);
  insert into public.team_payment_waivers (team_id, tournament_id, waived, waived_by, waived_by_name)
  values (p_team_id, v_tournament, coalesce(p_waived, false), auth.uid(), public.staff_name(v_tournament, auth.uid()))
  on conflict (team_id) do update set
    waived = excluded.waived, waived_by = excluded.waived_by, waived_by_name = excluded.waived_by_name, updated_at = now();
end;
$$;

-- « Tarifs des tableaux » : monnaie du tournoi et prix de chaque tableau, en une transaction.
-- p_fees : [{ "draw_id": "…", "amount": 20 | null, "per": "team" | "player" }] (tableaux non cités : inchangés).
create function public.set_payment_settings(p_tournament_id uuid, p_currency text, p_fees jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_fee jsonb;
  v_amount numeric;
  v_per text;
begin
  perform private.require_payment_manager(p_tournament_id);
  if p_currency is null or p_currency not in ('EUR', 'XOF', 'GBP', 'CHF', 'PLN', 'USD') then
    raise exception 'Monnaie inconnue.' using errcode = '23514';
  end if;
  if p_fees is not null and jsonb_typeof(p_fees) <> 'array' then
    raise exception 'Montant invalide.' using errcode = '23514';
  end if;
  for v_fee in select * from jsonb_array_elements(coalesce(p_fees, '[]'::jsonb)) loop
    if not exists (select 1 from public.draws d where d.id = (v_fee ->> 'draw_id')::uuid and d.tournament_id = p_tournament_id) then
      raise exception 'Tableau introuvable.' using errcode = 'P0002';
    end if;
    v_per := coalesce(v_fee ->> 'per', 'team');
    if v_per not in ('team', 'player') then
      raise exception 'Prix : par équipe ou par joueur.' using errcode = '23514';
    end if;
    v_amount := case when jsonb_typeof(v_fee -> 'amount') = 'number' then (v_fee ->> 'amount')::numeric end;
    if jsonb_typeof(v_fee -> 'amount') not in ('number', 'null') or (v_amount is not null and (v_amount <= 0 or v_amount > 10000000)) then
      raise exception 'Montant invalide.' using errcode = '23514';
    end if;
    if v_amount is not null and v_amount <> round(v_amount, public.currency_decimals(p_currency)) then
      raise exception 'Montant invalide : cette monnaie n''a pas de décimales.' using errcode = '23514';
    end if;
    update public.draws set entry_fee = v_amount, entry_fee_per = v_per, updated_at = now()
    where id = (v_fee ->> 'draw_id')::uuid
      and (entry_fee is distinct from v_amount or entry_fee_per is distinct from v_per);
  end loop;
  -- Après les prix : passer au franc CFA avec des prix entiers dans la même demande.
  update public.tournaments set currency = p_currency where id = p_tournament_id and currency is distinct from p_currency;
end;
$$;

-- Prix d'inscription d'un tournoi publié (page publique, formulaire d'inscription) : monnaie et prix par tableau.
create function public.get_entry_fees(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'currency', t.currency,
    'fees', coalesce(
      (select jsonb_object_agg(d.id::text, jsonb_build_object('amount', d.entry_fee, 'per', d.entry_fee_per))
       from public.draws d where d.tournament_id = t.id and d.entry_fee is not null),
      '{}'::jsonb)
  )
  from public.tournaments t
  where t.public_slug = p_slug and t.status = 'published';
$$;

revoke execute on function private.require_payment_manager(uuid) from public, anon, authenticated;
revoke execute on function private.check_payment_input(uuid, numeric, text, date, text) from public, anon, authenticated;
revoke execute on function public.check_draw_entry_fee() from public, anon, authenticated;
revoke execute on function public.check_tournament_currency() from public, anon, authenticated;
revoke execute on function public.payments_keep_team_label() from public, anon, authenticated;
revoke execute on function public.record_payment(uuid, numeric, text, date, text) from public, anon;
revoke execute on function public.update_payment(uuid, numeric, text, date, text) from public, anon;
revoke execute on function public.cancel_payment(uuid, text) from public, anon;
revoke execute on function public.reset_team_payments(uuid) from public, anon;
revoke execute on function public.set_team_payment_waived(uuid, boolean) from public, anon;
revoke execute on function public.set_payment_settings(uuid, text, jsonb) from public, anon;
revoke execute on function public.get_entry_fees(text) from public;
grant execute on function public.record_payment(uuid, numeric, text, date, text) to authenticated;
grant execute on function public.update_payment(uuid, numeric, text, date, text) to authenticated;
grant execute on function public.cancel_payment(uuid, text) to authenticated;
grant execute on function public.reset_team_payments(uuid) to authenticated;
grant execute on function public.set_team_payment_waived(uuid, boolean) to authenticated;
grant execute on function public.set_payment_settings(uuid, text, jsonb) to authenticated;
grant execute on function public.get_entry_fees(text) to anon, authenticated;

-- ---------- Temps réel (changements filtrés par la RLS : seuls l'organisateur et les co-organisateurs les reçoivent)

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'payments') then
      alter publication supabase_realtime add table public.payments;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_payment_waivers') then
      alter publication supabase_realtime add table public.team_payment_waivers;
    end if;
  end if;
end;
$$;
