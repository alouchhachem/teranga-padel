import { useLocale, useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { formatDateArrow, sportLabel } from "@tournois/core";
import { isAppAdmin } from "@tournois/supabase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/landing/logo";
import { LoadError, PlusIcon, Skeleton, card, primaryButton } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadFollowedTournaments, loadMyTournaments } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("space");
  return { title: t("title") };
}

/**
 * Espace personnel : mes tournois (organisés ou co-organisés) et création.
 * Protégé par le proxy, revérifié côté serveur (requireUser) sous un <Suspense>.
 */
export default function MySpacePage() {
  const t = useTranslations("space");
  const common = useTranslations("common");
  const wt = useTranslations("waitlist.mine");
  const ac = useTranslations("account");
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 px-4 py-5 sm:px-6">
        <Logo />
        <nav aria-label={t("accountNav")} className="ml-auto flex flex-wrap items-center justify-end gap-1 text-sm font-semibold">
          <LanguageSwitcher compact />
          <Link href="/mon-espace/mes-matchs" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            {t("myMatches")}
          </Link>
          <Link href="/mon-espace/inscriptions" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            {wt("title")}
          </Link>
          <Link href="/mon-espace/notifications" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            🔔 {t("notifications")}
          </Link>
          <Link href="/apparence" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            {common("appearance")}
          </Link>
          <Link href="/mon-espace/retours" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            💬 {t("feedback")}
          </Link>
          <Suspense>
            <AdminLink label={t("adminInbox")} />
          </Suspense>
          <Link href="/mon-espace/compte" className="rounded-full px-3 py-2 hover:bg-foreground/5">
            👤 {ac("nav")}
          </Link>
          <SignOutForm label={common("signOut")} />
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 pb-16 sm:px-6">
        <Suspense fallback={<p className="font-display text-[30px] leading-[1.05] text-muted">{t("helloLoading")}</p>}>
          <Greeting />
        </Suspense>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl">{t("organized")}</h2>
          <Link href="/mon-espace/tournois/nouveau" className={primaryButton}>
            <PlusIcon size={18} />
            {t("create")}
          </Link>
        </div>
        <Suspense
          fallback={
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          }
        >
          <MyTournaments />
        </Suspense>
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl">{t("followed")}</h2>
            <Link href="/decouvrir" className="text-sm font-semibold text-accent hover:underline">
              {t("discover")} →
            </Link>
          </div>
          <Suspense fallback={<Skeleton className="h-24" />}>
            <FollowedTournaments />
          </Suspense>
        </section>
      </main>
    </div>
  );
}

/** Boîte de réception des suggestions : administrateurs seulement. */
async function AdminLink({ label }: { label: string }) {
  await requireUser();
  if (!(await isAppAdmin(await createClient()))) return null;
  return (
    <Link href="/mon-espace/admin/retours" className="rounded-full bg-glow px-3 py-2 hover:brightness-95">
      {label}
    </Link>
  );
}

function SignOutForm({ label }: { label: string }) {
  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={useLocale()} />
      <button type="submit" className="rounded-full px-3 py-2 hover:bg-foreground/5">
        {label}
      </button>
    </form>
  );
}

async function Greeting() {
  const user = await requireUser();
  const t = await getTranslations("space");
  const firstName = user.displayName.split(/\s+/)[0] || user.displayName;
  return (
    <div className="flex flex-col gap-1">
      <h1 className="font-display text-[30px] leading-[1.05]">
        {t.rich("hello", { name: firstName, accent: (chunks) => <span className="text-accent">{chunks}</span> })}
      </h1>
      <p className="text-muted">{user.email}</p>
    </div>
  );
}

/** Tournois suivis : ouvrent la page publique ; direct et prochain match. */
async function FollowedTournaments() {
  const [{ data, error }, t, i18n, errorText] = await Promise.all([loadFollowedTournaments(), getTranslations("space"), getCoreI18n(), getErrorText()]);
  if (error || !data) return <LoadError message={errorText(error ?? "errors.data.loadFailed")} />;
  if (!data.length) return <p className={`${card} p-[18px] text-[15px] text-muted`}>{t("followedEmpty")}</p>;
  return (
    <ul className={`${card} divide-y divide-line-subtle`}>
      {data.map((x) => (
        <li key={x.id}>
          <Link href={`/t/${x.publicSlug}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-foreground/3">
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{x.name}</span>
              <span className="text-[13px] text-muted">
                {sportLabel(i18n, x.sport)} · {x.city} · {formatDateArrow(i18n.locale, x.startsOn, x.endsOn)}
              </span>
            </span>
            {x.liveCount > 0 && <span className="shrink-0 text-[13px] font-semibold text-live">● {t("liveCount", { count: x.liveCount })}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function MyTournaments() {
  const [{ data, error }, t, i18n, errorText] = await Promise.all([loadMyTournaments(), getTranslations("space"), getCoreI18n(), getErrorText()]);
  if (error || !data) return <LoadError message={errorText(error ?? "errors.data.loadFailed")} />;
  if (!data.length) {
    return (
      <div className={`${card} flex items-center gap-3.5 p-[18px]`}>
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-on-accent">
          <PlusIcon />
        </span>
        <p className="text-[15px] text-muted">{t("organizedEmpty")}</p>
      </div>
    );
  }
  return (
    <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {data.map((tournament) => (
        <li key={tournament.id}>
          <Link
            href={`/mon-espace/tournois/${tournament.id}`}
            className={`${card} flex h-full flex-col gap-1.5 p-3.5 transition hover:ring-2 hover:ring-accent/40 focus-visible:outline-2 focus-visible:outline-accent`}
          >
            <span className="text-sm font-semibold">{tournament.name}</span>
            <span className="text-xs text-muted">
              {sportLabel(i18n, tournament.sport)} · {tournament.city} · {formatDateArrow(i18n.locale, tournament.startsOn, tournament.endsOn)}
            </span>
            {tournament.status === "draft" ? (
              <>
                <span className="mt-1 font-display text-xl text-muted">{t("draft")}</span>
                <span className="text-xs text-muted">{t("toPublish")}</span>
              </>
            ) : (
              <>
                <span className="mt-1 font-display text-[26px] leading-[30px] text-accent">
                  {tournament.registeredTeams}/{tournament.plannedTeams}
                </span>
                <span className="text-xs text-muted">{t("registeredTeams", { count: tournament.registeredTeams })}</span>
              </>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
