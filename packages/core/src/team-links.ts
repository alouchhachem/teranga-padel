/**
 * Équipe d'organisation par lien (lot 8) : deux liens par tournoi (arbitre, co-organisateur), arrivée sans
 * compte (prénom, code à 4 chiffres pour le co-organisateur), droits de chaque rôle dans l'interface et
 * regroupement des personnes entrées par lien. Fonctions pures, partagées par le site et l'app.
 *
 * La base est la seule à décider des droits (RLS, `join_tournament_by_link`) : ces fonctions ne servent qu'à
 * afficher ce qui est permis.
 */
import { z } from "zod";
import type { MemberRole } from "./tournament-schemas";
import { maxChars, minChars } from "./zod-messages";

export const TEAM_LINK_ROLES = ["referee", "co_organizer"] as const;
export type TeamLinkRole = (typeof TEAM_LINK_ROLES)[number];

/** Alphabet des codes de lien (sans 0/O ni 1/I), comme en base. */
export const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LINK_CODE_LENGTH = 8;
export const FIRST_NAME_MAX = 40;
/** Essais de code à 4 chiffres avant blocage (par appareil et par lien, 15 minutes). */
export const PIN_MAX_ATTEMPTS = 5;

/** Chemin de la page d'arrivée (site) : `/rejoindre/K7P2-9QXM`. */
export function joinPath(code: string): string {
  return `/rejoindre/${formatLinkCode(code)}`;
}

/** Lien d'ouverture de l'app installée : `tournois://rejoindre/K7P2-9QXM`. */
export function appJoinUrl(code: string, scheme = "tournois"): string {
  return `${scheme}://rejoindre/${formatLinkCode(code)}`;
}

/** Code en majuscules par groupes de 4 (« K7P2-9QXM ») ; tel quel s'il n'a pas la bonne forme. */
export function formatLinkCode(code: string): string {
  const clean = normalizeLinkCode(code);
  return clean ? `${clean.slice(0, 4)}-${clean.slice(4)}` : code;
}

/**
 * Code reconnu dans une saisie : le code seul (« k7p2 9qxm »), ou une adresse qui le contient
 * (« https://tournaone.com/en/rejoindre/K7P2-9QXM », « tournois://rejoindre/… »). `null` sinon.
 */
export function normalizeLinkCode(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  const fromUrl = /rejoindre\/([A-Za-z0-9 -]+)/.exec(raw)?.[1] ?? raw;
  const clean = fromUrl.replace(/[\s-]/g, "").toUpperCase();
  if (clean.length !== LINK_CODE_LENGTH) return null;
  return [...clean].every((c) => LINK_CODE_ALPHABET.includes(c)) ? clean : null;
}

/** Prénom demandé à l'arrivée (1 à 40 caractères, espaces réduits). */
export const firstNameSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, minChars(1)).max(FIRST_NAME_MAX, maxChars(FIRST_NAME_MAX)));

/** Code à 4 chiffres saisi (chiffres seulement). */
export function cleanPin(input: string): string {
  return input.replace(/\D/g, "").slice(0, 4);
}

/** Appareil de la personne qui arrive (icône de la liste) : téléphone ou ordinateur. */
export type JoinDevice = "phone" | "computer";

/** Ce que l'interface montre à chaque rôle (la base vérifie de son côté). */
export type RoleAccess = {
  /** Tableaux, équipes, planning, réglages, page publique, écran, pronostics */
  manage: boolean;
  /** Démarrer les matchs, LIVE, saisir et corriger les scores */
  score: boolean;
  /** Équipe d'organisation (liens et personnes) */
  team: boolean;
  /** Tableau de bord et menus complets ; sinon Matchs & scores + planning en lecture seule */
  fullMenu: boolean;
};

export function roleAccess(role: MemberRole | null | undefined): RoleAccess {
  switch (role) {
    case "organizer":
      return { manage: true, score: true, team: true, fullMenu: true };
    case "co_organizer":
      return { manage: true, score: true, team: false, fullMenu: true };
    case "referee":
      return { manage: false, score: true, team: false, fullMenu: false };
    default:
      return { manage: false, score: false, team: false, fullMenu: false };
  }
}

