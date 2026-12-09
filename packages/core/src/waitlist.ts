/**
 * Liste d'attente automatique et duplication d'un tournoi : logique partagée (site, app, e-mails).
 *
 * La promotion elle-même se fait en base (`promote_waitlist`, sous verrou) ; ici : l'état d'un tableau vu par
 * l'organisateur et par le joueur, l'ordre de la liste, l'e-mail du joueur promu, et les valeurs proposées
 * pour dupliquer un tournoi (nom, dates décalées).
 */
import { z } from "zod";
import { addDays, daysBetween, isIsoDate } from "./dates";
import { emailLayout, type EmailContent } from "./feedback";
import { msg, type CoreI18n } from "./i18n";
import { maxChars, minChars } from "./zod-messages";

/* ---------- Liste d'attente ---------- */

/** Places d'un tableau : confirmées, réservées (sorties de la liste d'attente, à valider), liste d'attente. */
export type WaitlistCounts = {
  teamCount: number;
  confirmed: number;
  /** Équipes sorties de la liste d'attente qui attendent la validation (acceptation automatique désactivée) */
  reserved: number;
  waitlisted: number;
  /** Poules générées : plus de promotion automatique */
  generated: boolean;
  autoAccept: boolean;
};

/** Places libres (confirmées et réservées déduites), jamais négatif. */
export function freePlaces(c: Pick<WaitlistCounts, "teamCount" | "confirmed" | "reserved">): number {
  return Math.max(0, c.teamCount - c.confirmed - c.reserved);
}

/** Tableau complet : une nouvelle inscription irait en liste d'attente. */
export function drawIsFull(c: Pick<WaitlistCounts, "teamCount" | "confirmed" | "reserved">): boolean {
  return freePlaces(c) === 0;
}

/**
 * « À traiter » : des équipes attendent alors que des places sont libres et qu'aucune promotion automatique
 * ne les fera monter (acceptation automatique désactivée, ou poules déjà générées). Renvoie le nombre
 * d'équipes en liste d'attente concernées (0 : rien à traiter).
 */
export function waitlistTodo(c: WaitlistCounts): number {
  if (!c.waitlisted || freePlaces(c) === 0) return 0;
  return !c.autoAccept || c.generated ? c.waitlisted : 0;
}

/** Ordre de la liste d'attente : position, puis ordre d'arrivée. */
export function sortWaitlist<T extends { waitlistPosition: number | null; createdAt: string; id: string }>(teams: T[]): T[] {
  return [...teams].sort(
    (a, b) => (a.waitlistPosition ?? Number.MAX_SAFE_INTEGER) - (b.waitlistPosition ?? Number.MAX_SAFE_INTEGER) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/** Déplace l'élément `index` d'un cran (-1 : vers le haut, 1 : vers le bas). Liste inchangée aux extrémités. */
export function moveItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Une inscription vue par le joueur : statut affiché (« Vous êtes 2e sur la liste d'attente »…). */
export type MyRegistrationState =
  | { kind: "waitlisted"; rank: number }
  | { kind: "promoted"; confirmed: boolean }
  | { kind: "pending" }
  | { kind: "confirmed" }
  | { kind: "rejected" };

export function myRegistrationState(r: { status: string; waitlistRank: number | null; promotedAt: string | null }): MyRegistrationState {
  if (r.status === "waitlisted") return { kind: "waitlisted", rank: r.waitlistRank ?? 1 };
  if (r.promotedAt && (r.status === "confirmed" || r.status === "pending")) return { kind: "promoted", confirmed: r.status === "confirmed" };
  if (r.status === "pending" || r.status === "confirmed" || r.status === "rejected") return { kind: r.status };
  return { kind: "pending" };
}

/** Texte de l'état : « Vous êtes 2e sur la liste d'attente », « Place obtenue depuis la liste d'attente »… */
export function myRegistrationText(i18n: CoreI18n, state: MyRegistrationState): string {
  switch (state.kind) {
    case "waitlisted":
      return i18n.t("core.waitlist.rank", { rank: state.rank });
    case "promoted":
      return i18n.t(state.confirmed ? "core.waitlist.promotedConfirmed" : "core.waitlist.promotedPending");
    default:
      return i18n.t(`core.teamStatus.${state.kind}`);
  }
}

/** E-mail au joueur sorti de la liste d'attente (dans sa langue). */
export function waitlistPromotedEmail(
  i18n: CoreI18n,
  data: { name: string; team: string; draw: string; tournament: string; confirmed: boolean; url: string },
): EmailContent {
  const t = i18n.t;
  const subject = t("emails.waitlist.subject", { tournament: data.tournament, draw: data.draw });
  const hello = t("emails.waitlist.hello", { name: data.name });
  const intro = t(data.confirmed ? "emails.waitlist.confirmed" : "emails.waitlist.pending", {
    team: data.team,
    draw: data.draw,
    tournament: data.tournament,
  });
  const withdraw = t("emails.waitlist.withdraw");
  const open = t("emails.waitlist.open");
  const signature = t("emails.waitlist.signature");
  return {
    subject,
    text: [hello, "", intro, "", withdraw, "", `${open} : ${data.url}`, "", signature].join("\n"),
    html: emailLayout([{ text: hello }, { text: intro }, { text: withdraw }, { text: signature }], { href: data.url, label: open }),
  };
}

/* ---------- Duplication d'un tournoi ---------- */

const YEAR = /\b(19|20)\d{2}\b/g;

/** Le nom contient une année (2026…) : la dernière est la saison du tournoi. */
export function nameYear(name: string): number | null {
  const years = name.match(YEAR);
  return years ? Number(years[years.length - 1]) : null;
}

/**
 * Nom proposé pour la copie : l'année suivante si le nom contient une année (« Open 2026 » → « Open 2027 »),
 * sinon « (copie) » dans la langue de l'interface. 80 caractères au plus.
 */
export function duplicateName(i18n: CoreI18n, name: string): string {
  const trimmed = name.trim();
  const year = nameYear(trimmed);
  if (year !== null) {
    const index = trimmed.lastIndexOf(String(year));
    return `${trimmed.slice(0, index)}${year + 1}${trimmed.slice(index + 4)}`.slice(0, 80);
  }
  const suffix = ` ${i18n.t("core.duplicate.copySuffix")}`;
  return `${trimmed.slice(0, 80 - suffix.length)}${suffix}`;
}

/**
 * Date de début proposée : un an plus tard (52 semaines : même jour de la semaine) si le nom contient une
 * année, sinon la même date.
 */
export function duplicateStartDate(name: string, startsOn: string): string {
  return nameYear(name) !== null ? addDays(startsOn, 364) : startsOn;
}

/** Nouvelle date de fin : même durée que le tournoi source. */
export function shiftedEndDate(startsOn: string, endsOn: string, newStart: string): string {
  return addDays(newStart, Math.max(0, daysBetween(startsOn, endsOn)));
}

export const duplicateTournamentSchema = z.object({
  name: z.string().trim().min(3, minChars(3)).max(80, maxChars(80)),
  startsOn: z.string().refine(isIsoDate, { message: msg("errors.validation.startDateInvalid") }),
  copyTeams: z.boolean(),
});
export type DuplicateTournamentInput = z.infer<typeof duplicateTournamentSchema>;
