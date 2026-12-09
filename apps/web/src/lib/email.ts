import "server-only";
import type { EmailContent } from "@tournois/core";

/*
 * Envoi d'e-mails transactionnels (suggestions et problèmes) par l'API Resend.
 *
 * DÉSACTIVÉ tant qu'aucune configuration n'existe : sans `RESEND_API_KEY`, rien n'est envoyé, un message
 * est écrit dans le journal du serveur et l'utilisateur ne voit aucune erreur. Variables (serveur seulement,
 * jamais NEXT_PUBLIC_) : RESEND_API_KEY, EMAIL_FROM (« Teranga Padel <bonjour@tournaone.com> », domaine vérifié
 * chez Resend). Voir le README, « Suggestions et problèmes ».
 */

export type EmailResult = { sent: true } | { sent: false; reason: "disabled" | "failed" };

export function emailEnabled(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;
}

export async function sendEmail(to: string | string[], content: EmailContent): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (!recipients.length) return { sent: false, reason: "failed" };
  if (!key || !from) {
    console.info(`[e-mail] envoi désactivé (RESEND_API_KEY ou EMAIL_FROM absente) : « ${content.subject} » non envoyé à ${recipients.length} destinataire(s).`);
    return { sent: false, reason: "disabled" };
  }
  try {
    // RESEND_API_URL : seulement pour les essais en local (faux serveur qui garde les e-mails), jamais en production.
    const response = await fetch(`${process.env.RESEND_API_URL || "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: recipients, subject: content.subject, html: content.html, text: content.text }),
    });
    if (!response.ok) {
      console.error(`[e-mail] échec de l'envoi (${response.status}) : ${(await response.text()).slice(0, 300)}`);
      return { sent: false, reason: "failed" };
    }
    return { sent: true };
  } catch (error) {
    console.error("[e-mail] échec de l'envoi :", error);
    return { sent: false, reason: "failed" };
  }
}
