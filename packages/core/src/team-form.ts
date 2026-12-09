/**
 * Formulaire « Ajouter / modifier une équipe » partagé par le web et le mobile.
 */
import { formatNumber, parseSeed, playersPerTeam, teamWeight, type DrawKind } from "./draws";
import type { CoreI18n } from "./i18n";

export type TeamFormValues = {
  /** Nom de l'équipe (sports collectifs) */
  name: string;
  /** Seed de l'équipe (sports collectifs), saisi en texte */
  seed: string;
  /** Joueurs : 1 (simple), 2 (double), liste libre sans seed (équipe) */
  players: { name: string; seed: string }[];
};

export function emptyTeamForm(kind: DrawKind): TeamFormValues {
  const size = playersPerTeam(kind) ?? 0;
  return { name: "", seed: "", players: Array.from({ length: size }, () => ({ name: "", seed: "" })) };
}

/** Reprend une équipe enregistrée dans le formulaire (modification). */
export function teamFormFrom(
  kind: DrawKind,
  team: { name: string | null; seed: number | null; players: { fullName: string; seed: number | null }[] },
): TeamFormValues {
  const size = playersPerTeam(kind);
  const players = team.players.map((p) => ({ name: p.fullName, seed: p.seed === null ? "" : String(p.seed) }));
  while (size !== null && players.length < size) players.push({ name: "", seed: "" });
  return { name: team.name ?? "", seed: team.seed === null ? "" : String(team.seed), players: size === null ? players : players.slice(0, size) };
}

const validSeed = (value: string) => {
  const n = parseSeed(value);
  return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
};

/** Poids affiché pendant la saisie, avec son explication (« Poids de la paire (312 + 455) »). */
export function teamFormWeight(i18n: CoreI18n, kind: DrawKind, values: TeamFormValues): { weight: number | null; label: string; title: string } {
  const { t, locale } = i18n;
  if (kind === "team") {
    const weight = validSeed(values.seed);
    return { weight, label: formatNumber(locale, weight), title: t(weight === null ? "core.teamForm.weightNone" : "core.teamForm.weightTeam") };
  }
  const seeds = values.players.map((p) => validSeed(p.seed));
  const weight = teamWeight(kind, { playerSeeds: seeds });
  let title: string;
  if (kind === "single") {
    title = t(weight === null ? "core.teamForm.weightNone" : "core.teamForm.weightPlayer");
  } else if (seeds[0] !== null && seeds[1] !== null) {
    title = t("core.teamForm.weightPairSum", { a: formatNumber(locale, seeds[0]), b: formatNumber(locale, seeds[1]) });
  } else {
    title = t(weight === null ? "core.teamForm.weightPairNone" : "core.teamForm.weightPairOne");
  }
  return { weight, label: formatNumber(locale, weight), title };
}

/** Le formulaire est assez rempli pour activer « Ajouter l'équipe ». */
export function teamFormReady(kind: DrawKind, values: TeamFormValues): boolean {
  if (kind === "team") return values.name.trim().length > 0;
  return values.players.every((p) => p.name.trim().length > 0);
}

/** Libellés du formulaire selon le type de tableau. */
export function teamFormLabels(i18n: CoreI18n, kind: DrawKind): { title: string; playerLabel: (index: number) => string; add: string; save: string } {
  const { t } = i18n;
  return {
    title: t("core.teamForm.title", { kind }),
    playerLabel: (index) => (kind === "single" ? t("core.teamForm.player") : t("core.teamForm.playerNumber", { number: index + 1 })),
    add: t("core.teamForm.add", { kind }),
    save: t("core.teamForm.save", { kind }),
  };
}
