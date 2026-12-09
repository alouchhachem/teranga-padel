import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@tournois/supabase";

/** Client Supabase pour les Client Components. */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
