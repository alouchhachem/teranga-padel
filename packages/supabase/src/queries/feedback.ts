import {
  FEEDBACK_BUCKET,
  feedbackReplySchema,
  feedbackSchema,
  parseFeedbackContext,
  type FeedbackContext,
  type FeedbackInput,
  type FeedbackKind,
  type FeedbackStatus,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * « Suggestions et problèmes » : envoi (`submit_feedback`, compte connecté), capture d'écran dans le bucket
 * privé `feedback-screenshots` (dossier du compte), « Mes demandes » (RLS : ses lignes), boîte de réception
 * et réponse de l'administrateur (`admin_list_feedback`, `admin_update_feedback`).
 */

export type FeedbackItem = {
  id: string;
  kind: FeedbackKind;
  message: string;
  screenshotPath: string | null;
  replyByEmail: boolean;
  context: Partial<FeedbackContext>;
  status: FeedbackStatus;
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
};

/** Demande vue par l'administrateur : avec le nom, l'e-mail et la langue de l'auteur. */
export type AdminFeedbackItem = FeedbackItem & { userId: string | null; authorName: string; authorEmail: string; authorLocale: string };

type Row = {
  id: string;
  kind: FeedbackKind;
  message: string;
  screenshot_path: string | null;
  reply_by_email: boolean;
  context: Json;
  status: FeedbackStatus;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
};

function fromRow(r: Row): FeedbackItem {
  return {
    id: r.id,
    kind: r.kind,
    message: r.message,
    screenshotPath: r.screenshot_path,
    replyByEmail: r.reply_by_email,
    context: parseFeedbackContext(r.context),
    status: r.status,
    reply: r.reply,
    repliedAt: r.replied_at,
    createdAt: r.created_at,
  };
}

function fromAdminRow(r: Row & { user_id: string | null; author_name: string | null; author_email: string | null; author_locale: string | null }): AdminFeedbackItem {
  return { ...fromRow(r), userId: r.user_id, authorName: r.author_name ?? "", authorEmail: r.author_email ?? "", authorLocale: r.author_locale ?? "fr" };
}

/** L'utilisateur connecté est administrateur de Teranga Padel (boîte de réception). */
export async function isAppAdmin(supabase: TypedSupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_app_admin");
  if (error) return false;
  return data === true;
}

/**
 * Dépose une capture d'écran dans le dossier du compte (bucket privé). `body` : fichier (site) ou
 * ArrayBuffer (app). Renvoie le chemin à joindre à la demande.
 */
export async function uploadFeedbackScreenshot(
  supabase: TypedSupabaseClient,
  path: string,
  body: Blob | ArrayBuffer,
  contentType: string,
): Promise<string> {
  try {
    const { error } = await supabase.storage.from(FEEDBACK_BUCKET).upload(path, body, { contentType, upsert: false });
    if (error) throw new DataError("unknown", "feedback.form.screenshotFailed");
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw toDataError(error);
  }
  return path;
}

/** Retire une capture déposée (envoi abandonné). */
export async function removeFeedbackScreenshot(supabase: TypedSupabaseClient, path: string): Promise<void> {
  await supabase.storage.from(FEEDBACK_BUCKET).remove([path]).catch(() => {});
}

/** Lien temporaire (10 min) vers une capture : l'auteur ou l'administrateur. */
export async function feedbackScreenshotUrl(supabase: TypedSupabaseClient, path: string): Promise<string | null> {
  try {
    const { data } = await supabase.storage.from(FEEDBACK_BUCKET).createSignedUrl(path, 600);
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

/** Envoie une demande (compte connecté) ; renvoie son id. */
export async function submitFeedback(supabase: TypedSupabaseClient, input: FeedbackInput): Promise<string> {
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const v = parsed.data;
  const { data, error } = await supabase.rpc("submit_feedback", {
    p_kind: v.kind,
    p_message: v.message,
    p_screenshot_path: (v.kind === "bug" ? v.screenshotPath : null) as string,
    p_reply_by_email: v.replyByEmail,
    p_context: v.context as unknown as Json,
  });
  if (error) throw toDataError(error);
  return String(data);
}

const COLUMNS = "id, kind, message, screenshot_path, reply_by_email, context, status, reply, replied_at, created_at";

/** « Mes demandes » : ses demandes, les plus récentes d'abord, avec statut et réponse. */
export async function listMyFeedback(supabase: TypedSupabaseClient, userId: string): Promise<FeedbackItem[]> {
  const { data, error } = await supabase.from("feedback").select(COLUMNS).eq("user_id", userId).order("created_at", { ascending: false });
  if (error) throw toDataError(error);
  return (data as Row[]).map(fromRow);
}

/** Boîte de réception (administrateur ; refusé sinon). */
export async function listAllFeedback(supabase: TypedSupabaseClient): Promise<AdminFeedbackItem[]> {
  const { data, error } = await supabase.rpc("admin_list_feedback");
  if (error) throw toDataError(error);
  return ((data ?? []) as unknown as Parameters<typeof fromAdminRow>[0][]).map(fromAdminRow);
}

/** Statut et réponse d'une demande (administrateur). Renvoie la demande à jour. */
export async function updateFeedback(
  supabase: TypedSupabaseClient,
  id: string,
  values: { status: FeedbackStatus; reply: string },
): Promise<AdminFeedbackItem> {
  const parsed = feedbackReplySchema.safeParse(values);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const { data, error } = await supabase.rpc("admin_update_feedback", { p_id: id, p_status: parsed.data.status, p_reply: parsed.data.reply });
  if (error) throw toDataError(error);
  return fromAdminRow(data as unknown as Parameters<typeof fromAdminRow>[0]);
}

/** Données de l'e-mail à l'administrateur (client « service » du serveur) ; null si déjà notifiée. */
export async function takeFeedbackNotification(
  supabase: TypedSupabaseClient,
  id: string,
): Promise<(AdminFeedbackItem & { admins: { email: string; locale: string }[] }) | null> {
  const { data, error } = await supabase.rpc("feedback_notification", { p_id: id });
  if (error) throw toDataError(error);
  if (!data) return null;
  const raw = data as unknown as Parameters<typeof fromAdminRow>[0] & { admins?: { email: string; locale: string }[] };
  return { ...fromAdminRow(raw), admins: raw.admins ?? [] };
}
