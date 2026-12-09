import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { isIsoDate, isoFromLocal, publicTournamentPath, siteUrl, timeToMinutes, isTime } from "@tournois/core";
import { localizedPath, type Locale } from "@tournois/i18n";
import { getDisplayBoard, type DisplayResult } from "@tournois/supabase";
import { DisplayScreen } from "@/components/display/display-screen";
import { SITE_URL } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("display");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * Écran TV public d'un tournoi (lot 7) : `/t/<slug>/ecran`, sans compte dès que le tournoi est publié.
 * Langue : celle de l'adresse, choisie comme pour tout le site (préfixe `/en/…`, sinon cookie ou langue du
 * navigateur de la télé).
 *
 * Paramètres de test (sans effet sur les données) : `?maintenant=2026-11-17T12:45` (heure du tournoi simulée,
 * l'horloge avance ensuite normalement), `?duree=5` (secondes par écran), `?ecran=2` (écran figé, à partir de 1).
 */
export default function ScreenPage({ params, searchParams }: PageProps<"/[locale]/t/[slug]/ecran">) {
  return (
    <Suspense fallback={<div data-theme="stade" className="fixed inset-0 bg-background" />}>
      <Screen params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function param(value: string | string[] | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function intParam(value: string | null, min: number, max: number): number | null {
  if (!value || !/^\d{1,4}$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

/** Heure de la requête (lue après `connection()`, donc à chaque affichage). */
function currentTime(): number {
  return Date.now();
}

/** « 2026-11-17T12:45 » (heure du tournoi) → instant en ms ; null si absent ou invalide. */
function simulatedNow(value: string | null): number | null {
  if (!value) return null;
  const [day, time] = value.split("T");
  if (!isIsoDate(day) || !isTime(time ?? "")) return null;
  return new Date(isoFromLocal(day, timeToMinutes(time))).getTime();
}

async function Screen({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ slug }, query, locale] = await Promise.all([params, searchParams, getLocale()]);
  await connection();
  const supabase = await createClient();
  let initial: DisplayResult | null;
  try {
    initial = await getDisplayBoard(supabase, slug);
  } catch {
    initial = null;
  }
  const real = currentTime();
  const simulated = simulatedNow(param(query.maintenant));
  const offsetMs = simulated === null ? 0 : simulated - real;
  const screen = intParam(param(query.ecran), 1, 50);
  return (
    <DisplayScreen
      slug={slug}
      initial={initial}
      initialNow={real + offsetMs}
      offsetMs={offsetMs}
      publicUrl={siteUrl(SITE_URL, localizedPath(locale as Locale, publicTournamentPath(slug)))}
      secondsOverride={intParam(param(query.duree), 2, 600)}
      screenOverride={screen === null ? null : screen - 1}
    />
  );
}
