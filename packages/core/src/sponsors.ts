/**
 * Sponsors du tournoi (offre Compétition ; maquettes Sponsors-Reglages, Ecran-Sponsors, Ecran-Partenaires,
 * Public-Sponsors, Visuel-Sponsors-*) : règles partagées par le site, l'app et les e-mails.
 *
 * - Table `tournament_sponsors` (12 au plus) : nom, lien https facultatif, logo facultatif (bucket public
 *   `tournament-media`, `<tournoi>/sponsor-<version>.png`, réduit sur l'appareil), ordre, sponsor principal.
 * - Terrain sponsorisé (`courts.sponsor_id`) : nom affiché par `courtLabel` (même règle que `court_label` en SQL,
 *   utilisée pour le texte des notifications d'appel).
 * - « Où les afficher » : `tournaments.sponsor_display` (`{}` = partout) ; l'écran « Partenaires » de la rotation
 *   est `display_settings.screens.partners`.
 * Les offres ne sont pas encore appliquées : `SPONSORS_FEATURE` (offre Compétition, `PLANS`) est le point
 * d'accroche le jour où elles le seront.
 */
import { z } from "zod";
import { intlTag, msg, type CoreI18n } from "./i18n";
import { maxChars } from "./zod-messages";

/** Fonctionnalité des offres (`PLANS`, offre Compétition et suivantes). */
export const SPONSORS_FEATURE = "sponsors";
export const SPONSORS_MAX = 12;
export const SPONSOR_NAME_MAX = 60;
export const SPONSOR_URL_MAX = 300;
/** Plus grand côté du logo envoyé (px) : assez pour le sponsor principal de l'écran TV. */
export const SPONSOR_LOGO_MAX_SIDE = 800;
/** Logo envoyé (après réduction) : 2 Mo au plus. */
export const SPONSOR_LOGO_MAX_BYTES = 2 * 1024 * 1024;

/* ---------- Lien ---------- */

