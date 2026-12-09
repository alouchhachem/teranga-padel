-- =============================================================================
-- Lot 6 : page publique du tournoi (visiteurs) et suivi des tournois.
--
--   tournaments : + public_page (jsonb, réglages de la page publique ; {} = valeurs par défaut,
--                 complétées par @tournois/core, `parsePublicPage`) : présentation, couleurs de la page,
--                 sections affichées, adresse (itinéraire) et contact de l'organisateur.
--   tournament_follows : tournois suivis par un compte (« Tournois suivis » du tableau de bord).
--   get_public_tournament(slug)      : tout ce que montre la page `/t/<slug>`, en une lecture.
--   search_public_tournaments(...)   : recherche et `/decouvrir` (tournois publiés et publics seulement).
--   follow_tournament(slug, bool)    : suivre / ne plus suivre (compte connecté, tournoi publié).
--   my_followed_tournaments()        : tournois suivis, avec le direct et le prochain match.
--
-- Choix :
--   * réglages dans une colonne jsonb (comme `display_settings`), écrits par la règle RLS de mise à jour des
--     tournois (organisateur et co-organisateurs) ; forme vérifiée par `is_public_page` ;
--   * visibilité : publié et public → visible par tous et listé ; publié et privé → visible par son lien,
--     jamais listé ; brouillon → « pas encore disponible » (les membres en voient l'aperçu) ;
--   * données : comme l'écran TV, seuls les tableaux dont les équipes sont publiques (`draws.teams_public`)
--     montrent leurs équipes, poules et matchs ; les autres ne donnent que des nombres. Jamais d'e-mail, de
--     téléphone ni de compte d'inscription : seul l'indicateur `mine` dit au visiteur connecté quelles équipes
--     il a inscrites (bloc « Mes matchs ») ;
--   * le suivi passe par `follow_tournament` (pas d'insertion directe) : on ne suit qu'un tournoi publié.
-- =============================================================================

-- ---------- Réglages de la page publique ----------------------------------------------------------------

create function public.is_public_page(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when octet_length(p::text) > 8000 then false
    when p ? 'description' and (jsonb_typeof(p -> 'description') <> 'string' or char_length(p ->> 'description') > 1000) then false
    when p ? 'theme' and coalesce(p ->> 'theme', '') not in ('visitor', 'craie', 'stade', 'petrole', 'bordeaux') then false
    when p ? 'sections' and jsonb_typeof(p -> 'sections') <> 'object' then false
    when p ? 'sections' and exists (
      select 1 from jsonb_each(p -> 'sections') s
      where s.key not in ('programme', 'results', 'draws', 'teams', 'infos') or jsonb_typeof(s.value) <> 'boolean'
    ) then false
    when p ? 'address' and (jsonb_typeof(p -> 'address') <> 'string' or char_length(p ->> 'address') > 160) then false
    when p ? 'contact' and (jsonb_typeof(p -> 'contact') <> 'string' or char_length(p ->> 'contact') > 160) then false
    else true
  end;
$$;

alter table public.tournaments
  add column public_page jsonb not null default '{}'::jsonb
    constraint tournaments_public_page_check check (public.is_public_page(public_page));
comment on column public.tournaments.public_page is
  'Réglages de la page publique : présentation, couleurs (thème imposé ou celui du visiteur), sections, adresse, contact.';

-- ---------- Tournois suivis -----------------------------------------------------------------------------

create table public.tournament_follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, tournament_id)
);
create index tournament_follows_tournament_idx on public.tournament_follows (tournament_id);
comment on table public.tournament_follows is 'Tournois suivis par un compte (page publique, recherche, tableau de bord).';

alter table public.tournament_follows enable row level security;
create policy "Chacun voit ses tournois suivis"
  on public.tournament_follows for select to authenticated using (user_id = (select auth.uid()));
create policy "Chacun arrête de suivre un tournoi"
  on public.tournament_follows for delete to authenticated using (user_id = (select auth.uid()));
-- Pas d'insertion directe : follow_tournament vérifie que le tournoi est publié.
grant select, delete on public.tournament_follows to authenticated;

-- Suit (p_follow) ou ne suit plus un tournoi publié (public, ou privé ouvert par son lien). Renvoie l'état.
create function public.follow_tournament(p_slug text, p_follow boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour suivre un tournoi.' using errcode = '42501';
  end if;
  select t.id into v_id from public.tournaments t
  where t.public_slug = lower(btrim(p_slug)) and (t.status = 'published' or public.is_tournament_member(t.id));
  if v_id is null then
    raise exception 'Tournoi introuvable.' using errcode = 'P0002';
  end if;
  if p_follow then
    insert into public.tournament_follows (user_id, tournament_id) values (v_uid, v_id) on conflict do nothing;
  else
    delete from public.tournament_follows where user_id = v_uid and tournament_id = v_id;
  end if;
  return p_follow;
end;
$$;

-- ---------- Lecture publique ----------------------------------------------------------------------------

-- Page publique : tournoi, réglages de la page, tableaux (nombres pour tous ; équipes, poules et matchs pour
-- ceux dont les équipes sont publiques), suivi et rôle du visiteur connecté.
-- Null si le lien est inconnu ; { "published": false } si le tournoi n'est pas publié (sauf pour ses membres).
create function public.get_public_tournament(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_uid uuid := (select auth.uid());
  v_draws uuid[];
begin
  select * into t from public.tournaments where public_slug = lower(btrim(p_slug));
  if not found then
    return null;
  end if;
  if t.status <> 'published' and not public.is_tournament_member(t.id) then
    return jsonb_build_object('published', false);
  end if;
  select coalesce(array_agg(d.id), '{}') into v_draws
  from public.draws d where d.tournament_id = t.id and d.teams_public;

  return jsonb_build_object(
    'published', t.status = 'published',
    'visibility', t.visibility,
    'my_role', (select m.role from public.tournament_members m where m.tournament_id = t.id and m.user_id = v_uid),
    'following', v_uid is not null and exists (
      select 1 from public.tournament_follows f where f.tournament_id = t.id and f.user_id = v_uid),
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
      'venue', t.venue, 'city', t.city, 'organizer_name', t.organizer_name, 'public_slug', t.public_slug,
      'player_score_entry', t.player_score_entry, 'public_page', t.public_page,
      'courts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position) order by c.position), '[]')
        from public.courts c where c.tournament_id = t.id),
      'tournament_days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'first_match_at', x.first_match_at, 'last_match_at', x.last_match_at) order by x.day), '[]')
        from public.tournament_days x where x.tournament_id = t.id),
      'draws', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.name, 'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
          'match_minutes', d.match_minutes, 'pool_count', d.pool_count, 'qualified_count', d.qualified_count,
          'points_per_win', d.points_per_win, 'points_per_draw', d.points_per_draw, 'points_per_loss', d.points_per_loss,
          'consolation', d.consolation,
          'draw_phase_formats', (
            select coalesce(jsonb_agg(jsonb_build_object('phase', f.phase, 'bracket', f.bracket, 'score_format', f.score_format)), '[]')
            from public.draw_phase_formats f where f.draw_id = d.id)
        )), '[]')
        from public.draws d where d.id = any (v_draws))
    ),
    -- Tous les tableaux, en nombres seulement (liste des tableaux, en-tête, onglet Équipes).
    'draw_list', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
        'teams_public', d.teams_public, 'team_count', d.team_count, 'pool_count', d.pool_count,
        'qualified_count', d.qualified_count,
        'confirmed_teams', (select count(*) from public.teams x where x.draw_id = d.id and x.status = 'confirmed'),
        'matches_total', (select count(*) from public.matches m where m.draw_id = d.id and m.status <> 'cancelled'),
        'matches_done', (select count(*) from public.matches m where m.draw_id = d.id and m.status = 'finished'),
        'knockout_started', exists (
          select 1 from public.matches m where m.draw_id = d.id and m.pool_id is null and m.status in ('in_progress', 'finished')),
        'finished', exists (
          select 1 from public.matches m where m.draw_id = d.id and m.pool_id is null and m.bracket = 'main'
            and m.phase = 'r2' and m.status = 'finished')
      ) order by d.starts_on, d.name), '[]')
      from public.draws d where d.tournament_id = t.id),
    'pools', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'draw_id', p.draw_id, 'position', p.position,
        'pool_teams', (
          select coalesce(jsonb_agg(jsonb_build_object('team_id', pt.team_id, 'position', pt.position)), '[]')
          from public.pool_teams pt where pt.pool_id = p.id)
      )), '[]')
      from public.pools p where p.draw_id = any (v_draws)),
    'teams', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'draw_id', x.draw_id, 'position', x.position, 'name', x.name, 'seed', x.seed,
        'mine', v_uid is not null and x.registered_by = v_uid,
        'team_players', (
          select coalesce(jsonb_agg(jsonb_build_object('full_name', pl.full_name, 'slot', pl.slot, 'seed', pl.seed)), '[]')
          from public.team_players pl where pl.team_id = x.id)
      )), '[]')
      from public.teams x where x.draw_id = any (v_draws) and x.status = 'confirmed'),
    'matches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'draw_id', m.draw_id, 'number', m.number, 'phase', m.phase, 'bracket', m.bracket,
        'pool_id', m.pool_id, 'round', m.round, 'slot', m.slot, 'team_a', m.team_a, 'team_b', m.team_b,
        'source_a', m.source_a, 'source_b', m.source_b, 'court_id', m.court_id, 'starts_at', m.starts_at,
        'duration_minutes', m.duration_minutes, 'status', m.status, 'score', m.score, 'winner', m.winner,
        'finish', m.finish, 'started_at', m.started_at
      ) order by m.draw_id, m.number), '[]')
      from public.matches m where m.draw_id = any (v_draws))
  );
