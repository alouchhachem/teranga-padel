/**
 * « Suggestions et problèmes » : demandes envoyées par les personnes connectées (site et app), boîte de
 * réception de l'administrateur, et modèles des e-mails (notification à l'administrateur, réponse à
 * l'auteur) dans la langue du destinataire. Fonctions pures, partagées par le site et l'app.
 *
 * La base garde les demandes (`feedback`) : chacun ne lit que les siennes ; l'administrateur lit tout.
 */
import { z } from "zod";
import type { CoreI18n } from "./i18n";
import { maxChars, minChars } from "./zod-messages";

export const FEEDBACK_KINDS = ["idea", "bug", "question"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ["new", "in_progress", "planned", "done", "rejected"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** Icône de chaque type (symbole, pas un texte). */
export const FEEDBACK_ICONS: Record<FeedbackKind, string> = { idea: "💡", bug: "🐞", question: "❓" };

export const FEEDBACK_MESSAGE_MIN = 5;
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_REPLY_MAX = 4000;
/** Capture d'écran : 5 Mo au plus, PNG, JPEG ou WebP (même limite que le bucket de stockage). */
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const FEEDBACK_SCREENSHOT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Bucket privé des captures (lecture : l'auteur et l'administrateur). */
export const FEEDBACK_BUCKET = "feedback-screenshots";

export type FeedbackPlatform = "web" | "ios" | "android";

/** Contexte technique ajouté automatiquement (rien d'autre n'est envoyé). */
export type FeedbackContext = {
  /** Écran ou adresse où l'on était */
  route: string;
  platform: FeedbackPlatform;
  /** Version de l'app (vide sur le site) */
  appVersion: string;
  locale: string;
  /** Tournoi concerné, s'il y en a un */
  tournamentId?: string | null;
  tournamentName?: string | null;
  /** Appareil (modèle du téléphone, ou navigateur) */
  device?: string;
};

export const feedbackContextSchema = z.object({
  route: z.string().max(300),
  platform: z.enum(["web", "ios", "android"]),
  appVersion: z.string().max(40),
  locale: z.string().max(10),
  tournamentId: z.uuid().nullable().optional(),
  tournamentName: z.string().max(120).nullable().optional(),
  device: z.string().max(200).optional(),
}) satisfies z.ZodType<FeedbackContext>;

export const feedbackSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  message: z.string().trim().min(FEEDBACK_MESSAGE_MIN, minChars(FEEDBACK_MESSAGE_MIN)).max(FEEDBACK_MESSAGE_MAX, maxChars(FEEDBACK_MESSAGE_MAX)),
  replyByEmail: z.boolean(),
  /** Chemin de la capture dans le bucket (`<compte>/<id>.png`), problèmes seulement */
  screenshotPath: z.string().max(200).nullable(),
  context: feedbackContextSchema,
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

export const feedbackReplySchema = z.object({
  status: z.enum(FEEDBACK_STATUSES),
  reply: z.string().trim().max(FEEDBACK_REPLY_MAX, maxChars(FEEDBACK_REPLY_MAX)),
});

/** Extension du fichier de capture selon son type ; null si le type n'est pas accepté. */
export function screenshotExtension(type: string): "png" | "jpg" | "webp" | null {
  if (type === "image/png") return "png";
  if (type === "image/jpeg" || type === "image/jpg") return "jpg";
  if (type === "image/webp") return "webp";
  return null;
}

/** Chemin de la capture : dossier du compte (règle d'accès du bucket) + nom unique. */
export function screenshotPath(userId: string, fileId: string, type: string): string | null {
  const ext = screenshotExtension(type);
  return ext ? `${userId}/${fileId}.${ext}` : null;
}

/** Erreur d'une capture choisie (clé traduisible) ; null si elle convient. */
export function screenshotError(file: { size: number; type: string }): string | null {
  if (!screenshotExtension(file.type)) return "feedback.form.screenshotType";
  if (file.size > FEEDBACK_SCREENSHOT_MAX_BYTES) return "feedback.form.screenshotTooBig";
  return null;
}

/** Titre d'une demande : première ligne du message, raccourcie. */
export function feedbackTitle(message: string, max = 80): string {
  const line = message.trim().split(/\n/)[0].trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Résumé du contexte : « app iOS 1.0.0 · /tournoi/…/planning · Open du Lac · français ». */
export function feedbackContextLine(i18n: CoreI18n, context: Partial<FeedbackContext>): string {
  const platform = context.platform ? i18n.t("feedback.platform", { platform: context.platform }) : null;
  return [
    [platform, context.appVersion].filter(Boolean).join(" "),
    context.device,
    context.route,
    context.tournamentName,
    context.locale ? i18n.t("feedback.language", { locale: context.locale }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Lit un contexte enregistré (jsonb) sans lever d'erreur. */
export function parseFeedbackContext(value: unknown): Partial<FeedbackContext> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" ? x : undefined);
  const platform = s(v.platform);
  return {
    route: s(v.route),
    platform: platform === "web" || platform === "ios" || platform === "android" ? platform : undefined,
    appVersion: s(v.appVersion),
    locale: s(v.locale),
    tournamentId: s(v.tournamentId) ?? null,
    tournamentName: s(v.tournamentName) ?? null,
    device: s(v.device),
  };
}

/* ---------- E-mails ---------- */

export type EmailContent = { subject: string; text: string; html: string };

export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Mise en page HTML commune des e-mails (paragraphes, citations, bouton). `footerHtml` : bloc déjà échappé ajouté
 * en bas (ligne « Avec le soutien de … » des sponsors, `sponsorsEmailFooter`).
 */
export function emailLayout(
  paragraphs: ({ text: string; quote?: boolean } | { html: string })[],
  link: { href: string; label: string } | null,
  footerHtml = "",
): string {
  const body = paragraphs
    .map((p) =>
      "html" in p
        ? p.html
        : p.quote
        ? `<blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid #0F6B3A;background:#F4F1E8;white-space:pre-wrap">${escapeHtml(p.text)}</blockquote>`
        : `<p style="margin:0 0 12px;white-space:pre-wrap">${escapeHtml(p.text)}</p>`,
    )
    .join("");
  const button = link
    ? `<p style="margin:20px 0"><a href="${escapeHtml(link.href)}" style="display:inline-block;padding:12px 20px;border-radius:24px;background:#0F6B3A;color:#F4F1E8;text-decoration:none;font-weight:600">${escapeHtml(link.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#FFFFFF;color:#0B2423;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5"><div style="max-width:560px;margin:0 auto"><p style="font-weight:700;font-size:18px;margin:0 0 16px">Teranga Padel</p>${body}${button}${footerHtml}</div></body></html>`;
}

/**
 * E-mail à l'administrateur : nouvelle demande (type, auteur, message, contexte, lien vers la boîte de
 * réception). Dans la langue de l'administrateur.
 */
export function feedbackAdminEmail(
  i18n: CoreI18n,
  data: { kind: FeedbackKind; message: string; author: string; authorEmail: string; replyByEmail: boolean; context: Partial<FeedbackContext>; inboxUrl: string },
): EmailContent {
  const t = i18n.t;
  const kind = `${FEEDBACK_ICONS[data.kind]} ${t("feedback.kinds.label", { kind: data.kind })}`;
  const subject = t("emails.feedback.adminSubject", { kind, title: feedbackTitle(data.message, 60) });
  const intro = t("emails.feedback.adminIntro", { kind, author: data.author, email: data.authorEmail });
  const reply = t(data.replyByEmail ? "emails.feedback.adminWantsReply" : "emails.feedback.adminNoReply");
  const context = t("emails.feedback.context", { context: feedbackContextLine(i18n, data.context) });
  const open = t("emails.feedback.openInbox");
  return {
    subject,
    text: [intro, "", data.message, "", reply, context, "", `${open} : ${data.inboxUrl}`].join("\n"),
    html: emailLayout([{ text: intro }, { text: data.message, quote: true }, { text: reply }, { text: context }], { href: data.inboxUrl, label: open }),
  };
}

/** E-mail à l'auteur : réponse de l'équipe Teranga Padel, avec son message et le statut. Dans la langue de l'auteur. */
export function feedbackReplyEmail(
  i18n: CoreI18n,
  data: { name: string; message: string; reply: string; status: FeedbackStatus; requestsUrl: string },
): EmailContent {
  const t = i18n.t;
  const subject = t("emails.feedback.replySubject", { title: feedbackTitle(data.message, 60) });
  const hello = t("emails.feedback.hello", { name: data.name });
  const intro = t("emails.feedback.replyIntro");
  const status = t("emails.feedback.status", { status: t("feedback.status", { status: data.status }) });
  const yourMessage = t("emails.feedback.yourMessage");
  const open = t("emails.feedback.openRequests");
  const signature = t("emails.feedback.signature");
  return {
    subject,
    text: [hello, "", intro, "", data.reply, "", status, "", yourMessage, data.message, "", `${open} : ${data.requestsUrl}`, "", signature].join("\n"),
    html: emailLayout(
      [{ text: hello }, { text: intro }, { text: data.reply, quote: true }, { text: status }, { text: yourMessage }, { text: data.message, quote: true }, { text: signature }],
      { href: data.requestsUrl, label: open },
    ),
  };
}
