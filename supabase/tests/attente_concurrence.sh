#!/usr/bin/env bash
# Liste d'attente : promotion sous verrou, vérifiée avec deux sessions Postgres simultanées.
#
# Base neuve préparée avec le stub et les migrations, puis :
#   createdb attente && cat supabase/tests/stub_supabase.sql supabase/migrations/*.sql | psql -q -d attente
#   PGDATABASE=attente bash supabase/tests/attente_concurrence.sh
#
# 1. Deux places libérées en même temps (deux transactions) : deux équipes différentes sont promues,
#    dans l'ordre de la liste, et l'effectif n'est jamais dépassé.
# 2. Deux inscriptions simultanées en liste d'attente : deux positions différentes.
set -euo pipefail
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At)

"${PSQL[@]}" > /dev/null <<'SQL'
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'orga-c@test.fr', '{"display_name":"Orga"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'j1-c@test.fr', '{"display_name":"Joueur Un"}'),
  ('00000000-0000-4000-8000-0000000000b2', 'j2-c@test.fr', '{"display_name":"Joueur Deux"}');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', false);
select set_config('c.t', public.create_tournament('Concurrence', 'football', null, '2027-06-05', '2027-06-05', 'Stade', 'Lyon',
  'public', array['A'], '09:00', '18:00')::text, false);
select set_config('c.d', public.save_draw(current_setting('c.t')::uuid, null,
  '{"name":"Seniors","kind":"team","starts_on":"2027-06-05","ends_on":"2027-06-05","team_count":4,"pool_count":1,"qualified_count":2,
    "points_per_win":3,"points_per_draw":1,"points_per_loss":0,"match_minutes":20,"match_margin_minutes":5,"golden_point":false,"registration_link":true}',
  '{"poules":{"type":"timed","periods":1,"minutes":15,"tiebreak":"none"},"r2":{"type":"timed","periods":1,"minutes":15,"tiebreak":"penalties"}}')::text, false);
select public.save_team(current_setting('c.d')::uuid, null, 'C' || i, null, '[]') from generate_series(1, 4) i;
select public.add_waitlist_team(current_setting('c.d')::uuid, 'W' || i, null, '[]') from generate_series(1, 3) i;
update public.tournaments set status = 'published' where id = current_setting('c.t')::uuid;
SQL

ORGA="set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', false);"
# Session A : supprime C1 et garde le verrou 2 s ; session B : supprime C2 pendant ce temps.
"${PSQL[@]}" -c "$ORGA begin; delete from public.teams where name = 'C1'; select pg_sleep(2); commit;" > /dev/null &
A=$!
sleep 0.5
"${PSQL[@]}" -c "$ORGA begin; delete from public.teams where name = 'C2'; commit;" > /dev/null &
B=$!
wait $A $B

RESULT=$("${PSQL[@]}" -c "select string_agg(name || ':' || status, ',' order by name) from public.teams where name like 'W%'")
CONFIRMED=$("${PSQL[@]}" -c "select count(*) from public.teams where status = 'confirmed' and name like any (array['C%', 'W%'])")
[[ "$RESULT" == "W1:confirmed,W2:confirmed,W3:waitlisted" ]] || { echo "ÉCHEC promotions simultanées : $RESULT"; exit 1; }
[[ "$CONFIRMED" == "4" ]] || { echo "ÉCHEC effectif : $CONFIRMED"; exit 1; }

# Deux inscriptions simultanées en liste d'attente (tableau complet).
JOIN="set role authenticated; begin; select set_config('request.jwt.claim.sub', '%s', false);
  select public.register_team((select id from public.draws where name = 'Seniors'), '%s', null, '[]', null, true); select pg_sleep(%s); commit;"
"${PSQL[@]}" -c "$(printf "$JOIN" 00000000-0000-4000-8000-0000000000b1 'J1' 1)" > /dev/null &
A=$!
sleep 0.3
"${PSQL[@]}" -c "$(printf "$JOIN" 00000000-0000-4000-8000-0000000000b2 'J2' 0)" > /dev/null &
B=$!
wait $A $B
POSITIONS=$("${PSQL[@]}" -c "select string_agg(name || ':' || waitlist_position, ',' order by waitlist_position) from public.teams where status = 'waitlisted'")
[[ "$POSITIONS" == "W3:3,J1:4,J2:5" ]] || { echo "ÉCHEC positions simultanées : $POSITIONS"; exit 1; }

echo "ATTENTE (CONCURRENCE) : tous les tests passent"
