import { createClient } from "@supabase/supabase-js";
import { getDataErrorMessage, type Database } from "@tournois/supabase";
import { deleteAccountAndNotify } from "@/lib/account-deletion";

/**
 * Suppression du compte demandée par l'app (POST { transfers }, en-tête `Authorization: Bearer <jeton>`) : même
 * traitement que le formulaire du site, avec le client Supabase DE LA PERSONNE (jamais la clé « service »), puis
 * e-mail de confirmation si l'envoi est configuré. L'app se rabat sur la suppression directe si cette route ne
 * répond pas (site injoignable) : le compte est supprimé, sans e-mail.
 */
// Appel depuis l'app (et Expo web, autre origine) : authentifié par le jeton, sans cookie.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = (await request.json().catch(() => null)) as { transfers?: unknown } | null;
  if (!token || !body) return Response.json({ ok: false }, { status: 400, headers: CORS });
  const raw = body.transfers && typeof body.transfers === "object" && !Array.isArray(body.transfers) ? body.transfers : {};
  const transfers = Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string"));
  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await supabase.auth.getUser(token);
  if (!data.user) return Response.json({ ok: false }, { status: 401, headers: CORS });
  try {
    const outcome = await deleteAccountAndNotify(supabase, transfers, token);
    return Response.json({ ok: true, ...outcome }, { headers: CORS });
  } catch (error) {
    return Response.json({ ok: false, error: getDataErrorMessage(error) }, { status: 400, headers: CORS });
  }
}
