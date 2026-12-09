import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getNotificationPrefs, myPushDevices } from "@tournois/supabase";
import { NotificationPrefsForm } from "@/components/calls/notification-prefs";
import { ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("calls.prefs");
  return { title: t("metaTitle") };
}

/** Préférences de notification du joueur (appels de ses matchs, annonces) : notifications de l'app, e-mail de secours. */
export default function NotificationsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  const user = await requireUser();
  const supabase = await createClient();
  const [t, prefs, devices] = await Promise.all([
    getTranslations("calls.prefs"),
    getNotificationPrefs(supabase, user.id).catch(() => ({ push: true, email: true })),
    myPushDevices(supabase).catch(() => 0),
  ]);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href="/mon-espace" label={t("back")} title={t("title")} />
      <p className="-mt-1 text-sm text-muted">{t("intro")}</p>
      <NotificationPrefsForm userId={user.id} initial={prefs} devices={devices} />
    </div>
  );
}
