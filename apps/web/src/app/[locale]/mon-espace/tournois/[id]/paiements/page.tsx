import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { roleAccess } from "@tournois/core";
import { PaymentsScreen } from "@/components/payments/payments-screen";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadPayments, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("payments");
  return { title: t("metaTitle") };
}

/** Suivi des paiements (maquette Paiements-Web) : organisateur et co-organisateurs uniquement. */
export default function PaymentsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/paiements">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-8 sm:px-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-32" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText] = await Promise.all([loadTournament(id), getErrorText()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  // Arbitres (y compris par lien) : pas d'accès ; la base refuse de toute façon (RLS et fonctions).
  if (!roleAccess(t.myRole).manage) return <div className="p-6"><LoadError message={errorText("errors.sql.paymentsForbidden")} /></div>;
  const payments = await loadPayments(id);
  if (payments.error || !payments.data) return <div className="p-6"><LoadError message={errorText(payments.error ?? "errors.data.unknown")} /></div>;
  return <PaymentsScreen tournamentId={t.id} tournamentName={t.name} initial={payments.data} />;
}
