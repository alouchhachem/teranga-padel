import type { TypedSupabaseClient } from "../client";

/**
 * Les requêtes reçoivent le client en paramètre : le même code
 * tourne dans un Server Component Next.js et dans l'app Expo.
 */
export async function getMyProfile(supabase: TypedSupabaseClient) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (error) throw error;
  return data;
}
