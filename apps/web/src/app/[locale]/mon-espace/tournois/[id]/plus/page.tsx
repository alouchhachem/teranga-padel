import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ScreenHeader, card } from "@/components/tournament/ui";
import { roleAccess } from "@tournois/core";
import { Link, redirect } from "@/i18n/navigation";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("more") };
}

/** Onglet « Plus » de la barre du téléphone : les autres sections du back-office. */
export default function MorePage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/plus">) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations("tournament.more");
  const tn = await getTranslations("tournament.nav");
  const base = `/mon-espace/tournois/${id}`;
  const { data } = await loadTournament(id);
  const access = roleAccess(data?.myRole);
  if (data && !access.fullMenu) redirect({ href: `${base}/matchs`, locale: await getLocale() });
  const links = [
    { href: `${base}/paiements`, key: "payments", show: true },
    { href: `${base}/parametres`, key: "settings", show: true },
    { href: `${base}/ecran`, key: "display", show: true },
    { href: `${base}/appels`, key: "calls", show: true },
    { href: `${base}/page-publique`, key: "publicPage", show: true },
    { href: `${base}/sponsors`, key: "sponsors", show: true },
    { href: `${base}/pronostics`, key: "predictions", show: true },
    { href: `${base}/galerie`, key: "gallery", show: true },
    { href: `${base}/equipe`, key: "organizers", show: access.team },
    { href: "/mon-espace", key: "tournaments", show: true },
    { href: "/apparence", key: "appearance", show: true },
  ].filter((l) => l.show) as { href: string; key: "payments" | "settings" | "display" | "calls" | "publicPage" | "sponsors" | "predictions" | "gallery" | "organizers" | "tournaments" | "appearance" }[];
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8">
      <ScreenHeader href={base} label={t("back")} title={t("title")} />
      <ul className={card}>
        {links.map((l, i) => (
          <li key={l.href} className={i < links.length - 1 ? "border-b border-line-subtle" : ""}>
            <Link href={l.href} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-foreground/3">
              <span className="flex flex-col">
                <span className="font-semibold">{t(`${l.key}.label`)}</span>
                <span className="text-[13px] text-muted">{t(`${l.key}.hint`)}</span>
              </span>
              <span aria-hidden className="text-muted">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={`/mon-espace/retours?${new URLSearchParams({ depuis: `${base}/plus`, tournoi: id })}`} className="self-center text-xs text-muted hover:underline">
        {tn("feedback")}
      </Link>
    </div>
  );
}
