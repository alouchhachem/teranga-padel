-- =============================================================================
-- Liste d'attente automatique (2/2) et duplication d'un tournoi.
--
--   teams  : + waitlist_position (ordre d'arrivée dans la liste d'attente, statut « waitlisted »)
--            + promoted_at (sortie de la liste d'attente : confirmée, ou « en attente de validation »)
--   draws  : + waitlist_auto_accept (« Accepter automatiquement depuis la liste d'attente », oui par défaut)
--   waitlist_notifications : e-mails à envoyer aux joueurs promus (envoyés par le site, lus par
--            `take_waitlist_notifications` : organisateurs et co-organisateurs du tableau)
--
-- Liste d'attente :
--   * tableau complet (équipes confirmées = effectif prévu) : `register_team(..., p_waitlist => true)` inscrit
--     l'équipe en liste d'attente, à la suite ; l'organisateur peut aussi en ajouter (`add_waitlist_team`),
--     réordonner (`reorder_waitlist`) ou retirer (suppression de l'équipe) ;
--   * une équipe en liste d'attente ne compte nulle part (effectif, têtes de série, poules, pages publiques) :
--     toutes ces lectures ne prennent que les équipes confirmées ;
--   * promotion automatique (`promote_waitlist`, verrou sur le tableau) dès qu'une place se libère : équipe
--     confirmée supprimée, retirée par le joueur (`withdraw_registration`), refusée, ou effectif augmenté ;
--     la première équipe passe « confirmed » (option activée) ou « pending » avec `promoted_at` (option
--     désactivée : elle garde la place en attendant la validation et apparaît dans les demandes) ;
--   * seulement avant la génération des poules : ensuite, la liste reste visible, sans promotion.
--
-- Duplication : `duplicate_tournament` (security definer, organisateur ou co-organisateur du tournoi source)
--   recopie le tournoi (brouillon, nouvelle adresse publique), ses jours et plages horaires, ses terrains, ses
--   tableaux (toutes leurs colonnes : formats, qualifiés, consolante, durée, visibilité, options…) décalés du
--   même nombre de jours, les réglages (page publique, écran, pronostics désactivés) et, sur demande, les
--   équipes confirmées (joueurs et seeds, sans compte rattaché). Jamais : matchs, poules, scores, planning,
--   demandes, liste d'attente, suivis, pronostics, membres invités.
-- =============================================================================

-- ---------- Colonnes ------------------------------------------------------------------------------------

alter table public.teams
  add column waitlist_position integer check (waitlist_position is null or waitlist_position >= 1),
  add column promoted_at timestamptz,
  add constraint teams_waitlist_check check ((status = 'waitlisted') = (waitlist_position is not null));
comment on column public.teams.waitlist_position is 'Ordre dans la liste d''attente (statut waitlisted) ; null sinon.';
comment on column public.teams.promoted_at is 'Sortie automatique de la liste d''attente (confirmée, ou en attente de validation).';

create index teams_waitlist_idx on public.teams (draw_id, waitlist_position) where status = 'waitlisted';

alter table public.draws
  add column waitlist_auto_accept boolean not null default true;
comment on column public.draws.waitlist_auto_accept is
  'Place libérée : la première équipe de la liste d''attente est confirmée (true) ou passe en attente de validation (false).';

-- ---------- E-mails des joueurs promus (boîte d'envoi) ---------------------------------------------------

create table public.waitlist_notifications (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  draw_id uuid not null references public.draws (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- confirmed : inscription acceptée ; pending : place réservée, en attente de validation
  status public.team_status not null check (status in ('confirmed', 'pending')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index waitlist_notifications_draw_idx on public.waitlist_notifications (draw_id) where sent_at is null;
comment on table public.waitlist_notifications is
  'E-mails à envoyer aux joueurs sortis de la liste d''attente (lus et marqués par take_waitlist_notifications).';
alter table public.waitlist_notifications enable row level security;
-- Aucune règle : ni lecture ni écriture directes.
revoke all on public.waitlist_notifications from anon, authenticated;

-- ---------- Promotion -----------------------------------------------------------------------------------

-- Une équipe occupe une place : confirmée, ou sortie de la liste d'attente en attente de validation.
create function public.team_holds_place(p_status public.team_status, p_promoted_at timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select p_status = 'confirmed' or (p_status = 'pending' and p_promoted_at is not null);
$$;

-- Fait monter les premières équipes de la liste d'attente tant qu'il reste des places, avant la génération
-- des poules. Verrou sur le tableau : deux places libérées en même temps promeuvent deux équipes différentes.
-- Renvoie le nombre d'équipes promues. Interne (déclencheurs et fonctions security definer).
create function public.promote_waitlist(p_draw_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d public.draws;
  v_free integer;
  v_team public.teams;
  v_promoted integer := 0;
begin
  select * into d from public.draws where id = p_draw_id for update;
  if not found or exists (select 1 from public.pools p where p.draw_id = d.id) then
    return 0;
  end if;
  v_free := d.team_count - (
    select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at));
  while v_free > 0 loop
    select * into v_team from public.teams x
    where x.draw_id = d.id and x.status = 'waitlisted'
    order by x.waitlist_position, x.created_at, x.id
    limit 1;
    exit when not found;
    -- Retirée entre-temps (autre transaction) : on passe à la suivante.
    update public.teams
    set status = case when d.waitlist_auto_accept then 'confirmed'::public.team_status else 'pending'::public.team_status end,
        waitlist_position = null,
        promoted_at = now()
    where id = v_team.id and status = 'waitlisted';
    if found then
      if v_team.registered_by is not null then
        insert into public.waitlist_notifications (team_id, draw_id, user_id, status)
        values (v_team.id, d.id, v_team.registered_by, case when d.waitlist_auto_accept then 'confirmed'::public.team_status else 'pending'::public.team_status end);
      end if;
      v_free := v_free - 1;
      v_promoted := v_promoted + 1;
    end if;
  end loop;
  return v_promoted;
end;
$$;

-- Place libérée par une équipe (suppression, refus, retrait) : promotion.
create function public.teams_free_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if public.team_holds_place(old.status, old.promoted_at) then
      perform public.promote_waitlist(old.draw_id);
    end if;
    return old;
  end if;
  if public.team_holds_place(old.status, old.promoted_at) and not public.team_holds_place(new.status, new.promoted_at) then
    perform public.promote_waitlist(new.draw_id);
  end if;
  return new;
end;
$$;

create trigger teams_free_place after update of status or delete on public.teams
  for each row execute function public.teams_free_place();

-- Effectif du tableau augmenté : promotion.
create function public.draws_more_places() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.promote_waitlist(new.id);
  return new;
end;
$$;

create trigger draws_more_places after update of team_count on public.draws
  for each row when (new.team_count > old.team_count) execute function public.draws_more_places();

revoke execute on function public.promote_waitlist(uuid) from public, anon, authenticated;
revoke execute on function public.teams_free_place() from public, anon, authenticated;
revoke execute on function public.draws_more_places() from public, anon, authenticated;

-- ---------- Inscriptions par lien : liste d'attente --------------------------------------------------------

-- Formulaire public : + nombre d'équipes en liste d'attente et poules générées.
create or replace function public.get_registration_form(p_slug text, p_draw_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'city', t.city, 'venue', t.venue,
      'starts_on', t.starts_on, 'ends_on', t.ends_on, 'organizer_name', t.organizer_name, 'public_slug', t.public_slug
    ),
    'draw', jsonb_build_object(
      'id', d.id, 'name', d.name, 'kind', d.kind, 'team_count', d.team_count,
      'starts_on', d.starts_on, 'ends_on', d.ends_on,
      'registration_link', d.registration_link, 'registration_open', d.registration_open,
      'registration_closes_at', d.registration_closes_at,
      'confirmed_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'confirmed'),
      -- Places réservées : sorties de la liste d'attente, en attente de validation.
      'reserved_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'pending' and x.promoted_at is not null),
      'waitlisted_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'waitlisted'),
      'generated', exists (select 1 from public.pools p where p.draw_id = d.id)
    )
  )
  from public.draws d join public.tournaments t on t.id = d.tournament_id
  where d.id = p_draw_id and t.public_slug = p_slug and t.status = 'published';
$$;

-- Demande d'inscription par lien. Tableau complet : refusée, ou inscrite en liste d'attente si p_waitlist.
-- Les demandes en attente et les inscriptions en liste d'attente comptent ensemble dans la limite de 3.
drop function public.register_team(uuid, text, integer, jsonb, text);
create function public.register_team(
  p_draw_id uuid,
  p_name text,
  p_seed integer,
  p_players jsonb,
  p_contact_phone text,
  p_waitlist boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  d public.draws%rowtype;
  t public.tournaments%rowtype;
  v_players jsonb;
  v_count integer;
  v_signature text;
  v_full boolean;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour vous inscrire.' using errcode = '42501';
  end if;
  -- Verrou : deux demandes simultanées ne dépassent pas l'effectif et gardent l'ordre de la liste d'attente.
  select * into d from public.draws where id = p_draw_id for update;
  if not found then
    raise exception 'Tableau introuvable.' using errcode = 'P0002';
  end if;
  select * into t from public.tournaments where id = d.tournament_id;
  if t.status <> 'published' then
    raise exception 'Les inscriptions de ce tournoi ne sont pas encore ouvertes.' using errcode = '42501';
  end if;
  if not d.registration_link or not d.registration_open then
    raise exception 'Les inscriptions de ce tableau sont fermées.' using errcode = '42501';
  end if;
  if d.registration_closes_at is not null and d.registration_closes_at <= now() then
    raise exception 'Les inscriptions de ce tableau sont closes : la date limite est passée.' using errcode = '42501';
  end if;
  -- Complet : équipes confirmées + équipes sorties de la liste d'attente qui attendent leur validation.
  v_full := (select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at)) >= d.team_count;
  if v_full and not coalesce(p_waitlist, false) then
    raise exception 'Le tableau est complet : plus aucune place disponible.' using errcode = '23514';
  end if;
  if (select count(*) from public.teams where draw_id = d.id and registered_by = v_uid and status in ('pending', 'waitlisted')) >= 3 then
    raise exception 'Vous avez déjà 3 demandes en attente pour ce tableau : attendez la réponse de l''organisateur.'
      using errcode = '23514';
  end if;

  select coalesce(jsonb_agg(e order by ord), '[]'::jsonb) into v_players
  from jsonb_array_elements(coalesce(p_players, '[]'::jsonb)) with ordinality as x (e, ord)
  where btrim(coalesce(e ->> 'full_name', '')) <> '';
  v_count := jsonb_array_length(v_players);
  if d.kind = 'single' and v_count <> 1 then
    raise exception 'Un joueur attendu.' using errcode = '23514';
  elsif d.kind = 'double' and v_count <> 2 then
    raise exception 'Deux joueurs attendus.' using errcode = '23514';
  elsif d.kind = 'team' and (p_name is null or char_length(btrim(p_name)) < 2) then
    raise exception 'Nommez l''équipe (2 caractères minimum).' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(v_players) e where char_length(btrim(e ->> 'full_name')) not between 2 and 80) then
    raise exception 'Nom du joueur : 2 à 80 caractères.' using errcode = '23514';
  end if;
  if p_contact_phone is not null and btrim(p_contact_phone) <> '' and btrim(p_contact_phone) !~ '^[+0-9 ().-]{6,30}$' then
    raise exception 'Numéro de téléphone invalide.' using errcode = '23514';
  end if;

  v_signature := case when d.kind = 'team' then lower(btrim(p_name))
    else (select string_agg(lower(btrim(e ->> 'full_name')), '|' order by lower(btrim(e ->> 'full_name'))) from jsonb_array_elements(v_players) e) end;
  if exists (
    select 1 from public.teams tm
    where tm.draw_id = d.id and tm.registered_by = v_uid and tm.status in ('pending', 'confirmed', 'waitlisted')
      and v_signature = case when d.kind = 'team' then lower(btrim(tm.name))
        else (select string_agg(lower(btrim(p.full_name)), '|' order by lower(btrim(p.full_name))) from public.team_players p where p.team_id = tm.id) end
  ) then
    raise exception 'Vous avez déjà inscrit cette équipe dans ce tableau.' using errcode = '23505';
  end if;

  insert into public.teams (draw_id, position, name, seed, status, registered_by, contact_phone, waitlist_position)
  values (
    d.id,
    coalesce((select max(position) from public.teams where draw_id = d.id), 0) + 1,
    case when d.kind = 'team' then btrim(p_name) else nullif(btrim(coalesce(p_name, '')), '') end,
    case when d.kind = 'team' then p_seed else null end,
    case when v_full then 'waitlisted'::public.team_status else 'pending'::public.team_status end,
    v_uid,
    nullif(btrim(coalesce(p_contact_phone, '')), ''),
    case when v_full then coalesce((select max(waitlist_position) from public.teams where draw_id = d.id and status = 'waitlisted'), 0) + 1 end
  ) returning id into v_id;

  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), case when d.kind = 'team' then null else (e ->> 'seed')::integer end
  from jsonb_array_elements(v_players) with ordinality as x (e, ord);

  return v_id;
end;
$$;
revoke execute on function public.register_team(uuid, text, integer, jsonb, text, boolean) from public, anon;
grant execute on function public.register_team(uuid, text, integer, jsonb, text, boolean) to authenticated;

-- Le joueur retire son inscription (demande en attente, liste d'attente, ou équipe confirmée tant qu'elle
-- n'est pas placée dans une poule). Une place libérée fait monter la liste d'attente.
create function public.withdraw_registration(p_team_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_team public.teams;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour vous inscrire.' using errcode = '42501';
  end if;
  select * into v_team from public.teams where id = p_team_id;
  if not found or v_team.registered_by is distinct from v_uid or v_team.status = 'rejected' then
    raise exception 'Inscription introuvable.' using errcode = 'P0002';
  end if;
  -- Même ordre de verrous que register_team et promote_waitlist : le tableau, puis l'équipe.
  perform 1 from public.draws where id = v_team.draw_id for update;
  if exists (select 1 from public.pool_teams pt where pt.team_id = p_team_id) then
    raise exception 'Votre équipe est placée dans une poule : contactez l''organisateur pour vous retirer.' using errcode = '23514';
  end if;
  delete from public.teams where id = p_team_id and registered_by = v_uid;
end;
$$;
revoke execute on function public.withdraw_registration(uuid) from public, anon;
grant execute on function public.withdraw_registration(uuid) to authenticated;

-- Inscriptions du compte connecté (un tableau, ou toutes) : statut, rang dans la liste d'attente,
-- promotion, tableau et tournoi. Le rang se calcule sur toute la liste (security definer).
create function public.my_registrations(p_draw_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'draw_id', x.draw_id, 'status', x.status, 'name', x.name, 'seed', x.seed,
    'contact_phone', x.contact_phone, 'created_at', x.created_at, 'promoted_at', x.promoted_at,
    'waitlist_rank', case when x.status = 'waitlisted' then (
      select count(*) from public.teams w
      where w.draw_id = x.draw_id and w.status = 'waitlisted'
        and (w.waitlist_position, w.created_at, w.id) <= (x.waitlist_position, x.created_at, x.id)) end,
    'team_players', (
      select coalesce(jsonb_agg(jsonb_build_object('slot', p.slot, 'full_name', p.full_name, 'seed', p.seed) order by p.slot), '[]'::jsonb)
      from public.team_players p where p.team_id = x.id),
    'draw', jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
      'generated', exists (select 1 from public.pools p where p.draw_id = d.id)),
    'tournament', jsonb_build_object('id', t.id, 'name', t.name, 'sport', t.sport, 'city', t.city,
      'starts_on', t.starts_on, 'ends_on', t.ends_on, 'public_slug', t.public_slug)
  ) order by t.starts_on desc, x.created_at desc), '[]'::jsonb)
  from public.teams x
  join public.draws d on d.id = x.draw_id
  join public.tournaments t on t.id = d.tournament_id
  where (select auth.uid()) is not null and x.registered_by = (select auth.uid())
    and (p_draw_id is null or x.draw_id = p_draw_id);
$$;
revoke execute on function public.my_registrations(uuid) from public, anon;
grant execute on function public.my_registrations(uuid) to authenticated;

-- ---------- Organisateurs : liste d'attente --------------------------------------------------------------

-- Ajoute une équipe en liste d'attente (saisie manuelle), seulement quand le tableau est complet.
-- p_players : [{ "full_name": text, "seed": int | null }]. Renvoie l'id.
create function public.add_waitlist_team(p_draw_id uuid, p_name text, p_seed integer, p_players jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d public.draws;
  v_id uuid;
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  select * into d from public.draws where id = p_draw_id for update;
  if (select count(*) from public.teams x where x.draw_id = d.id and public.team_holds_place(x.status, x.promoted_at)) < d.team_count then
    raise exception 'Il reste des places dans ce tableau : ajoutez l''équipe directement.' using errcode = '23514';
  end if;
  insert into public.teams (draw_id, position, name, seed, status, waitlist_position)
  values (
    d.id,
    coalesce((select max(position) from public.teams where draw_id = d.id), 0) + 1,
    nullif(btrim(coalesce(p_name, '')), ''),
    p_seed,
    'waitlisted',
    coalesce((select max(waitlist_position) from public.teams where draw_id = d.id and status = 'waitlisted'), 0) + 1
  ) returning id into v_id;
  insert into public.team_players (team_id, slot, full_name, seed)
  select v_id, ord::integer, btrim(e ->> 'full_name'), (e ->> 'seed')::integer
  from jsonb_array_elements(coalesce(p_players, '[]'::jsonb)) with ordinality as x (e, ord)
  where btrim(coalesce(e ->> 'full_name', '')) <> '';
  return v_id;
end;
$$;

-- Nouvel ordre de la liste d'attente : p_team_ids = toutes les équipes en liste d'attente, dans l'ordre voulu.
create function public.reorder_waitlist(p_draw_id uuid, p_team_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  perform 1 from public.draws where id = p_draw_id for update;
  if coalesce(array_length(p_team_ids, 1), 0) <> (select count(*) from public.teams where draw_id = p_draw_id and status = 'waitlisted')
     or (select count(distinct x) from unnest(p_team_ids) x) <> coalesce(array_length(p_team_ids, 1), 0)
     or exists (
       select 1 from unnest(p_team_ids) x
       where not exists (select 1 from public.teams t where t.id = x and t.draw_id = p_draw_id and t.status = 'waitlisted')
     ) then
    raise exception 'La liste d''attente a changé : rechargez la page.' using errcode = '23514';
  end if;
  update public.teams t set waitlist_position = x.ord
  from unnest(p_team_ids) with ordinality as x (id, ord)
  where t.id = x.id;
end;
$$;

-- E-mails des joueurs promus d'un tableau, pas encore envoyés : marqués envoyés et renvoyés au site, qui les
-- envoie (organisateurs et co-organisateurs, après une action qui libère une place). Adresse, langue et nom
-- du destinataire ; tournoi, tableau et équipe.
create function public.take_waitlist_notifications(p_draw_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not public.can_edit_draw(p_draw_id) then
    raise exception 'Vous ne pouvez pas modifier ce tableau.' using errcode = '42501';
  end if;
  with taken as (
    update public.waitlist_notifications n set sent_at = now()
    where n.draw_id = p_draw_id and n.sent_at is null
    returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'status', n.status, 'email', u.email, 'locale', coalesce(pr.locale, 'fr'),
    'display_name', coalesce(pr.display_name, ''),
    'team', coalesce(nullif(x.name, ''), (select string_agg(p.full_name, ' / ' order by p.slot) from public.team_players p where p.team_id = x.id)),
    'draw', d.name, 'tournament', t.name, 'public_slug', t.public_slug, 'starts_on', t.starts_on, 'draw_id', d.id
  )), '[]'::jsonb) into v_result
  from taken n
  join public.teams x on x.id = n.team_id
  join public.draws d on d.id = n.draw_id
  join public.tournaments t on t.id = d.tournament_id
  join auth.users u on u.id = n.user_id
  left join public.profiles pr on pr.id = n.user_id
  where u.email is not null;
  return v_result;
end;
$$;

revoke execute on function public.add_waitlist_team(uuid, text, integer, jsonb) from public, anon;
revoke execute on function public.reorder_waitlist(uuid, uuid[]) from public, anon;
revoke execute on function public.take_waitlist_notifications(uuid) from public, anon;
grant execute on function public.add_waitlist_team(uuid, text, integer, jsonb) to authenticated;
grant execute on function public.reorder_waitlist(uuid, uuid[]) to authenticated;
grant execute on function public.take_waitlist_notifications(uuid) to authenticated;

-- Page publique : nombre d'équipes en liste d'attente des tableaux dont les équipes sont publiques
-- ({ draw_id: nombre }). Même visibilité que get_public_tournament.
create function public.get_public_waitlist(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(d.id, (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'waitlisted')), '{}'::jsonb)
  from public.tournaments t join public.draws d on d.tournament_id = t.id
  where t.public_slug = lower(btrim(p_slug)) and d.teams_public
    and (t.status = 'published' or public.is_tournament_member(t.id));
$$;
revoke execute on function public.get_public_waitlist(text) from public;
grant execute on function public.get_public_waitlist(text) to anon, authenticated;

-- ---------- Duplication d'un tournoi --------------------------------------------------------------------

-- Copie le tournoi p_source_id sous un nouveau nom, à partir de p_starts_on (jours, plages horaires et
-- tableaux décalés d'autant), en brouillon avec une nouvelle adresse publique. p_copy_teams : recopie les
-- équipes confirmées (joueurs et seeds, sans compte rattaché ni téléphone). L'auteur devient seul organisateur.
create function public.duplicate_tournament(p_source_id uuid, p_name text, p_starts_on date, p_copy_teams boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  s public.tournaments;
  v_shift integer;
  v_id uuid := gen_random_uuid();
  v_draw public.draws;
  v_new_draw uuid;
  v_map jsonb := '{}'::jsonb;
  v_team public.teams;
  v_new_team uuid;
  v_settings jsonb;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour créer un tournoi.' using errcode = '42501';
  end if;
  select * into s from public.tournaments where id = p_source_id;
  if not found or not public.is_tournament_member(s.id, array['organizer', 'co_organizer']::public.member_role[]) then
    raise exception 'Vous ne pouvez pas dupliquer ce tournoi.' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 3 and 80 then
    raise exception 'Nom du tournoi : 3 à 80 caractères.' using errcode = '23514';
  end if;
  if p_starts_on is null then
    raise exception 'Choisissez la date de début du nouveau tournoi.' using errcode = '23514';
  end if;
  v_shift := p_starts_on - s.starts_on;

  -- Toutes les colonnes du tournoi (options et réglages compris), sauf l'identité, le statut et l'adresse.
  insert into public.tournaments
  select (jsonb_populate_record(null::public.tournaments, to_jsonb(s) || jsonb_build_object(
    'id', v_id,
    'owner_id', v_uid,
    'name', btrim(p_name),
    'starts_on', s.starts_on + v_shift,
    'ends_on', s.ends_on + v_shift,
    'status', 'draft',
    'public_slug', substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    'created_at', now(),
    'updated_at', now()
  ))).*;

  insert into public.tournament_days (tournament_id, day, first_match_at, last_match_at)
  select v_id, x.day + v_shift, x.first_match_at, x.last_match_at
  from public.tournament_days x where x.tournament_id = s.id;

  insert into public.courts
  select (jsonb_populate_record(null::public.courts, to_jsonb(c) || jsonb_build_object(
    'id', gen_random_uuid(), 'tournament_id', v_id, 'created_at', now()))).*
  from public.courts c where c.tournament_id = s.id;

  for v_draw in select * from public.draws where tournament_id = s.id order by created_at, id loop
    v_new_draw := gen_random_uuid();
    v_map := v_map || jsonb_build_object(v_draw.id::text, v_new_draw::text);
    -- Toutes les colonnes du tableau (formats, qualifiés, consolante, durée, visibilité, prix, options…).
    insert into public.draws
    select (jsonb_populate_record(null::public.draws, to_jsonb(v_draw) || jsonb_build_object(
      'id', v_new_draw,
      'tournament_id', v_id,
      'starts_on', v_draw.starts_on + v_shift,
      'ends_on', v_draw.ends_on + v_shift,
      'registration_closes_at', v_draw.registration_closes_at + make_interval(days => v_shift),
      'created_at', now(),
      'updated_at', now()
    ))).*;
    insert into public.draw_phase_formats
    select (jsonb_populate_record(null::public.draw_phase_formats, to_jsonb(f) || jsonb_build_object('draw_id', v_new_draw))).*
    from public.draw_phase_formats f where f.draw_id = v_draw.id;

    if coalesce(p_copy_teams, false) then
      for v_team in select * from public.teams where draw_id = v_draw.id and status = 'confirmed' order by position loop
        insert into public.teams (draw_id, position, name, seed, status)
        values (v_new_draw, v_team.position, v_team.name, v_team.seed, 'confirmed')
        returning id into v_new_team;
        insert into public.team_players (team_id, slot, full_name, seed)
        select v_new_team, p.slot, p.full_name, p.seed from public.team_players p where p.team_id = v_team.id;
      end loop;
    end if;
  end loop;

  -- Réglages qui citent des tableaux : nouveaux identifiants. Pronostics désactivés.
  select coalesce(t.display_settings, '{}'::jsonb) into v_settings from public.tournaments t where t.id = v_id;
  if jsonb_typeof(v_settings -> 'standingsDrawIds') = 'array' then
    v_settings := jsonb_set(v_settings, '{standingsDrawIds}', (
      select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
      from jsonb_array_elements(v_settings -> 'standingsDrawIds') x where v_map ? (x #>> '{}')));
  end if;
  update public.tournaments t set
    display_settings = v_settings,
    predictions = coalesce(s.predictions, '{}'::jsonb) || jsonb_build_object(
      'enabled', false,
      'drawIds', (
        select coalesce(jsonb_agg(v_map -> (x #>> '{}')), '[]'::jsonb)
        from jsonb_array_elements(case when jsonb_typeof(s.predictions -> 'drawIds') = 'array' then s.predictions -> 'drawIds' else '[]'::jsonb end) x
        where v_map ? (x #>> '{}')))
  where t.id = v_id;

  return v_id;
end;
$$;
revoke execute on function public.duplicate_tournament(uuid, text, date, boolean) from public, anon;
grant execute on function public.duplicate_tournament(uuid, text, date, boolean) to authenticated;
