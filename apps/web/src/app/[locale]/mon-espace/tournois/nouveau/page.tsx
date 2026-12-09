import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { addDays, todayIso } from "@tournois/core";
import { CreateWizard } from "@/components/tournament/create-wizard";
import { requireUser } from "@/lib/auth";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("new") };
}

/** Assistant de création d'un tournoi (3 étapes + récapitulatif). */
export default function NewTournamentPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <Wizard />
    </Suspense>
  );
}

async function Wizard() {
  await connection();
  const user = await requireUser();
  // Date proposée calculée côté serveur : le client hydrate avec la même valeur.
  return <CreateWizard displayName={user.displayName} defaultStart={addDays(todayIso(), 7)} />;
}
