import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAccountDeletionSummary, type AccountDeletionSummary } from "@tournois/supabase";
import { DeleteAccountForm } from "@/components/account/delete-account-form";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { requireUser } from "@/lib/auth";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("account.delete");
  return { title: t("metaTitle") };
}

/**
 * Supprimer mon compte : ce qui sera supprimé et ce qui reste, tournois possédés (transfert à un co-organisateur
 * avec compte, ou suppression), mot de confirmation, bouton rouge.
 */
export default function DeleteAccountPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-64" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  const [user, t, errorText] = await Promise.all([requireUser(), getTranslations("account.delete"), getErrorText()]);
  let summary: AccountDeletionSummary | null = null;
  let error: string | null = null;
  try {
    summary = await getAccountDeletionSummary(await createClient());
  } catch (e) {
    error = e instanceof Error ? e.message : "errors.data.loadFailed";
  }
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href="/mon-espace/compte" kicker={t("kicker")} title={t("title")} />
      {!summary ? (
        <LoadError message={errorText(error ?? "errors.data.loadFailed")} />
      ) : summary.anonymous || user.anonymous ? (
        <p role="alert" className="rounded-[14px] bg-glow px-3.5 py-3 text-sm">
          {t("anonymous")}
        </p>
      ) : (
        <DeleteAccountForm email={user.email} summary={summary} />
      )}
    </div>
  );
}
