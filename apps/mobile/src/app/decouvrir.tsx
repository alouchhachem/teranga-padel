import { useRouter } from 'expo-router';

import { TournamentSearch } from '@/components/tournament-search';

/** « Visiter » (sans compte) : les tournois publics ; toucher un tournoi ouvre sa page publique. */
export default function DiscoverScreen() {
  const router = useRouter();
  return <TournamentSearch canFollow={false} onCancel={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}
