-- =============================================================================
-- Liste d'attente (1/2) : nouveau statut d'équipe « waitlisted ».
--
-- Fichier séparé : une valeur ajoutée à une énumération n'est utilisable qu'après la validation de la
-- transaction qui l'ajoute (contraintes, règles RLS et index du fichier suivant l'utilisent).
-- =============================================================================

alter type public.team_status add value if not exists 'waitlisted';

comment on type public.team_status is
  'pending : demande à valider ; confirmed : compte dans l''effectif ; rejected : refusée ; waitlisted : en liste d''attente (tableau complet).';
