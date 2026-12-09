"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { signUpPath } from "@tournois/core";
import { GoogleSignIn, OrSeparator } from "@/components/auth/google";
import { card } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";

export type GuestSentInfo = { team: string; email: string; waitlisted: boolean; mailSent: boolean };

const BENEFITS = [
  { icon: "🔔", title: "calls", text: "callsText" },
  { icon: "📅", title: "matches", text: "matchesText" },
  { icon: "✍️", title: "scores", text: "scoresText" },
  { icon: "🏆", title: "extras", text: "extrasText" },
] as const;

/**
 * « Demande envoyée » (maquette Inscription-Envoyee) : récapitulatif, e-mail de confirmation, encart « Suivez
 * votre inscription avec un compte gratuit » et « Créer mon compte » pré-rempli (retour ensuite sur le tournoi).
 */
export function GuestSent({
  info,
  drawName,
  tournamentPath,
  onAnother,
}: {
  info: GuestSentInfo;
  drawName: string;
  tournamentPath: string;
  onAnother: () => void;
}) {
  const t = useTranslations("publicRegistration.sent");
  const strong = (chunks: ReactNode) => <strong className="text-foreground">{chunks}</strong>;
  return (
    <div className="flex flex-col gap-3.5">
      <section role="status" className={`${card} flex flex-col items-center gap-2 px-5 py-6 text-center`}>
        <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-accent text-3xl text-on-accent">
          ✓
        </span>
        <h2 className="font-display text-2xl">{info.waitlisted ? t("waitlistTitle") : t("title")}</h2>
        <p className="text-[15px] text-muted">
          {t("summary", { team: info.team, draw: drawName })}
          <br />
          {info.waitlisted ? t("waitlisted") : t("pending")}{" "}
          {info.mailSent ? t.rich("mailSent", { email: info.email, strong }) : t.rich("mailNotSent", { email: info.email, strong })}
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-[18px] border-2 border-accent bg-card p-5">
        <h2 className="font-display text-xl leading-tight">{t("followTitle")}</h2>
        <ul className="flex flex-col gap-3">
          {BENEFITS.map((b) => (
            <li key={b.title} className="flex items-start gap-3">
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-background text-lg">
                {b.icon}
              </span>
              <span className="flex flex-col text-sm">
                <strong className="font-semibold">{t(b.title)}</strong>
                <span className="text-muted">{t(b.text)}</span>
              </span>
            </li>
          ))}
        </ul>
        <Link
          href={signUpPath(info.email, tournamentPath)}
          className="flex h-[52px] items-center justify-center rounded-full bg-accent px-6 font-display text-base tracking-[1px] text-on-accent uppercase hover:brightness-110"
        >
          {t("createAccount")}
        </Link>
        <p className="text-center text-[13px] text-muted">{t.rich("createHint", { email: info.email, strong })}</p>
        {/* Compte Google à la même adresse (vérifiée par Google) : la demande y est rattachée de la même façon. */}
        <OrSeparator />
        <GoogleSignIn next={tournamentPath} terms />
      </section>

      <div className="flex flex-col items-center gap-2 text-sm font-semibold">
        <Link href={tournamentPath} className="text-muted hover:underline">
          {t("later")}
        </Link>
        <button type="button" onClick={onAnother} className="text-accent hover:underline">
          {t("another")}
        </button>
      </div>
    </div>
  );
}
