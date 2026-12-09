import { Redirect } from 'expo-router';

/** Onglet « + » atteint directement (lien) : ouvre l'assistant de création. */
export default function CreateTournamentScreen() {
  return <Redirect href="/nouveau-tournoi" />;
}
