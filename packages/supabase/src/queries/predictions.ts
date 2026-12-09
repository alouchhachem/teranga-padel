import {
  parsePredictionSettings,
  predictionSettingsSchema,
  type Picks,
  type PredictionSettings,
  type PredictionState,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Pronostics (onglet « Pronostics » de la page publique, écran TV « Top 5 ») : lecture publique
 * (`get_predictions`, sans compte : classement, état ; son propre pronostic une fois connecté),
 * enregistrement (`save_prediction` : la base vérifie l'ouverture, la clôture et la cohérence) et réglages
 * de l'organisateur (`tournaments.predictions`).
 */

export type LeaderboardRow = { rank: number; name: string; points: number; championOk: boolean; me: boolean };

export type DrawPredictions = {
  drawId: string;
  name: string;
  state: PredictionState;
  participants: number;
  /** Son propre pronostic (connecté) */
  mine: { picks: Picks; submittedAt: string } | null;
  /** Classement (500 premiers + sa ligne) */
  leaderboard: LeaderboardRow[];
};

export type PredictionsData = { enabled: boolean; prize: string; draws: DrawPredictions[] };

export const NO_PREDICTIONS: PredictionsData = { enabled: false, prize: "", draws: [] };

const asState = (v: unknown): PredictionState => (v === "open" || v === "closed" ? v : "waiting");

function parsePicks(value: unknown): Picks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** Lecture brute de `get_predictions` (null : lien inconnu). */
export function parsePredictions(raw: unknown): PredictionsData {
  if (!raw || typeof raw !== "object") return NO_PREDICTIONS;
  const r = raw as Record<string, unknown>;
  if (r.enabled !== true) return NO_PREDICTIONS;
  const draws = Array.isArray(r.draws) ? (r.draws as Record<string, unknown>[]) : [];
  return {
    enabled: true,
    prize: typeof r.prize === "string" ? r.prize : "",
    draws: draws.map((d) => {
      const mine = d.mine && typeof d.mine === "object" ? (d.mine as Record<string, unknown>) : null;
      return {
        drawId: String(d.draw_id),
        name: String(d.name ?? ""),
        state: asState(d.state),
        participants: Number(d.participants ?? 0),
        mine: mine ? { picks: parsePicks(mine.picks), submittedAt: String(mine.submitted_at) } : null,
        leaderboard: (Array.isArray(d.leaderboard) ? (d.leaderboard as Record<string, unknown>[]) : []).map((l) => ({
          rank: Number(l.rank),
          name: String(l.name ?? ""),
          points: Number(l.points ?? 0),
          championOk: l.champion_ok === true,
          me: l.me === true,
        })),
      };
    }),
  };
}

/** Pronostics d'un tournoi (lien `/t/<slug>`). */
export async function getPredictions(supabase: TypedSupabaseClient, slug: string): Promise<PredictionsData> {
  let result: { data: Json | null; error: unknown };
  try {
    result = await supabase.rpc("get_predictions", { p_slug: slug });
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  return parsePredictions(result.data);
}

/** Enregistre (ou remplace) son pronostic ; renvoie l'heure de validation. Refusé après la clôture. */
export async function savePrediction(supabase: TypedSupabaseClient, drawId: string, picks: Picks): Promise<string> {
  const { data, error } = await supabase.rpc("save_prediction", { p_draw_id: drawId, p_picks: picks as unknown as Json });
  if (error) throw toDataError(error);
  return String(data);
}

/** Réglages des pronostics d'un tournoi (désactivés par défaut). */
export async function getPredictionSettings(supabase: TypedSupabaseClient, tournamentId: string): Promise<PredictionSettings> {
  const { data, error } = await supabase.from("tournaments").select("predictions").eq("id", tournamentId).maybeSingle();
  if (error) throw toDataError(error);
  return parsePredictionSettings(data?.predictions);
}

/** Enregistre les réglages des pronostics (organisateur, co-organisateurs ; refusé sinon). */
export async function savePredictionSettings(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  settings: PredictionSettings,
): Promise<PredictionSettings> {
  const parsed = predictionSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const { data, error } = await supabase
    .from("tournaments")
    .update({ predictions: parsed.data as unknown as NonNullable<Json> })
    .eq("id", tournamentId)
    .select("predictions");
  if (error) throw toDataError(error);
  if (!data?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return parsePredictionSettings(data[0].predictions);
}
