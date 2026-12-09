import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { MyRegistrations } from "@/components/registration/my-registrations";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadMyRegistrations } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("waitlist.mine");
  return { title: t("title") };
}

/** « Mes demandes d'inscription » : toutes les inscriptions du compte (liste d'attente comprise). */
export default function MyRegistrationsPage() {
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
  const [result, errorText, t, back] = await Promise.all([loadMyRegistrations(), getErrorText(), getTranslations("waitlist.mine"), getTranslations("playerMatches")]);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href="/mon-espace" label={back("back")} title={t("title")} />
      <p className="-mt-1 text-sm text-muted">{t("hint")}</p>
      {result.error || !result.data ? <LoadError message={errorText(result.error ?? "errors.data.unknown")} /> : <MyRegistrations registrations={result.data} />}
    </div>
  );
}
