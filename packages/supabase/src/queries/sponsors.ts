import {
  MEDIA_BUCKET,
  SPONSOR_LOGO_MAX_BYTES,
  isMediaPath,
  isMediaType,
  mediaPath,
  parseDisplaySettings,
  parseSponsorDisplay,
  parseSponsors,
  type EmailSponsor,
  type MediaType,
  type Sponsor,
  type SponsorDisplay,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Sponsors du tournoi : lignes `tournament_sponsors` (écrites par des fonctions SQL, organisateur et
 * co-organisateurs), logos dans le bucket public `tournament-media` (`<tournoi>/sponsor-<version>.png`).
 * Ordre d'un envoi de logo : dépôt du nouveau fichier → enregistrement → suppression de l'ancien ; un fichier
 * déposé mais non enregistré est retiré aussitôt (sinon la tâche de nuit le retire après un jour).
 */

const SPONSOR_COLUMNS = "id, name, url, logo_path, logo_width, logo_height, position, is_main";

/** Sponsors des e-mails (`take_notification_emails`, `take_gallery_reminders`) : nom et adresse publique du logo. */
export function emailSponsors(supabase: TypedSupabaseClient, raw: unknown): EmailSponsor[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is { name: string; logo?: string | null } => !!s && typeof s === "object" && typeof (s as { name?: unknown }).name === "string")
    .map((s) => ({
      name: s.name,
      logoUrl: typeof s.logo === "string" && isMediaPath(s.logo, undefined, "sponsor") ? supabase.storage.from(MEDIA_BUCKET).getPublicUrl(s.logo).data.publicUrl : null,
    }));
}

/** Sponsors prêts à afficher (adresses publiques des logos), dans l'ordre choisi. */
export function sponsorsFromRows(supabase: TypedSupabaseClient, rows: unknown): Sponsor[] {
  return parseSponsors(rows, (path) => supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl);
}

export type SponsorCourt = { id: string; name: string; sponsorId: string | null };

export type SponsorSettings = {
  sponsors: Sponsor[];
  display: SponsorDisplay;
  /** Écran « Partenaires » de la rotation (réglages de l'affichage) */
  partnersScreen: boolean;
  /** Terrains (nom donné par l'organisateur) et leur sponsor */
  courts: SponsorCourt[];
};

/** Réglages « Sponsors » d'un tournoi (membres de l'équipe d'organisation). */
export async function getSponsorSettings(supabase: TypedSupabaseClient, tournamentId: string): Promise<SponsorSettings> {
  const { data, error } = await supabase
    .from("tournaments")
    .select(`sponsor_display, display_settings, courts(id, name, position, sponsor_id), tournament_sponsors(${SPONSOR_COLUMNS})`)
    .eq("id", tournamentId)
    .maybeSingle();
  if (error) throw toDataError(error);
  if (!data) throw new DataError("not_found", "errors.data.tournamentNotFound");
  return {
    sponsors: sponsorsFromRows(supabase, data.tournament_sponsors),
    display: parseSponsorDisplay(data.sponsor_display),
    partnersScreen: parseDisplaySettings(data.display_settings).screens.partners,
    courts: [...data.courts].sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name, sponsorId: c.sponsor_id })),
  };
}

async function removeFiles(supabase: TypedSupabaseClient, paths: string[]): Promise<void> {
  if (!paths.length) return;
  await supabase.storage.from(MEDIA_BUCKET).remove(paths);
}

/** Logo préparé sur l'appareil (réduit, PNG) : fichier (site) ou ArrayBuffer (app). */
export type SponsorLogoFile = { body: Blob | ArrayBuffer; type: MediaType; width: number; height: number };

async function uploadLogo(supabase: TypedSupabaseClient, tournamentId: string, logo: SponsorLogoFile): Promise<string> {
  const bytes = logo.body instanceof ArrayBuffer ? logo.body.byteLength : logo.body.size;
  if (!isMediaType(logo.type)) throw new DataError("invalid", "tournamentMedia.errors.type");
  if (bytes > SPONSOR_LOGO_MAX_BYTES) throw new DataError("invalid", "sponsors.errors.logoTooBig");
  const path = mediaPath(tournamentId, "sponsor", logo.type);
  try {
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, logo.body, { contentType: logo.type, upsert: false, cacheControl: "31536000" });
    if (error) throw new DataError("unknown", "tournamentMedia.errors.uploadFailed");
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw toDataError(error);
  }
  return path;
}

async function setLogo(supabase: TypedSupabaseClient, sponsorId: string, path: string | null, size?: { width: number; height: number }): Promise<string | null> {
  const { data, error } = await supabase.rpc("set_sponsor_logo", {
    p_sponsor_id: sponsorId,
    p_path: path as string,
    p_width: size?.width,
    p_height: size?.height,
  });
  if (error) throw toDataError(error);
  return (data as string | null) ?? null;
}