end;
$$;

-- Texte comparable sans casse ni accents (recherche).
create function public.search_text(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(p, '')),
    'àáâãäåāçćčèéêëēęìíîïłñńòóôõöøōśšùúûüūýÿźżž',
    'aaaaaaaccceeeeeeiiiilnnooooooossuuuuuyyzzz');
$$;

-- Tournois publiés et publics (recherche de l'app, page /decouvrir) : en cours et à venir d'abord (par date),
-- puis les tournois passés (du plus récent). p_query : nom, club, organisateur ou ville ; p_sport : filtre.
create function public.search_public_tournaments(p_query text default null, p_sport public.sport default null, p_limit integer default 30)
returns table (
  id uuid, name text, sport public.sport, city text, venue text, organizer_name text,
  starts_on date, ends_on date, public_slug text, following boolean, live_count integer
)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.sport, t.city, t.venue, t.organizer_name, t.starts_on, t.ends_on, t.public_slug,
    exists (select 1 from public.tournament_follows f where f.tournament_id = t.id and f.user_id = (select auth.uid())),
    (select count(*)::integer from public.matches m join public.draws d on d.id = m.draw_id
      where d.tournament_id = t.id and d.teams_public and m.status = 'in_progress')
  from public.tournaments t
  where t.status = 'published' and t.visibility = 'public'
    and (p_sport is null or t.sport = p_sport)
    and (
      coalesce(btrim(p_query), '') = ''
      or public.search_text(concat_ws(' ', t.name, t.venue, t.city, t.organizer_name))
        like '%' || public.search_text(btrim(p_query)) || '%'
    )
  order by (t.ends_on < current_date), case when t.ends_on >= current_date then t.starts_on end,
    t.ends_on desc, t.name
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

-- Tournois suivis par le compte connecté (publiés, publics ou privés), avec le direct (matchs en cours des
-- tableaux publics), le prochain match planifié, le nombre d'équipes et l'heure de la prochaine finale.
create function public.my_followed_tournaments() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x ->> 'ends_on') < current_date::text, x ->> 'starts_on', x ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'city', t.city, 'venue', t.venue,
      'starts_on', t.starts_on, 'ends_on', t.ends_on, 'public_slug', t.public_slug,
      'live_count', (select count(*) from public.matches m join public.draws d on d.id = m.draw_id
        where d.tournament_id = t.id and d.teams_public and m.status = 'in_progress'),
      'live_phases', (select coalesce(jsonb_agg(distinct m.phase), '[]') from public.matches m join public.draws d on d.id = m.draw_id
        where d.tournament_id = t.id and d.teams_public and m.status = 'in_progress' and m.bracket = 'main'),
      'next_starts_at', (select min(m.starts_at) from public.matches m join public.draws d on d.id = m.draw_id
        where d.tournament_id = t.id and d.teams_public and m.status = 'scheduled' and m.starts_at >= now()),
      'final_starts_at', (select min(m.starts_at) from public.matches m join public.draws d on d.id = m.draw_id
        where d.tournament_id = t.id and d.teams_public and m.status = 'scheduled' and m.phase = 'r2'
          and m.bracket = 'main' and m.starts_at >= now()),
      'team_count', (select count(*) from public.teams x join public.draws d on d.id = x.draw_id
        where d.tournament_id = t.id and x.status = 'confirmed')
    ) as x
    from public.tournament_follows f
    join public.tournaments t on t.id = f.tournament_id
    where f.user_id = (select auth.uid()) and t.status = 'published'
  ) q;
$$;

revoke execute on function public.get_public_tournament(text) from public;
revoke execute on function public.search_public_tournaments(text, public.sport, integer) from public;
revoke execute on function public.follow_tournament(text, boolean) from public, anon;
revoke execute on function public.my_followed_tournaments() from public, anon;
grant execute on function public.get_public_tournament(text) to anon, authenticated;
grant execute on function public.search_public_tournaments(text, public.sport, integer) to anon, authenticated;
grant execute on function public.follow_tournament(text, boolean) to authenticated;
grant execute on function public.my_followed_tournaments() to authenticated;
