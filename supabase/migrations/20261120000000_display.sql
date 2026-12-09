-- =============================================================================
-- Lot 7 : affichage sur écran (TV).
--
--   tournaments : + display_settings (jsonb, réglages de l'affichage ; {} = valeurs par défaut,
--                 complétées par @tournois/core, `parseDisplaySettings`)
--   get_display_board(slug) : tout ce que montre l'écran public `/t/<slug>/ecran`, en une lecture.
--
-- Choix :
--   * une seule configuration par tournoi, dans une colonne jsonb ; le jsonb décrit UN affichage, pour
--     pouvoir passer plus tard à une table `tournament_displays` (plusieurs écrans : entrée, buvette…) ;
--   * écriture : organisateur et co-organisateurs, par la règle RLS de mise à jour des tournois
--     (les arbitres ne modifient pas le tournoi) ; la forme du jsonb est vérifiée par `is_display_settings` ;
--   * lecture publique : l'écran s'ouvre sans compte dès que le tournoi est publié (public, ou privé ouvert
--     par son lien), comme le formulaire d'inscription : `get_display_board` (security definer).
--     Les membres du tournoi voient aussi l'aperçu d'un tournoi non publié. Seuls les tableaux dont les
--     équipes sont publiques (`draws.teams_public`) sont montrés.
-- =============================================================================

-- Forme des réglages : objet, valeurs connues bien typées (les autres clés sont ignorées par l'app).
create function public.is_display_settings(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when octet_length(p::text) > 8000 then false
    when p ? 'announcement' and (jsonb_typeof(p -> 'announcement') <> 'string' or char_length(p ->> 'announcement') > 280) then false
    when p ? 'screenSeconds' and jsonb_typeof(p -> 'screenSeconds') <> 'number' then false
    when p ? 'screenSeconds' and (p ->> 'screenSeconds')::numeric not between 5 and 120 then false
    when p ? 'theme' and coalesce(p ->> 'theme', '') not in ('craie', 'stade', 'petrole', 'bordeaux') then false
    when p ? 'scrollSpeed' and coalesce(p ->> 'scrollSpeed', '') not in ('slow', 'normal', 'fast') then false
    when p ? 'screens' and jsonb_typeof(p -> 'screens') <> 'object' then false
    when p ? 'standingsDrawIds' and jsonb_typeof(p -> 'standingsDrawIds') not in ('array', 'null') then false
    when p ? 'tickerResults' and jsonb_typeof(p -> 'tickerResults') <> 'boolean' then false
    else true
  end;
$$;

alter table public.tournaments
  add column display_settings jsonb not null default '{}'::jsonb
    constraint tournaments_display_settings_check check (public.is_display_settings(display_settings));
comment on column public.tournaments.display_settings is
  'Réglages de l''affichage sur écran (TV) : écrans en rotation, durée, tableaux des classements, bandeau, thème.';

-- Écran public : tournoi, terrains, jours, tableaux (équipes publiques), poules, équipes confirmées, matchs.
-- Null si le lien est inconnu ; { "published": false } si le tournoi n'est pas publié (sauf pour ses membres).
-- Mêmes noms de colonnes que les lectures du back-office (getTournamentBoard), sans données privées
-- (téléphone, compte qui a inscrit l'équipe, propositions de score).
create function public.get_display_board(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments;
  v_draws uuid[];
begin
  select * into t from public.tournaments where public_slug = p_slug;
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
    'tournament', jsonb_build_object(
      'id', t.id, 'name', t.name, 'sport', t.sport, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
      'venue', t.venue, 'city', t.city, 'public_slug', t.public_slug,
      'player_score_entry', t.player_score_entry, 'display_settings', t.display_settings,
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
revoke execute on function public.get_display_board(text) from public;
grant execute on function public.get_display_board(text) to anon, authenticated;
