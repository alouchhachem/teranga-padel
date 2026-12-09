/**
 * Pages légales (mentions légales, conditions d'utilisation, conditions de vente, confidentialité) :
 * informations de l'éditeur, adresses des pages et découpage des textes.
 *
 * Les textes sont dans les messages (`legal.docs.<document>.sections.<section>.<bloc>`, 6 langues, le
 * français fait foi). Chaque section est un objet dont l'ordre des clés est l'ordre d'affichage :
 * `title` = titre, `p1`, `p2`… = paragraphes, `l1`, `l2`… = éléments de liste (regroupés quand ils se
 * suivent), `plans` = paragraphe suivi de la liste des offres de `pricing.ts`.
 * Les messages reçoivent les valeurs de `legalValues` ({publisherName}, {rccm}…) et des balises
 * (<b>, <mail>, liens vers les autres pages : voir `LEGAL_LINK_TAGS`).
 */
import { intlTag, type CoreI18n } from "./i18n";

/** Régime de TVA de l'éditeur : vide = pas encore connu (emplacement « à compléter » affiché). */
export type VatRegime = "" | "franchise" | "applicable";

/**
 * Informations de l'éditeur, affichées dans les quatre pages (site et application).
 * **À compléter avant l'ouverture** (voir le README, « Pages légales ») : une valeur vide s'affiche
 * « [à compléter] » dans la langue de la page. Ne rien inventer : ces valeurs ont une portée légale.
 */
export type LegalInfo = {
  publisherName: string;
  legalForm: string;
  address: string;
  rccm: string;
  ninea: string;
  phone: string;
  director: string;
  cdpReceipt: string;
  vatRegime: VatRegime;
  email: string;
  updatedAt: string;
};

export const LEGAL_INFO: LegalInfo = {
  /** Nom et prénom de l'entrepreneur (ou nom commercial suivi du nom), tel qu'inscrit au RCCM. */
  publisherName: "",
  /** Statut, tel qu'il doit apparaître (ex. « Entreprenant (OHADA) », « Entreprise individuelle »). */
  legalForm: "",
  /** Adresse professionnelle complète, pays compris. */
  address: "",
  /** Numéro d'immatriculation au Registre du commerce et du crédit mobilier. */
  rccm: "",
  /** Numéro d'identification national des entreprises et associations. */
  ninea: "",
  /** Téléphone de contact (format international). */
  phone: "",
  /** Directeur de la publication (en principe l'entrepreneur lui-même). */
  director: "",
  /** Référence du récépissé de déclaration du traitement auprès de la CDP (Sénégal). */
  cdpReceipt: "",
  /** « franchise » : « TVA non applicable » ; « applicable » : prix TTC ; vide : à compléter. */
  vatRegime: "",
  /** Adresse de contact (mentions, réclamations, droits sur les données). */
  email: "contact@tournaone.com",
  /** Date de la dernière mise à jour des textes (AAAA-MM-JJ). */
  updatedAt: "2026-11-25",
};

export const LEGAL_DOCS = ["notice", "terms", "sales", "privacy"] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];

/** Adresse de chaque page : la même sur le site (`/en/…` pour les autres langues) et dans l'application. */
export const LEGAL_PATHS: Record<LegalDoc, string> = {
  notice: "/mentions-legales",
  terms: "/conditions",
  sales: "/conditions-de-vente",
  privacy: "/confidentialite",
};

/** Balises de lien des textes : une autre page légale, une page du site ou une adresse externe. */
export const LEGAL_LINK_TAGS = {
  notice: { doc: "notice" },
  terms: { doc: "terms" },
  sales: { doc: "sales" },
  privacy: { doc: "privacy" },
  pricing: { web: "/tarifs" },
  account: { web: "/mon-espace/compte/supprimer", app: "/supprimer-compte" },
  cnil: { url: "https://www.cnil.fr/fr/adresser-une-plainte" },
  cdp: { url: "https://www.cdp.sn" },
  edpb: { url: "https://www.edpb.europa.eu/about-edpb/about-edpb/members_en" },
} as const;
export type LegalLinkTag = keyof typeof LEGAL_LINK_TAGS;

/** Valeurs passées aux messages : informations de l'éditeur, `placeholder` pour celles qui manquent. */
export function legalValues(placeholder: string, info: LegalInfo = LEGAL_INFO): Record<string, string> {
  const value = (text: string) => text.trim() || placeholder;
  return {
    publisherName: value(info.publisherName),
    legalForm: value(info.legalForm),
    address: value(info.address),
    rccm: value(info.rccm),
    ninea: value(info.ninea),
    phone: value(info.phone),
    director: value(info.director),
    cdpReceipt: value(info.cdpReceipt),
    email: value(info.email),
    vat: info.vatRegime || "unknown",
  };
}

/** Champs de `LEGAL_INFO` encore vides (README, vérification avant l'ouverture). */
export function missingLegalFields(info: LegalInfo = LEGAL_INFO): string[] {
  return Object.entries(info)
    .filter(([, value]) => typeof value === "string" && !value.trim())
    .map(([key]) => key);
}

/** « 24 novembre 2026 », « 24 November 2026 »… */
export function formatLegalDate(i18n: Pick<CoreI18n, "locale">, date: string = LEGAL_INFO.updatedAt): string {
  return new Intl.DateTimeFormat(intlTag(i18n), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export type LegalBlock =
  | { kind: "paragraph"; key: string }
  | { kind: "list"; keys: string[] }
  | { kind: "plans"; key: string };

export type LegalSection = { id: string; blocks: LegalBlock[] };

/**
 * Sections d'un document, dans l'ordre des messages (`t.raw("docs.<document>.sections")`).
 * Les clés de bloc sont relatives à la section : « p1 », « l2 », « plans ».
 */
export function legalSections(raw: unknown): LegalSection[] {
  if (!raw || typeof raw !== "object") return [];
  return Object.entries(raw as Record<string, unknown>).map(([id, section]) => {
    const blocks: LegalBlock[] = [];
    for (const key of Object.keys(section && typeof section === "object" ? section : {})) {
      if (key === "title") continue;
      if (key === "plans") blocks.push({ kind: "plans", key });
      else if (/^l\d+$/.test(key)) {
        const last = blocks[blocks.length - 1];
        if (last?.kind === "list") last.keys.push(key);
        else blocks.push({ kind: "list", keys: [key] });
      } else blocks.push({ kind: "paragraph", key });
    }
    return { id, blocks };
  });
}
