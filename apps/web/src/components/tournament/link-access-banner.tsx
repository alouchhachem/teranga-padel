"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { MemberRole } from "@tournois/core";
import { getPathname } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { leaveTeamLinkAction } from "@/lib/team-actions";

/** Bannière discrète de la personne entrée par lien : « Accès arbitre par lien · sur cet appareil » + Quitter. */
export function LinkAccessBanner({ tournamentId, role, name, anonymous }: { tournamentId: string; role: MemberRole; name: string | null; anonymous: boolean }) {
  const t = useTranslations("staff.banner");
  const errorText = useErrorText();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const leave = () => {
    if (!window.confirm(t("leaveConfirm"))) return;
    start(async () => {
      const r = await leaveTeamLinkAction(tournamentId);
      if (!r.ok) return setError(errorText(r.error));
      window.location.assign(getPathname({ href: anonymous ? "/mon-acces" : "/mon-espace", locale }));
    });
  };
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-subtle bg-glow px-5 py-2 text-[13px]">
      <span className="grow font-semibold">
        {t("text", { role: role === "referee" ? "referee" : "co_organizer" })}
        {name ? <span className="font-normal text-muted"> · {name}</span> : null}
      </span>
      {error && <span className="text-danger">{error}</span>}
      <button type="button" onClick={leave} disabled={pending} className="min-h-9 rounded-full border border-field bg-card px-3 font-semibold disabled:opacity-50">
        {t("leave")}
      </button>
    </div>
  );
}
