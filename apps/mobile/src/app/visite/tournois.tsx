import { TournamentSearch } from '@/components/tournament-search';

/** Onglet Tournois du visiteur : les tournois publics ; toucher un tournoi ouvre sa page publique. */
export default function VisitorTournamentsTab() {
  return <TournamentSearch canFollow={false} />;
}
