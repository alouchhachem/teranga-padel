// Edge Function « gallery-cleanup » : suppression des fichiers Storage devenus « sans ligne ».
//
// Appelée chaque nuit par la base (pg_cron → `public.gallery_nightly()` → pg_net), avec l'en-tête
// `x-cleanup-secret` (secret généré en base, `private.gallery_cleanup`). La fonction ne connaît pas le secret :
// elle le transmet à `gallery_cleanup_files`, qui le vérifie, supprime les lignes expirées de la galerie et
// renvoie les fichiers sans ligne de trois buckets :
//   files       → `tournament-photos`    : photos de la galerie (expirées, retirées, tournoi ou compte supprimé) ;
//   media       → `tournament-media`     : logo et affiche d'un tournoi supprimé (compte supprimé, SQL) ;
//   screenshots → `feedback-screenshots` : captures sans suggestion (compte supprimé, formulaire abandonné).
// Elle les retire ensuite par l'API Storage (le SQL ne peut pas supprimer de fichier). Clé « service role » :
// fournie par la plateforme (SUPABASE_SERVICE_ROLE_KEY), jamais écrite ni journalisée. Déployée sans
// vérification de JWT (`verify_jwt = false`) : le secret protège l'appel, et un appel abusif ne pourrait de toute
// façon supprimer que des fichiers déjà sans ligne.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const BUCKETS = { files: "tournament-photos", media: "tournament-media", screenshots: "feedback-screenshots" } as const;
const PAGE = 500;

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { error: "method" });
  const secret = request.headers.get("x-cleanup-secret") ?? "";
  if (secret.length < 32) return json(401, { error: "secret" });

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "config" });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  let purged = 0;
  const removed = { files: 0, media: 0, screenshots: 0 };
  for (let round = 0; round < 20; round++) {
    const { data, error } = await supabase.rpc("gallery_cleanup_files", { p_secret: secret, p_limit: PAGE });
    if (error) {
      // Mauvais secret (42501) ou erreur de la base : le message ne contient jamais le secret.
      console.error(`nettoyage : refusé ou impossible (${error.code ?? "?"})`);
      return json(error.code === "42501" ? 401 : 500, { error: "cleanup" });
    }
    const result = data as { purged: number } & Partial<Record<keyof typeof BUCKETS, string[]>>;
    purged += Number(result.purged ?? 0);
    let full = false;
    for (const kind of Object.keys(BUCKETS) as (keyof typeof BUCKETS)[]) {
      const files = result[kind] ?? [];
      if (files.length >= PAGE) full = true;
      for (let i = 0; i < files.length; i += 100) {
        const { error: storageError } = await supabase.storage.from(BUCKETS[kind]).remove(files.slice(i, i + 100));
        if (storageError) {
          console.error(`nettoyage : retrait des fichiers de ${BUCKETS[kind]} impossible (${storageError.message})`);
          return json(500, { error: "storage", purged, removed: removed.files, removedMedia: removed.media, removedScreenshots: removed.screenshots });
        }
        removed[kind] += Math.min(100, files.length - i);
      }
    }
    if (!full) break;
  }
  console.log(
    `nettoyage : ${purged} photo(s) supprimée(s) en base ; fichiers retirés : ${removed.files} photo(s), ` +
      `${removed.media} logo(s) / affiche(s), ${removed.screenshots} capture(s)`,
  );
  return json(200, { purged, removed: removed.files, removedMedia: removed.media, removedScreenshots: removed.screenshots });
});
