import { createClient } from "@supabase/supabase-js";
import type { Database } from "@tournois/supabase";
import { notifyRegistrationDecisions } from "@/lib/registration-mail";
import { notifyWaitlistPromotions } from "@/lib/waitlist-mail";

/**
 * E-mails des joueurs sortis de la liste d'attente et des décisions (validation / refus d'une demande) après une
 * action faite dans l'app (POST { drawId }, en-tête
 * `Authorization: Bearer <jeton>`). Le jeton est celui de l'organisateur : la base ne renvoie les adresses
 * qu'à l'équipe d'organisation du tableau. Rien n'est envoyé tant que l'envoi d'e-mails n'est pas configuré ;
 * la réponse est toujours 202 pour une requête valide (l'app n'attend rien de plus).
 */
// Appel depuis l'app (et Expo web, autre origine) : authentifié par le jeton, sans cookie.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = (await request.json().catch(() => null)) as { drawId?: unknown } | null;
  const drawId = typeof body?.drawId === "string" && /^[0-9a-f-]{36}$/i.test(body.drawId) ? body.drawId : null;
  if (!token || !drawId) return Response.json({ ok: false }, { status: 400, headers: CORS });
  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user } = await supabase.auth.getUser(token);
  if (!user.user) return Response.json({ ok: false }, { status: 401, headers: CORS });
  const sent = (await notifyWaitlistPromotions(supabase, drawId)) + (await notifyRegistrationDecisions(supabase, drawId));
  return Response.json({ ok: true, sent }, { status: 202, headers: CORS });
}
