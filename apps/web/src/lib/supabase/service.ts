import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@tournois/supabase";

/**
 * Client « service » (clé secrète, serveur seulement) : lit les adresses des administrateurs pour l'e-mail
 * de notification (`feedback_notification`, réservé à ce rôle). Null tant que `SUPABASE_SERVICE_ROLE_KEY`
 * n'est pas configurée : la notification est alors simplement journalisée.
 */
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
