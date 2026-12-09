import { sendGalleryReminders } from "@/lib/gallery-mail";

/**
 * Tâche planifiée du site (Vercel Cron, `vercel.json`, chaque matin) : e-mails « vos photos seront supprimées
 * dans 2 jours ». Protégée par `CRON_SECRET` (Vercel envoie `Authorization: Bearer <CRON_SECRET>`) : sans ce
 * secret configuré, la route refuse tout appel. Rien n'est envoyé tant que l'envoi d'e-mails n'est pas configuré.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const sent = await sendGalleryReminders();
  return Response.json({ ok: true, sent });
}