/**
 * Ajoute (sponsorId null) ou modifie un sponsor : nom, lien (déjà vérifié par `sponsorFormSchema`) et, si
 * besoin, logo (`logo` : nouveau fichier ; `"remove"` : retirer ; absent : inchangé). Renvoie son id.
 */
export async function saveSponsor(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  sponsorId: string | null,
  values: { name: string; url: string | null },
  logo?: SponsorLogoFile | "remove",
): Promise<string> {
  // Le fichier d'abord : un échec d'envoi ne crée pas de sponsor à moitié.
  const path = logo && logo !== "remove" ? await uploadLogo(supabase, tournamentId, logo) : null;
  let id: string;
  try {
    const { data, error } = await supabase.rpc("save_sponsor", {
      p_tournament_id: tournamentId,
      p_sponsor_id: sponsorId as string,
      p_name: values.name,
      p_url: (values.url ?? null) as string,
    });
    if (error) throw toDataError(error);
    id = data as string;
  } catch (error) {
    if (path) await removeFiles(supabase, [path]).catch(() => {});
    throw error;
  }
  if (logo) {
    let previous: string | null;
    try {
      previous = await setLogo(supabase, id, path, logo === "remove" ? undefined : { width: logo.width, height: logo.height });
    } catch (error) {
      if (path) await removeFiles(supabase, [path]).catch(() => {});
      throw error;
    }
    if (previous && isMediaPath(previous, tournamentId, "sponsor")) await removeFiles(supabase, [previous]).catch(() => {});
  }
  return id;
}

/** Retire un sponsor (ses terrains redeviennent sans sponsor) puis son logo. */
export async function deleteSponsor(supabase: TypedSupabaseClient, tournamentId: string, sponsorId: string): Promise<void> {
  const { data, error } = await supabase.rpc("delete_sponsor", { p_sponsor_id: sponsorId });
  if (error) throw toDataError(error);
  const path = data as string | null;
  if (path && isMediaPath(path, tournamentId, "sponsor")) await removeFiles(supabase, [path]).catch(() => {});
}

/** Nouvel ordre (tous les sponsors du tournoi). */
export async function reorderSponsors(supabase: TypedSupabaseClient, tournamentId: string, ids: string[]): Promise<void> {
  const { error } = await supabase.rpc("reorder_sponsors", { p_tournament_id: tournamentId, p_ids: ids });
  if (error) throw toDataError(error);
}

/** Sponsor principal (« Présenté par ») ; null le retire. */
export async function setMainSponsor(supabase: TypedSupabaseClient, tournamentId: string, sponsorId: string | null): Promise<void> {
  const { error } = await supabase.rpc("set_main_sponsor", { p_tournament_id: tournamentId, p_sponsor_id: sponsorId as string });
  if (error) throw toDataError(error);
}

/** Sponsor d'un terrain (null : aucun). */
export async function setCourtSponsor(supabase: TypedSupabaseClient, courtId: string, sponsorId: string | null): Promise<void> {
  const { error } = await supabase.rpc("set_court_sponsor", { p_court_id: courtId, p_sponsor_id: sponsorId as string });
  if (error) throw toDataError(error);
}

/** « Où les afficher » : options et écran « Partenaires » de la rotation. */
export async function saveSponsorDisplay(supabase: TypedSupabaseClient, tournamentId: string, display: SponsorDisplay, partnersScreen: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_sponsor_display", {
    p_tournament_id: tournamentId,
    p_display: display as unknown as Json,
    p_partners_screen: partnersScreen,
  });
  if (error) throw toDataError(error);
}

/**
 * Duplication : la base a recopié les sponsors (sans logo) ; recopie chaque logo dans le dossier de la copie
 * (API Storage) puis l'enregistre. Les sponsors se correspondent par leur place. Un échec laisse le sponsor sans
 * logo (jamais de référence vers un fichier d'un autre tournoi).
 */
export async function copyTournamentSponsors(supabase: TypedSupabaseClient, sourceId: string, targetId: string): Promise<void> {
  const read = async (id: string) => {
    const { data, error } = await supabase.from("tournament_sponsors").select(SPONSOR_COLUMNS).eq("tournament_id", id).order("position");
    if (error) throw toDataError(error);
    return data ?? [];
  };
  const [source, target] = await Promise.all([read(sourceId), read(targetId)]);
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  await Promise.all(
    source.map(async (s, i) => {
      const t = target[i];
      if (!t || t.name !== s.name || !s.logo_path || !s.logo_width || !s.logo_height || !isMediaPath(s.logo_path, sourceId, "sponsor")) return;
      const ext = s.logo_path.split(".").pop();
      const type = ({ png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const)[ext as "png" | "jpg" | "webp"];
      if (!type) return;
      const to = mediaPath(targetId, "sponsor", type);
      const copied = await bucket.copy(s.logo_path, to);
      if (copied.error) return;
      await setLogo(supabase, t.id, to, { width: s.logo_width, height: s.logo_height }).catch(() => removeFiles(supabase, [to]).catch(() => {}));
    }),
  );
}
