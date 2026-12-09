import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ScreenHeader, Skeleton, card } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

export async function generateMetadata() {
  const t = await getTranslations("account");
  return { title: t("metaTitle") };
}

/** Mon compte : identité, réglages du compte et « Supprimer mon compte ». */
export default function AccountPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-28" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  const [user, t, common, prefs, fb] = await Promise.all([
    requireUser(),
    getTranslations("account"),
    getTranslations("common"),
    getTranslations("calls.prefs"),
    getTranslations("space"),
  ]);
  const initial = user.displayName.trim().charAt(0).toUpperCase() || "?";
  const row = "flex min-h-16 items-center gap-3.5 px-4 py-3 hover:bg-foreground/3";
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href="/mon-espace" label={t("back")} title={t("title")} />

      <section className={`${card} flex items-center gap-3.5 p-[18px]`}>
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-accent font-display text-[22px] text-on-accent">
          {initial}
        </span>
        <dl className="flex min-w-0 flex-col gap-0.5">
          <dt className="sr-only">{t("nameLabel")}</dt>
          <dd className="truncate font-display text-xl">{user.displayName}</dd>
          <dt className="sr-only">{t("emailLabel")}</dt>
          <dd className="truncate text-sm text-muted">{user.email}</dd>
        </dl>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-[1px] text-muted">{t("settingsTitle")}</h2>
        <ul className={`${card} divide-y divide-line-subtle overflow-hidden`}>
          <li>
            <Link href="/mon-espace/notifications" className={row}>
              <span aria-hidden className="w-6 text-center text-lg">
                🔔
              </span>
              <span className="flex flex-col">
                <span className="font-semibold">{fb("notifications")}</span>
                <span className="text-[13px] text-muted">{prefs("intro")}</span>
              </span>
            </Link>
          </li>
          <li>
            <Link href="/apparence" className={row}>
              <span aria-hidden className="w-6 text-center text-lg">
                🎨
              </span>
              <span className="font-semibold">{common("appearance")}</span>
            </Link>
          </li>
        </ul>
      </section>

      <section aria-labelledby="zone-suppression" className="flex flex-col gap-2 rounded-[18px] border border-danger/40 bg-danger/5 p-[18px]">
        <h2 id="zone-suppression" className="font-display text-lg text-danger">
          {t("dangerTitle")}
        </h2>
        <p className="text-sm text-muted">{t("dangerText")}</p>
        <Link
          href="/mon-espace/compte/supprimer"
          className="mt-1 inline-flex min-h-12 items-center justify-center self-start rounded-full border border-danger px-5 text-[15px] font-semibold text-danger transition hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
        >
          {t("dangerAction")}
        </Link>
      </section>
    </div>
  );
}
