-- =============================================================================
-- Lot 5 : LIVE scoring (score point par point) et réactions émojis.
--
--   match_live            : journal d'événements du match en direct (un par match), écrit uniquement par
--                           `live_push` (organisateur, co-organisateurs, arbitres) ; lu comme le match.
--   match_reaction_counts : compteurs des réactions 👏 🔥 💪 😮 😂 ❤️ d'un match (lus comme le match).
--   match_reaction_marks  : dernière réaction de chaque appareil / compte (limite), illisible par les apps.
--
-- Choix :
--   * Le score est DÉRIVÉ du journal par @tournois/core (live.ts), de la même façon sur tous les appareils ;
--     la base ne stocke que le journal (jsonb) et ne recalcule rien. À la fin, « Valider le résultat »
--     enregistre le score final par `save_match_result` (classements et phase finale comme au lot 4).
--   * Écriture par opérations idempotentes : `add` (événement avec identifiant généré par l'appareil, ignoré
--     s'il est déjà présent ou déjà annulé) et `remove` (annulation, l'identifiant est gardé dans `removed`).
--     Les opérations sont appliquées dans l'ordre d'arrivée : la dernière reçue fait foi. `revision` augmente
--     à chaque changement, `device` dit quel appareil a écrit en dernier (avertissement sur les autres).
--   * Ouvrir le LIVE d'un match « à venir » le passe « en cours » (`live_push` sans opération).
--   * Diffusion : Supabase Realtime (publication `supabase_realtime`, changements filtrés par la RLS) ;
--     les apps relisent aussi `get_live_scores` toutes les 5 s quand le temps réel n'est pas disponible
--     (tournoi privé ouvert par son lien, réseau qui bloque les websockets…).
--   * Réactions sans compte : identifiant anonyme de l'appareil (haché), une réaction du même émoji par
--     appareil (ou compte) et par match toutes les 10 s, 500 par appareil et par match, 20 000 par match.
-- =============================================================================

-- ---------- Journal du match en direct ---------------------------------------