/** Même règle que la contrainte `tournament_sponsors_url_check`. */
const URL_PATTERN = /^https:\/\/[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?(:[0-9]{1,5})?([/?#]\S*)?$/;

/**
 * Lien saisi → lien enregistré : vide → null ; « teranga.sn » → « https://teranga.sn » ; « http://… » refusé
 * (`errors.validation.sponsorUrlHttps`) ; autre forme → `errors.validation.sponsorUrl`.
 */
export function normalizeSponsorUrl(input: string): { url: string | null } | { error: string } {
  const value = input.trim();
  if (!value) return { url: null };
  if (/^http:\/\//i.test(value)) return { error: "errors.validation.sponsorUrlHttps" };
  const url = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  if (url.length > SPONSOR_URL_MAX || !URL_PATTERN.test(url) || !/^https:\/\/[^/?#:]+\.[a-zA-Z]{2,}/.test(url)) return { error: "errors.validation.sponsorUrl" };
  return { url: url.replace(/^https:\/\/([^/?#]+)/i, (_, host: string) => `https://${host.toLowerCase()}`) };
}

/** Formulaire « Ajouter / Modifier un sponsor » (le logo est envoyé à part). */
export const sponsorFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, msg("errors.validation.sponsorNameRequired"))
    .max(SPONSOR_NAME_MAX, maxChars(SPONSOR_NAME_MAX)),
  url: z.string().transform((value, ctx) => {
    const r = normalizeSponsorUrl(value);
    if ("error" in r) {
      ctx.addIssue({ code: "custom", message: msg(r.error) });
      return z.NEVER;
    }
    return r.url;
  }),
});
export type SponsorFormValues = z.input<typeof sponsorFormSchema>;

/* ---------- Sponsors lus en base ---------- */

export type SponsorRow = {
  id: string;
  name: string;
  url: string | null;
  logo_path: string | null;
  logo_width: number | null;
  logo_height: number | null;
  position: number;
  is_main: boolean;
};

export type Sponsor = {
  id: string;
  name: string;
  url: string | null;
  /** Adresse publique du logo (null : le nom est affiché à la place) */
  logoUrl: string | null;
  logoPath: string | null;
  /** Proportions du logo (largeur / hauteur), 1 sans logo */
  ratio: number;
  isMain: boolean;
  position: number;
};

const SPONSOR_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/sponsor-[0-9a-z]{8,40}\.(png|jpg|webp)$/;

/** Sponsors prêts à afficher, dans l'ordre choisi (`url` : chemin du bucket → adresse publique). */
export function parseSponsors(rows: unknown, url: (path: string) => string): Sponsor[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Partial<SponsorRow>[])
    .filter((r): r is SponsorRow => !!r && typeof r.id === "string" && typeof r.name === "string")
    .map((r) => {
      const path = typeof r.logo_path === "string" && SPONSOR_PATH.test(r.logo_path) ? r.logo_path : null;
      const w = Number(r.logo_width) || 0;
      const h = Number(r.logo_height) || 0;
      return {
        id: r.id,
        name: r.name,
        url: typeof r.url === "string" && r.url ? r.url : null,
        logoUrl: path ? url(path) : null,
        logoPath: path,
        ratio: path && w > 0 && h > 0 ? w / h : 1,
        isMain: r.is_main === true,
        position: Number(r.position) || 0,
      };
    })
    .sort((a, b) => a.position - b.position);
}

/** Sponsor principal (« Présenté par »), ou null. */
export function mainSponsor<T extends Pick<Sponsor, "isMain">>(sponsors: readonly T[]): T | null {
  return sponsors.find((s) => s.isMain) ?? null;
}

/** Sponsors avec le principal en tête (bloc « Nos partenaires », écran « Partenaires », e-mails). */
export function sponsorsMainFirst<T extends Pick<Sponsor, "isMain">>(sponsors: readonly T[]): T[] {
  return [...sponsors.filter((s) => s.isMain), ...sponsors.filter((s) => !s.isMain)];
}

/* ---------- Où les afficher ---------- */

export const SPONSOR_PLACES = ["band", "screen", "header", "page", "visuals", "emails"] as const;
export type SponsorPlace = (typeof SPONSOR_PLACES)[number];
/** Options de `tournaments.sponsor_display` (l'écran « Partenaires » est dans `display_settings`). */
export type SponsorDisplay = Record<Exclude<SponsorPlace, "screen">, boolean>;
export const DEFAULT_SPONSOR_DISPLAY: SponsorDisplay = { band: true, header: true, page: true, visuals: true, emails: true };

/** Options lues en base : absente ou invalide → affichée. */
export function parseSponsorDisplay(value: unknown): SponsorDisplay {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SPONSOR_DISPLAY };
  for (const key of Object.keys(out) as (keyof SponsorDisplay)[]) if (typeof raw[key] === "boolean") out[key] = raw[key] as boolean;
  return out;
}

/* ---------- Terrains sponsorisés ---------- */

/**
 * Nom affiché d'un terrain (même règle que `court_label` en SQL) : « Court 1 » sponsorisé par Teranga Sport →
 * « Court Teranga Sport » ; un autre nom (« Central ») ou un sponsor de plusieurs terrains → « Central · Teranga
 * Sport ». Le mot (« Court », « Pista », « Terrain ») vient du nom donné par l'organisateur, jamais traduit.
 */
export function courtLabel(name: string, sponsor: string | null | undefined, shared = false): string {
  if (!sponsor || !sponsor.trim()) return name;
  const m = /^(\S+)\s+[0-9]+$/.exec(name);
  if (m && !shared) return `${m[1]} ${sponsor}`;
  return `${name} · ${sponsor}`;
}

/** Terrains avec leur nom affiché (`name`) et leur nom d'origine (`baseName`). */
export function labelCourts<C extends { id: string; name: string; sponsor_id?: string | null }>(
  courts: readonly C[],
  sponsors: readonly { id: string; name: string }[],
): (Omit<C, "sponsor_id"> & { name: string; baseName: string; sponsorId: string | null })[] {
  const names = new Map(sponsors.map((s) => [s.id, s.name]));
  const uses = new Map<string, number>();
  for (const c of courts) if (c.sponsor_id) uses.set(c.sponsor_id, (uses.get(c.sponsor_id) ?? 0) + 1);
  return courts.map(({ sponsor_id, ...c }) => {
    const sponsorId = sponsor_id && names.has(sponsor_id) ? sponsor_id : null;
    return { ...c, baseName: c.name, sponsorId, name: courtLabel(c.name, sponsorId ? names.get(sponsorId) : null, sponsorId ? (uses.get(sponsorId) ?? 0) > 1 : false) };
  });
}

/* ---------- Disposition des logos (bandeau, grille, visuels) ---------- */

/**
 * Largeur d'une vignette de logo pour une hauteur donnée : logo en entier (proportions gardées) avec une marge,
 * bornée pour qu'un logo très large ou très haut reste lisible ; sans logo, le nom (largeur mesurée par
 * `textWidth`).
 */
export function sponsorTileWidth(ratio: number, height: number, padding: number, bounds: { min: number; max: number }): number {
  const inner = height - padding * 2;
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, inner * Math.min(Math.max(ratio, 0.6), 5) + padding * 2)));
}

/**
 * Répartit des largeurs en lignes d'au plus `maxWidth` (écart `gap`) ; renvoie les index par ligne.
 * Une vignette plus large que la ligne occupe une ligne seule.
 */
export function wrapTiles(widths: readonly number[], maxWidth: number, gap: number): number[][] {
  const rows: number[][] = [];
  let row: number[] = [];
  let used = 0;
  widths.forEach((w, i) => {
    const next = row.length ? used + gap + w : w;
    if (row.length && next > maxWidth) {
      rows.push(row);
      row = [i];
      used = w;
    } else {
      row.push(i);
      used = next;
    }
  });
  if (row.length) rows.push(row);
  return rows;
}

/** Colonnes de la grille des partenaires (écran « Partenaires », page publique) selon leur nombre. */
export function partnerGridColumns(count: number, max = 4): number {
  const columns = count <= 4 ? Math.max(1, count) : count <= 6 ? 3 : 4;
  return Math.min(max, columns);
}

/* ---------- E-mails ---------- */

/** Sponsor cité en bas d'un e-mail : nom, logo (adresse publique) facultatif. */
export type EmailSponsor = { name: string; logoUrl: string | null };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Ligne « Avec le soutien de … » en bas des e-mails (option `emails` active, au moins un sponsor) : logos
 * (images hébergées dans le bucket public, 28 px de haut, texte de remplacement = nom) puis les noms, toujours
 * écrits : un client mail qui bloque les images affiche quand même la ligne. Null : rien à ajouter.
 */
export function sponsorsEmailFooter(i18n: CoreI18n, sponsors: readonly EmailSponsor[] | null | undefined): { text: string; html: string } | null {
  const list = (sponsors ?? []).filter((s) => s.name.trim()).slice(0, SPONSORS_MAX);
  if (!list.length) return null;
  const names = new Intl.ListFormat(intlTag(i18n), { style: "long", type: "conjunction" }).format(list.map((s) => s.name));
  const text = i18n.t("emails.sponsors.supportedBy", { names });
  const logos = list.filter((s) => s.logoUrl && /^https:\/\//.test(s.logoUrl));
  const images = logos.length
    ? `<p style="margin:0 0 6px">${logos
        .map((s) => `<img src="${escapeHtml(s.logoUrl!)}" alt="${escapeHtml(s.name)}" height="28" style="height:28px;max-width:120px;width:auto;margin:0 12px 6px 0;vertical-align:middle;border:0">`)
        .join("")}</p>`
    : "";
  const html = `<div style="margin-top:28px;padding-top:14px;border-top:1px solid #E4E0D4;color:#3E504D;font-size:12px;line-height:1.5">${images}<p style="margin:0">${escapeHtml(text)}</p></div>`;
  return { text, html };
}