/** Le lien (et l'accès qu'il donne) vaut jusqu'au lendemain de la fin du tournoi, à l'heure du tournoi. */
export function linkValidUntil(endsOn: string): string {
  const d = new Date(`${endsOn}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** `today` : jour courant à l'heure du tournoi (AAAA-MM-JJ). */
export function isLinkAccessOpen(endsOn: string, today: string): boolean {
  return today <= linkValidUntil(endsOn);
}

/** Personne entrée par lien, telle que la renvoie `get_team_links`. */
export type LinkMember = {
  userId: string;
  displayName: string;
  role: MemberRole;
  joinedAt: string;
  device: JoinDevice | null;
  anonymous: boolean;
};

/** Une personne de la liste « Personnes entrées par lien » : même prénom et même rôle, plusieurs appareils. */
export type LinkPerson = {
  key: string;
  displayName: string;
  role: MemberRole;
  /** Première arrivée */
  joinedAt: string;
  /** Un compte (anonyme ou non) par appareil */
  userIds: string[];
  devices: number;
  device: JoinDevice | null;
  /** Entrée avec son compte Teranga Padel */
  withAccount: boolean;
};

const nameKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Regroupe les personnes entrées par lien : chaque appareil ouvre sa propre session, une personne qui entre
 * sur deux appareils avec le même prénom et le même rôle apparaît une fois (« 2 appareils »). Un compte
 * Teranga Padel reste à part. Retirer une personne retire tous ses appareils. Ordre : première arrivée.
 */
export function groupLinkMembers(members: LinkMember[]): LinkPerson[] {
  const people = new Map<string, LinkPerson>();
  for (const m of [...members].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))) {
    const key = m.anonymous ? `${m.role}:${nameKey(m.displayName)}` : `account:${m.userId}`;
    const person = people.get(key);
    if (person) {
      person.userIds.push(m.userId);
      person.devices += 1;
      person.device = person.device ?? m.device;
    } else {
      people.set(key, {
        key,
        displayName: m.displayName,
        role: m.role,
        joinedAt: m.joinedAt,
        userIds: [m.userId],
        devices: 1,
        device: m.device,
        withAccount: !m.anonymous,
      });
    }
  }
  return [...people.values()];
}

/** Réponse de `join_tournament_by_link`. */
export type JoinStatus = "ok" | "unknown" | "disabled" | "expired" | "name" | "pin" | "locked";
export type JoinResult =
  | { status: "ok"; tournamentId: string; role: MemberRole }
  | { status: "pin"; remaining: number }
  | { status: "locked"; retryAt: string | null }
  | { status: "unknown" | "disabled" | "expired" | "name" };

/** Lecture tolérante de la réponse JSON de la base. */
export function parseJoinResult(raw: unknown): JoinResult {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  switch (r.status) {
    case "ok":
      return { status: "ok", tournamentId: String(r.tournament_id), role: (r.role as MemberRole) ?? "referee" };
    case "pin":
      return { status: "pin", remaining: typeof r.remaining === "number" ? r.remaining : 0 };
    case "locked":
      return { status: "locked", retryAt: typeof r.retry_at === "string" ? r.retry_at : null };
    case "disabled":
    case "expired":
    case "name":
      return { status: r.status };
    default:
      return { status: "unknown" };
  }
}

/** Minutes avant de pouvoir réessayer (au moins 1). */
export function minutesUntil(retryAt: string | null, now: Date = new Date()): number {
  if (!retryAt) return 15;
  return Math.max(1, Math.ceil((new Date(retryAt).getTime() - now.getTime()) / 60000));
}

/** Clé du message d'erreur d'une arrivée refusée (espace de noms `team.join`). */
export function joinErrorKey(result: JoinResult): string | null {
  switch (result.status) {
    case "ok":
      return null;
    case "pin":
      return result.remaining > 0 ? "errors.pin" : "errors.pinLast";
    default:
      return `errors.${result.status}`;
  }
}
