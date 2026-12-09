"use client";

import { createContext, useContext } from "react";
import type { LiveScores } from "@tournois/supabase";

/** Direct du tournoi affiché (page publique) : scores en direct et adresse de la page du match. */
export const LiveScoresContext = createContext<{ scores: LiveScores | null; slug: string | null }>({ scores: null, slug: null });

export function useLiveContext() {
  return useContext(LiveScoresContext);
}
