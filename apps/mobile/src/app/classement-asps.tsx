import { Redirect } from 'expo-router';

/** Ancienne adresse du classement public : renvoie vers l'onglet Classement de l'espace visiteur. */
export default function PublicRankingRedirect() {
  return <Redirect href="/visite/classement" />;
}
