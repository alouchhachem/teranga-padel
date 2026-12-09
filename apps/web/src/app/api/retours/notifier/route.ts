import { createClient } from "@supabase/supabase-js";
import type { Database } from "@tournois/supabase";
import { notifyNewFeedback } from "@/lib/feedback-mail";

/**
 * Notification d'une demande envoyée depuis l'app (POST { id }, en-tête `Authorization: Bearer <jeton>`) :
 * la demande doit appartenir au compte du jeton. L'e-mail ne part qu'une fois et seulement si l'envoi
 * est configuré ; la réponse est toujours 202 pour une demande valide (l'app n'attend rien de plus).
 */
// Appel depuis l'app (et Expo web, autre origine) : authentifié par le jeton, sans cookie.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : null;
  if (!token || !id) return Response.json({ ok: false }, { status: 400, headers: CORS });
  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user } = await supabase.auth.getUser(token);
  if (!user.user) return Response.json({ ok: false }, { status: 401, headers: CORS });
  // RLS : la demande n'est lisible que par son auteur (et l'administrateur).
  const { data } = await supabase.from("feedback").select("id").eq("id", id).eq("user_id", user.user.id).maybeSingle();
  if (!data) return Response.json({ ok: false }, { status: 404, headers: CORS });
  const result = await notifyNewFeedback(id);
  return Response.json({ ok: true, sent: result.sent }, { status: 202, headers: CORS });
}
