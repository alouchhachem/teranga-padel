import { FeaturedTournaments } from '@/components/featured-tournaments';
import { TournamentSearch } from '@/components/tournament-search';

/** Onglet Tournois du visiteur : « À l'affiche », puis la recherche des tournois publics. */
export default function VisitorTournamentsTab() {
  return <TournamentSearch canFollow={false} header={<FeaturedTournaments />} />;
}
