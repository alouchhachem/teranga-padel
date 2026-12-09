-- =============================================================================
-- Pronostics sur la phase finale (page publique, onglet « Pronostics » ; écran TV « Top 5 »).
--
--   tournaments : + predictions (jsonb : { enabled, drawIds, prize } ; {} = désactivés), écrit par la
--                 règle RLS de mise à jour des tournois (organisateur et co-organisateurs).
--   predictions : un pronostic par compte et par tableau (choix : id du match → id de l'équipe).
--   prediction_state(draw)          : waiting | open | closed (ouverture et clôture automatiques).
--   check_prediction_picks(draw, p) : pronostic complet et cohérent.
--   save_prediction(draw, picks)    : enregistre (ou remplace) son pronostic tant que c'est ouvert.
--   prediction_leaderboard(draw)    : points et rang de chacun (interne).
--   get_predictions(slug)           : tout ce que montre l'onglet (et l'écran TV), sans compte.
--
-- Règles (identiques en TypeScript, @tournois/core `predictions.ts`, testé) :
--   * seuls les tableaux choisis par l'organisateur, aux équipes publiques, du tournoi publié ;
--   * matchs concernés : tableau principal de la phase finale (barrages compris = premier tour), sans
--     la consolante ;
--   * ouverture quand toutes les places réelles sont connues (équipes, pas de libellés de places) ;
--     clôture dès qu'un match de la phase finale démarre, a un score, ou que son heure prévue est passée ;
--   * barème : barrage, 32e, 16e, 8e, quart 1 pt ; demi 2 pts ; finale 4 pts ; un point n'est gagné que si
--     le choix est le vainqueur réel de CE match ;
--   * classement : points, puis bon vainqueur final, puis pronostic validé le plus tôt (date du dernier
--     enregistrement) ; public, avec prénom + initiale du nom (jamais d'e-mail) ;
--   * confidentialité : on ne lit et n'écrit que ses propres choix avant la clôture ; ceux des autres ne
--     deviennent lisibles qu'après la clôture (RLS) ; le classement est lisible à tout moment.
-- =============================================================================

-- ---------- Réglages -----------------------------------------------------------------------------------

create function public.is_predictions_settings(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when octet_length(p::text) > 4000 then false
    when p ? 'enabled' and jsonb_typeof(p -> 'enabled') <> 'boolean' then false
    when p ? 'drawIds' and jsonb_typeof(p -> 'drawIds') <> 'array' then false
    when p ? 'drawIds' and exists (select 1 from jsonb_array_elements(p -> 'drawIds') x where jsonb_typeof(x) <> 'string') then false
    when p ? 'prize' and (jsonb_typeof(p -> 'prize') <> 'string' or char_length(p ->> 'prize') > 160) then false
    else true
  end;
$$;

alter table public.tournaments
  add column predictions jsonb not null default '{}'::jsonb
    constraint tournaments_predictions_check check (public.is_predictions_settings(predictions));
comment on column public.tournaments.predictions is
  'Pronostics : option du tournoi (enabled), tableaux concernés (drawIds), lot facultatif (prize).';

-- ---------- Pronostics ---------------------------------------------------------------------------------

create table public.predictions (
  draw_id uuid not null references public.draws (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- id du match (texte) → id de l'équipe choisie comme vainqueur
  picks jsonb not null check (jsonb_typeof(picks) = 'object' and octet_length(picks::text) <= 20000),
  -- Validation du pronostic (dernier enregistrement) : départage du classement
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (draw_id, user_id)
);
create index predictions_user_idx on public.predictions (user_id);
comment on table public.predictions is 'Pronostic d''un compte sur la phase finale d''un tableau (écrit par save_prediction).';

-- Pronostics activés pour ce tableau (option du tournoi, tableau choisi, équipes publiques).
create function public.predictions_enabled(p_draw_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.draws d join public.tournaments t on t.id = d.tournament_id
    where d.id = p_draw_id and d.teams_public
      and (t.predictions ->> 'enabled') = 'true'
      and coalesce(t.predictions -> 'drawIds', '[]'::jsonb) ? d.id::text
  );
$$;

-- waiting : places du premier tour pas toutes connues ; open : ouvert ; closed : un match de la phase
-- finale a démarré, a un score, ou son heure prévue est passée.
create function public.prediction_state(p_draw_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  with ko as (
    select * from public.matches m
    where m.draw_id = p_draw_id and m.pool_id is null and m.bracket = 'main' and m.status <> 'cancelled'
  )
  select case
    when not exists (select 1 from ko) then 'waiting'
    when exists (select 1 from ko where status in ('in_progress', 'finished') or starts_at <= now()) then 'closed'
    when exists (
      select 1 from ko
      where (team_a is null and coalesce(source_a ->> 'type', '') <> 'winner')
         or (team_b is null and coalesce(source_b ->> 'type', '') <> 'winner')
    ) then 'waiting'
    else 'open'
  end;
$$;

-- Équipe d'une place selon le pronostic : équipe réelle, ou choix fait pour le match dont elle vient.
create function public.prediction_side(p_draw_id uuid, p_team uuid, p_source jsonb, p_picks jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(p_source ->> 'type', '') = 'winner' then (
      select p_picks ->> m.id::text from public.matches m
      where m.draw_id = p_draw_id and m.pool_id is null and m.bracket = 'main' and m.status <> 'cancelled'
        and m.phase::text = p_source ->> 'phase' and m.slot = (p_source ->> 'slot')::integer)
    else p_team::text
  end;
$$;

-- Pronostic complet et cohérent : un vainqueur pour chaque match, pris parmi les deux équipes proposées
-- (équipes réelles ou ses propres choix des tours précédents), aucun choix en trop.
create function public.check_prediction_picks(p_draw_id uuid, p_picks jsonb) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  m record;
  v_a text;
  v_b text;
  v_pick text;
  v_count integer := 0;
begin
  if p_picks is null or jsonb_typeof(p_picks) <> 'object' then
    return false;
  end if;
  for m in
    select x.id, x.team_a, x.team_b, x.source_a, x.source_b from public.matches x
    where x.draw_id = p_draw_id and x.pool_id is null and x.bracket = 'main' and x.status <> 'cancelled'
    order by x.phase, x.slot
  loop
    v_count := v_count + 1;
    if jsonb_typeof(p_picks -> m.id::text) is distinct from 'string' then
      return false;
    end if;
    v_pick := p_picks ->> m.id::text;
    v_a := public.prediction_side(p_draw_id, m.team_a, m.source_a, p_picks);
    v_b := public.prediction_side(p_draw_id, m.team_b, m.source_b, p_picks);
    if v_a is null or v_b is null or v_pick not in (v_a, v_b) then
      return false;
    end if;
  end loop;
  return v_count > 0 and v_count = (select count(*) from jsonb_object_keys(p_picks));
end;
$$;

-- Points d'un bon vainqueur selon le tour.
create function public.prediction_phase_points(p_phase public.draw_phase) returns integer
language sql immutable set search_path = '' as $$
  select case p_phase when 'poules' then 0 when 'r4' then 2 when 'r2' then 4 else 1 end;
$$;

-- Classement d'un tableau : points (vainqueur réel de chaque match joué), bon vainqueur final, puis
-- pronostic validé le plus tôt.
create function public.prediction_leaderboard(p_draw_id uuid)
returns table (user_id uuid, rank integer, points integer, champion_ok boolean, submitted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.user_id,
    (row_number() over (order by q.points desc, q.champion_ok desc, q.submitted_at, q.user_id))::integer,
    q.points, q.champion_ok, q.submitted_at
  from (
    select p.user_id, p.submitted_at,
      coalesce(sum(public.prediction_phase_points(m.phase)) filter (where p.picks ->> m.id::text = m.winner::text), 0)::integer as points,
      coalesce(bool_or(m.phase = 'r2' and p.picks ->> m.id::text = m.winner::text), false) as champion_ok
    from public.predictions p
    left join public.matches m
      on m.draw_id = p.draw_id and m.pool_id is null and m.bracket = 'main' and m.status = 'finished' and m.winner is not null
    where p.draw_id = p_draw_id
    group by p.user_id, p.submitted_at
  ) q;
$$;

-- Prénom + initiale du nom (« Léa Martin » → « Léa M. »), d'après le nom affiché du profil.
create function public.short_display_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(btrim(p_name), '') = '' then ''
    when array_length(regexp_split_to_array(btrim(p_name), '\s+'), 1) = 1 then btrim(p_name)
    else (regexp_split_to_array(btrim(p_name), '\s+'))[1] || ' '
      || upper(left((regexp_split_to_array(btrim(p_name), '\s+'))[array_length(regexp_split_to_array(btrim(p_name), '\s+'), 1)], 1)) || '.'
  end;
$$;

alter table public.predictions enable row level security;
-- Ses propres choix à tout moment ; ceux des autres seulement après la clôture (tableau lisible).
create policy "Pronostics : les siens, ceux des autres après la clôture"
  on public.predictions for select to authenticated
  using (
    user_id = (select auth.uid())
    or (public.prediction_state(draw_id) = 'closed' and public.can_read_draw_teams(draw_id))
  );
-- Aucune écriture directe : save_prediction vérifie l'ouverture, la clôture et la cohérence.
revoke insert, update, delete, truncate on public.predictions from anon, authenticated;
revoke all on public.predictions from anon;

-- Enregistre (ou remplace) son pronostic sur un tableau. Renvoie l'heure de validation.
create function public.save_prediction(p_draw_id uuid, p_picks jsonb) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_state text;
  v_at timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour faire vos pronostics.' using errcode = '42501';
  end if;
  -- Tableau verrouillé : une clôture (démarrage, score) ne peut pas croiser l'enregistrement.
  perform 1 from public.draws d join public.tournaments t on t.id = d.tournament_id
  where d.id = p_draw_id and t.status = 'published' for share of d;
  if not found or not public.predictions_enabled(p_draw_id) then
    raise exception 'Les pronostics ne sont pas ouverts pour ce tableau.' using errcode = 'P0001';
  end if;
  v_state := public.prediction_state(p_draw_id);
  if v_state = 'waiting' then
    raise exception 'Les pronostics ouvriront quand les places de la phase finale seront connues.' using errcode = 'P0001';
  end if;
  if v_state = 'closed' then
    raise exception 'Les pronostics sont clos : la phase finale a commencé.' using errcode = 'P0001';
  end if;
  if not public.check_prediction_picks(p_draw_id, p_picks) then
    raise exception 'Pronostic incomplet : choisissez le vainqueur de chaque match.' using errcode = '23514';
  end if;
  insert into public.predictions (draw_id, user_id, picks, submitted_at)
  values (p_draw_id, v_uid, p_picks, v_at)
  on conflict (draw_id, user_id) do update set picks = excluded.picks, submitted_at = excluded.submitted_at;
  return v_at;
end;
$$;

-- Onglet « Pronostics » et écran TV : réglages, état de chaque tableau, nombre de pronostiqueurs, son propre
-- pronostic, classement (500 premiers + sa ligne). Null si le lien est inconnu ; désactivé si le tournoi
-- n'est pas publié (sauf pour ses membres).
create function public.get_predictions(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_uid uuid := (select auth.uid());
begin
  select * into t from public.tournaments where public_slug = lower(btrim(p_slug));
  if not found then
    return null;
  end if;
  if (t.status <> 'published' and not public.is_tournament_member(t.id)) or (t.predictions ->> 'enabled') is distinct from 'true' then
    return jsonb_build_object('enabled', false, 'prize', '', 'draws', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'enabled', true,
    'prize', coalesce(t.predictions ->> 'prize', ''),
    'draws', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'draw_id', d.id,
        'name', d.name,
        'state', public.prediction_state(d.id),
        'participants', (select count(*) from public.predictions p where p.draw_id = d.id),
        'mine', (
          select jsonb_build_object('picks', p.picks, 'submitted_at', p.submitted_at)
          from public.predictions p where p.draw_id = d.id and p.user_id = v_uid),
        'leaderboard', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'rank', l.rank, 'name', public.short_display_name(pr.display_name), 'points', l.points,
            'champion_ok', l.champion_ok, 'me', v_uid is not null and l.user_id = v_uid
          ) order by l.rank), '[]'::jsonb)
          from public.prediction_leaderboard(d.id) l
          left join public.profiles pr on pr.id = l.user_id
          where l.rank <= 500 or l.user_id = v_uid)
      ) order by d.starts_on, d.name), '[]'::jsonb)
      from public.draws d
      where d.tournament_id = t.id and public.predictions_enabled(d.id)
    )
  );
end;
$$;

revoke execute on function public.predictions_enabled(uuid) from public;
revoke execute on function public.prediction_state(uuid) from public;
revoke execute on function public.prediction_side(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.check_prediction_picks(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.prediction_leaderboard(uuid) from public, anon, authenticated;
revoke execute on function public.save_prediction(uuid, jsonb) from public, anon;
revoke execute on function public.get_predictions(text) from public;
grant execute on function public.predictions_enabled(uuid) to anon, authenticated;
grant execute on function public.prediction_state(uuid) to anon, authenticated;
grant execute on function public.save_prediction(uuid, jsonb) to authenticated;
grant execute on function public.get_predictions(text) to anon, authenticated;
