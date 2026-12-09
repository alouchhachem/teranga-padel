import type { SportId } from "@tournois/core";

/**
 * Données de démonstration — seront remplacées par les tournois publiés (Supabase).
 * Le nom est traduit (`vitrine.samples.<id>`), la date affichée au format de la langue.
 */
export const SAMPLE_EVENTS: { id: string; date: string; place: string; sport: SportId }[] = [
  { id: "winterCup", date: "2026-11-22", place: "Lyon", sport: "football" },
  { id: "padelLake", date: "2026-11-29", place: "Annecy", sport: "padel" },
  { id: "companies", date: "2026-12-06", place: "Nantes", sport: "football" },
  { id: "indoor3x3", date: "2026-12-13", place: "Lille", sport: "basketball" },
  { id: "snowTrophy", date: "2027-01-10", place: "Grenoble", sport: "handball" },
  { id: "beachVolley", date: "2027-01-17", place: "Montpellier", sport: "volleyball" },
  { id: "rugbySchools", date: "2027-01-24", place: "Toulouse", sport: "rugby" },
  { id: "youthTennis", date: "2027-01-31", place: "Bordeaux", sport: "tennis" },
];
