"use server";

import { refresh } from "next/cache";
import { feedbackReplySchema, feedbackSchema, validateFields, type FeedbackStatus } from "@tournois/core";
import { submitFeedback, toDataError, updateFeedback, type AdminFeedbackItem } from "@tournois/supabase";
import { DEMO_SESSION_ENABLED } from "@/lib/auth";
import { notifyNewFeedback, sendFeedbackReply } from "@/lib/feedback-mail";
import { createClient } from "@/lib/supabase/server";

/*
 * « Suggestions et problèmes » : envoi d'une demande (compte connecté ; la capture d'écran est déjà déposée
 * par le navigateur dans le dossier du compte) et réponse de l'administrateur. La base vérifie les droits ;
 * les e-mails partent seulement si l'envoi est configuré (lib/email.ts), sans jamais bloquer l'utilisateur.
 */

type Result<T> = { ok: true; data: T } | { ok: false; error?: string; fieldErrors?: Record<string, string> };

async function signedInClient() {
  const supabase = await createClient();
  // Mode démo (next dev seulement) : session factice, données servies par la base de développement.
  if (DEMO_SESSION_ENABLED) return supabase;
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  return data?.claims ? supabase : null;
}

export async function submitFeedbackAction(values: unknown): Promise<Result<string>> {
  const parsed = validateFields(feedbackSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "errors.data.sessionExpired" };
  let id: string;
  try {
    id = await submitFeedback(supabase, parsed.data);
  } catch (error) {
    return { ok: false, error: toDataError(error).message };
  }
  await notifyNewFeedback(id);
  refresh();
  return { ok: true, data: id };
}

export async function updateFeedbackAction(
  id: string,
  values: { status: FeedbackStatus; reply: string },
  previousReply: string | null,
): Promise<Result<{ item: AdminFeedbackItem; email: "sent" | "skipped" | "none" }>> {
  const parsed = validateFields(feedbackReplySchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "errors.data.sessionExpired" };
  let item: AdminFeedbackItem;
  try {
    item = await updateFeedback(supabase, id, parsed.data);
  } catch (error) {
    return { ok: false, error: toDataError(error).message };
  }
  // Nouvelle réponse, et l'auteur accepte d'être contacté : e-mail (si l'envoi est configuré).
  let email: "sent" | "skipped" | "none" = "none";
  if (item.reply && item.reply !== (previousReply ?? "") && item.replyByEmail) {
    email = (await sendFeedbackReply(item)).sent ? "sent" : "skipped";
  }
  refresh();
  return { ok: true, data: { item, email } };
}
