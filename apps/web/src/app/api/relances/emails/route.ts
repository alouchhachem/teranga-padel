import { sendPaymentReminderEmails } from "@/lib/payment-reminders-mail";

/**
 * E-mails des relances de paiement, demandés par la base (pg_net) : POST { secrets: uuid[] }. Chaque jeton, aléatoire
 * et à usage unique (une heure), ne sert qu'à envoyer UN e-mail de relance déjà préparé par la base : un jeton
 * inconnu, déjà utilisé, expiré ou d'un appel ne donne rien. Aucune adresse ni aucun texte ne circule dans la requête.
 * Tant que cette route n'est pas déployée, la base reçoit une erreur et marque les e-mails « le service d'e-mail n'a
 * pas répondu » (`process_notifications`).
 */
const SECRET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { secrets?: unknown } | null;
  const secrets = Array.isArray(body?.secrets) ? body.secrets.filter((s): s is string => typeof s === "string" && SECRET.test(s)) : [];
  if (!secrets.length || secrets.length > 500) return Response.json({ ok: false }, { status: 400 });
  const counts = await sendPaymentReminderEmails([...new Set(secrets)]);
  return Response.json({ ok: true, ...counts });
}
