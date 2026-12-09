import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { feedbackScreenshotUrl, isAppAdmin, listAllFeedback } from "@tournois/supabase";
import { FeedbackInbox } from "@/components/feedback/feedback-inbox";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { requireUser } from "@/lib/auth";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("space");
  return { title: t("adminInbox"), robots: { index: false, follow: false } };
}

/**
 * Boîte de réception des « Suggestions et problèmes » (maquette Retours-Admin). Réservée aux
 * administrateurs de Teranga Padel (table `app_admins`, modifiable seulement en SQL) : 404 pour tous les autres.
 */
export default function AdminFeedbackPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-[600px]" />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requireUser();
  const supabase = await createClient();
  if (!(await isAppAdmin(supabase))) notFound();
  const errorText = await getErrorText();
  let items: Awaited<ReturnType<typeof listAllFeedback>>;
  try {
    items = await listAllFeedback(supabase);
  } catch (e) {
    return (
      <div className="p-6">
        <LoadError message={errorText(e instanceof Error ? e.message : "errors.data.loadFailed")} />
      </div>
    );
  }
  // Captures : liens temporaires (10 min), lisibles grâce à la règle « administrateur » du bucket privé.
  const shots = Object.fromEntries(
    await Promise.all(items.filter((f) => f.screenshotPath).map(async (f) => [f.id, await feedbackScreenshotUrl(supabase, f.screenshotPath!)] as const)),
  );
  return <FeedbackInbox initial={items} screenshots={shots} />;
}
