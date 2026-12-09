"use client";

import { useLocale } from "next-intl";
import { useState, useTransition } from "react";
import { getPathname } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { leaveTeamLinkAction } from "@/lib/team-actions";

/** « Quitter cet appareil » : retire tous les accès par lien de la session anonyme et la ferme. */
export function LeaveDeviceButton({ label, confirm }: { label: string; confirm: string }) {
  const locale = useLocale();
  const errorText = useErrorText();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(confirm)) return;
          start(async () => {
            const r = await leaveTeamLinkAction(null);
            if (!r.ok) return setError(errorText(r.error));
            window.location.assign(getPathname({ href: "/", locale }));
          });
        }}
        className="self-start text-sm font-semibold text-danger hover:underline disabled:opacity-50"
      >
        {label}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
