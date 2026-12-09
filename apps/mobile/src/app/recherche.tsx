import { useRouter } from 'expo-router';

import { TournamentSearch } from '@/components/tournament-search';

/** Recherche ouverte depuis la barre du tableau de bord (maquette Dash-CD-Recherche). */
export default function SearchScreen() {
  const router = useRouter();
  return (
    <TournamentSearch
      autoFocus
      onCancel={() => (router.canGoBack() ? router.back() : router.replace('/accueil'))}
    />
  );
}