create table public.match_live (
  match_id uuid primary key references public.matches (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  draw_id uuid not null references public.draws (id) on delete cascade,
  events jsonb not null default '[]'::jsonb check (jsonb_typeof(events) = 'array'),
  removed jsonb not null default '[]'::jsonb check (jsonb_typeof(removed) = 'array'),
  revision integer not null default 0,
  device text,
  updated_at timestamptz not null default now()
);
create index match_live_tournament_idx on public.match_live (tournament_id);
comment on table public.match_live is
  'LIVE scoring : journal d''événements du match (score dérivé par @tournois/core), écrit par live_push.';

alter table public.match_live enable row level security;
create policy "Direct visible avec le match"
  on public.match_live for select to anon, authenticated using (public.can_read_draw(draw_id));
revoke insert, update, delete, truncate on public.match_live from anon, authenticated;
grant select on public.match_live to anon, authenticated;

-- Forme d'une opération (mêmes règles que liveOpSchema de @tournois/core).
create function public.is_live_op(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when p ->> 'op' = 'remove' then jsonb_typeof(p -> 'id') = 'string' and char_length(p ->> 'id') between 1 and 64
    when p ->> 'op' <> 'add' or jsonb_typeof(p -> 'event') <> 'object' then false
    else (
      select jsonb_typeof(e -> 'id') = 'string' and char_length(e ->> 'id') between 1 and 64
        and jsonb_typeof(e -> 'at') = 'number' and (e ->> 'at')::numeric >= 0
        and octet_length(e::text) <= 300
        and case e ->> 'type'
          when 'serve' then e ->> 'side' in ('a', 'b')
          when 'point' then e ->> 'side' in ('a', 'b')
          when 'goal' then e ->> 'side' in ('a', 'b')
          when 'clock' then jsonb_typeof(e -> 'run') = 'boolean'
          when 'period' then jsonb_typeof(e -> 'end') = 'number' and (e ->> 'end')::numeric between 0 and 50
          when 'kick' then e ->> 'side' in ('a', 'b') and jsonb_typeof(e -> 'scored') = 'boolean'
          else false
        end
      from (select p -> 'event' as e) x
    )
  end, false);
$$;

-- Applique des opérations au journal d'un match (organisateur, co-organisateurs, arbitres).
-- p_device : identifiant de l'appareil (8 à 64 caractères [A-Za-z0-9_-]) ; p_ops : [] pour seulement ouvrir
-- le LIVE (le match « à venir » passe « en cours »). Renvoie le journal à jour.
create function public.live_push(p_match_id uuid, p_device text, p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  r public.match_live%rowtype;
  v_events jsonb;
  v_removed jsonb;
  v_op jsonb;
  v_id text;
  v_changed boolean := false;
begin
  if not public.can_score_match(p_match_id) then
    raise exception 'Vous ne pouvez pas saisir le score de ce match.' using errcode = '42501';
  end if;
  if p_device is null or p_device !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'Appareil invalide.' using errcode = '22023';
  end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 500 then
    raise exception 'Événements LIVE invalides.' using errcode = '22023';
  end if;
  select * into m from public.matches where id = p_match_id for update;
  if m.team_a is null or m.team_b is null then
    raise exception 'Les deux équipes du match ne sont pas encore connues.' using errcode = '23514';
  end if;
  if m.status = 'cancelled' or (m.status = 'finished' and jsonb_array_length(p_ops) > 0) then
    raise exception 'Ce match est terminé : corrigez ou effacez son score.' using errcode = '23514';
  end if;
  if m.status = 'scheduled' then
    update public.matches set status = 'in_progress', started_at = coalesce(started_at, now()) where id = p_match_id;
  end if;

  insert into public.match_live (match_id, tournament_id, draw_id)
  select m.id, d.tournament_id, d.id from public.draws d where d.id = m.draw_id
  on conflict (match_id) do nothing;
  select * into r from public.match_live where match_id = p_match_id for update;
  v_events := r.events;
  v_removed := r.removed;

  for v_op in select value from jsonb_array_elements(p_ops) loop
    if not public.is_live_op(v_op) then
      raise exception 'Événements LIVE invalides.' using errcode = '22023';
    end if;
    if v_op ->> 'op' = 'add' then
      v_id := v_op -> 'event' ->> 'id';
      if not (v_removed ? v_id) and not exists (select 1 from jsonb_array_elements(v_events) e where e ->> 'id' = v_id) then
        v_events := v_events || jsonb_build_array(v_op -> 'event');
        v_changed := true;
      end if;
    else
      v_id := v_op ->> 'id';
      if exists (select 1 from jsonb_array_elements(v_events) e where e ->> 'id' = v_id) then
        select coalesce(jsonb_agg(e order by n), '[]'::jsonb) into v_events
        from jsonb_array_elements(v_events) with ordinality x (e, n) where e ->> 'id' <> v_id;
        v_changed := true;
      end if;
      if not (v_removed ? v_id) then
        v_removed := v_removed || to_jsonb(v_id);
      end if;
    end if;
  end loop;
  if jsonb_array_length(v_events) > 3000 or jsonb_array_length(v_removed) > 3000 then
    raise exception 'Trop d''événements pour ce match.' using errcode = '54000';
  end if;

  if v_changed then
    update public.match_live set events = v_events, removed = v_removed, revision = revision + 1,
      device = p_device, updated_at = now()
    where match_id = p_match_id
    returning * into r;
  elsif v_removed is distinct from r.removed then
    update public.match_live set removed = v_removed where match_id = p_match_id returning * into r;
  end if;

  return jsonb_build_object(
    'match_id', r.match_id, 'revision', r.revision, 'events', r.events, 'device', r.device,
    'updated_at', r.updated_at, 'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'status', (select status from public.matches where id = p_match_id));
end;
$$;

-- Changement de statut d'un match qui a un direct (résultat validé, effacé, remis « à venir ») : la ligne
-- du direct est touchée pour que les écrans abonnés au temps réel relisent le direct aussitôt.
create function public.touch_match_live() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.match_live set updated_at = now() where match_id = new.id;
  return null;
end;
$$;
create trigger matches_touch_live after update of status on public.matches
  for each row when (old.status is distinct from new.status) execute function public.touch_match_live();
revoke execute on function public.touch_match_live() from public, anon, authenticated;

-- ---------- Réactions ---------------------------------------------------------

create table public.match_reaction_counts (
  match_id uuid not null references public.matches (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  draw_id uuid not null references public.draws (id) on delete cascade,
  emoji text not null check (emoji in ('👏', '🔥', '💪', '😮', '😂', '❤️')),
  count integer not null default 0 check (count >= 0),
  primary key (match_id, emoji)
);
create index match_reaction_counts_tournament_idx on public.match_reaction_counts (tournament_id);
alter table public.match_reaction_counts enable row level security;
create policy "Réactions visibles avec le match"
  on public.match_reaction_counts for select to anon, authenticated using (public.can_read_draw(draw_id));
revoke insert, update, delete, truncate on public.match_reaction_counts from anon, authenticated;
grant select on public.match_reaction_counts to anon, authenticated;

-- Limite par appareil ou compte : `actor` est un condensé (md5) de « u:<compte> » ou « d:<appareil> ».
create table public.match_reaction_marks (
  match_id uuid not null references public.matches (id) on delete cascade,
  actor text not null,
  emoji text not null,
  last_at timestamptz not null default now(),
  total integer not null default 1,
  primary key (match_id, actor, emoji)
);
alter table public.match_reaction_marks enable row level security;
revoke all on public.match_reaction_marks from anon, authenticated;

-- Réagit à un match en cours ou terminé d'un tableau aux équipes publiques (tournoi publié) ; sans compte,
-- p_device identifie l'appareil. Renvoie { ok, reason?, retry_in?, counts }.
create function public.react_to_match(p_match_id uuid, p_emoji text, p_device text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  v_tournament uuid;
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_last timestamptz;
  v_counts jsonb;
begin
  if p_emoji is null or p_emoji not in ('👏', '🔥', '💪', '😮', '😂', '❤️') then
    raise exception 'Réaction invalide.' using errcode = '22023';
  end if;
  select * into m from public.matches where id = p_match_id;
  select d.tournament_id into v_tournament from public.draws d join public.tournaments t on t.id = d.tournament_id
  where d.id = m.draw_id and (public.is_tournament_member(t.id) or (t.status = 'published' and d.teams_public));
  if m.id is null or v_tournament is null then
    raise exception 'Match introuvable.' using errcode = 'P0002';
  end if;
  if m.status not in ('in_progress', 'finished') then
    raise exception 'Ce match n''est pas en cours.' using errcode = '23514';
  end if;
  if v_uid is not null then
    v_actor := md5('u:' || v_uid::text);
  elsif p_device is not null and p_device ~ '^[A-Za-z0-9_-]{8,64}$' then
    v_actor := md5('d:' || p_device);
  else
    raise exception 'Appareil invalide.' using errcode = '22023';
  end if;

  select coalesce(jsonb_object_agg(c.emoji, c.count), '{}'::jsonb) into v_counts
  from public.match_reaction_counts c where c.match_id = p_match_id;

  if (select coalesce(sum(c.count), 0) from public.match_reaction_counts c where c.match_id = p_match_id) >= 20000
     or (select coalesce(sum(k.total), 0) from public.match_reaction_marks k where k.match_id = p_match_id and k.actor = v_actor) >= 500 then
    return jsonb_build_object('ok', false, 'reason', 'limit', 'counts', v_counts);
  end if;

  insert into public.match_reaction_marks as k (match_id, actor, emoji) values (p_match_id, v_actor, p_emoji)
  on conflict (match_id, actor, emoji) do update set last_at = now(), total = k.total + 1
    where k.last_at <= now() - interval '10 seconds'
  returning k.last_at into v_last;
  if v_last is null then
    return jsonb_build_object('ok', false, 'reason', 'cooldown', 'counts', v_counts,
      'retry_in', greatest(1, ceil(extract(epoch from (
        (select k.last_at from public.match_reaction_marks k where k.match_id = p_match_id and k.actor = v_actor and k.emoji = p_emoji)
        + interval '10 seconds' - now())))::int));
  end if;

  insert into public.match_reaction_counts as c (match_id, tournament_id, draw_id, emoji, count)
  values (p_match_id, v_tournament, m.draw_id, p_emoji, 1)
  on conflict (match_id, emoji) do update set count = c.count + 1;

  select coalesce(jsonb_object_agg(c.emoji, c.count), '{}'::jsonb) into v_counts
  from public.match_reaction_counts c where c.match_id = p_match_id;
  return jsonb_build_object('ok', true, 'counts', v_counts);
end;
$$;

-- ---------- Lecture --------------------------------------------------------------

-- Direct d'un tournoi : journaux des matchs en cours (et du match demandé, même terminé), point en or des
-- tableaux, compteurs des réactions, heure du serveur (ms, pour corriger l'horloge du chrono).
-- Membres : tous les tableaux ; visiteurs (tournoi publié, public ou privé ouvert par son lien) : tableaux
-- aux équipes publiques. Null si le tournoi est introuvable ou pas publié.
create function public.get_live_scores(p_tournament_id uuid, p_match_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments%rowtype;
  v_member boolean;
  v_draws uuid[];
begin
  select * into t from public.tournaments where id = p_tournament_id;
  if t.id is null then
    return null;
  end if;
  v_member := public.is_tournament_member(t.id);
  if t.status <> 'published' and not v_member then
    return null;
  end if;
  select coalesce(array_agg(d.id), '{}') into v_draws
  from public.draws d where d.tournament_id = t.id and (v_member or d.teams_public);

  return jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'draws', (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'golden_point', d.golden_point)), '[]')
      from public.draws d where d.id = any (v_draws)),
    'live', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'match_id', l.match_id, 'revision', l.revision, 'events', l.events, 'device', l.device,
        'updated_at', l.updated_at, 'status', m.status)), '[]')
      from public.match_live l join public.matches m on m.id = l.match_id
      where l.draw_id = any (v_draws) and (m.status = 'in_progress' or m.id = p_match_id)),
    'reactions', (
      select coalesce(jsonb_agg(jsonb_build_object('match_id', c.match_id, 'emoji', c.emoji, 'count', c.count)), '[]')
      from public.match_reaction_counts c join public.matches m on m.id = c.match_id
      where c.draw_id = any (v_draws) and c.count > 0 and (m.status = 'in_progress' or m.id = p_match_id))
  );
end;
$$;

-- ---------- Droits et temps réel ------------------------------------------------

revoke execute on function public.live_push(uuid, text, jsonb) from public, anon;
revoke execute on function public.react_to_match(uuid, text, text) from public;
revoke execute on function public.get_live_scores(uuid, uuid) from public;
grant execute on function public.live_push(uuid, text, jsonb) to authenticated;
grant execute on function public.react_to_match(uuid, text, text) to anon, authenticated;
grant execute on function public.get_live_scores(uuid, uuid) to anon, authenticated;
grant execute on function public.is_live_op(jsonb) to anon, authenticated;

-- Diffusion en temps réel (Supabase Realtime, changements filtrés par la RLS ci-dessus).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_live') then
      alter publication supabase_realtime add table public.match_live;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_reaction_counts') then
      alter publication supabase_realtime add table public.match_reaction_counts;
    end if;
  end if;
end;
$$;
