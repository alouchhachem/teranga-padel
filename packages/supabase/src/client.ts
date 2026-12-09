import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/** Client typé. Chaque app crée le sien (cookies côté web, stockage local côté mobile). */
export type TypedSupabaseClient = SupabaseClient<Database>;

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
