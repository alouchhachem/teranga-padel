import { Redirect } from 'expo-router';

/** Ancienne adresse « Visiter » : renvoie vers l'onglet Tournois de l'espace visiteur. */
export default function DiscoverRedirect() {
  return <Redirect href="/visite/tournois" />;
}
