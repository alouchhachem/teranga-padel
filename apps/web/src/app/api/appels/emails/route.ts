import { sendNotificationEmails } from "@/lib/calls-mail";

/**
 * E-mails de secours des appels et des annonces, demandés par la base (pg_net) : POST { secrets: uuid[] }.
 * Chaque jeton, aléatoire et à usage unique (une heure), ne sert qu'à envoyer UN e-mail déjà préparé par la base :
 * un jeton inconnu, déjà utilisé ou expiré ne donne rien. Aucune adresse ni aucun texte ne circule dans la requête.
 * Réponse : nombres d'e-mails envoyés / non configurés / en échec (lus par personne, utiles au journal de pg_net).
 */
const SECRET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { secrets?: unknown } | null;
  const secrets = Array.isArray(body?.secrets) ? body.secrets.filter((s): s is string => typeof s === "string" && SECRET.test(s)) : [];
  if (!secrets.length || secrets.length > 500) return Response.json({ ok: false }, { status: 400 });
  const counts = await sendNotificationEmails([...new Set(secrets)]);
  return Response.json({ ok: true, ...counts });
}
