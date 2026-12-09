import { RankingScreen } from '@/components/ranking';

/** Onglet Classement du visiteur : le classement ASPS, sans carte joueur. */
export default function VisitorRankingTab() {
  return <RankingScreen signedIn={false} />;
}
