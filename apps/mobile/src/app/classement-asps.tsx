import { RankingScreen } from '@/components/ranking';

/** Classement ASPS ouvert à tous, sans compte (lien depuis l'écran d'accueil des visiteurs). */
export default function PublicRankingScreen() {
  return <RankingScreen signedIn={false} />;
}
