"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CloseIcon } from "@/components/tournament/ui";
import { usePathname, useRouter } from "@/i18n/navigation";

/** Message de l'accueil après la suppression du compte (`/?compte=supprime`). */
export function AccountDeletedNotice() {
  const t = useTranslations("account.deleted");
  const common = useTranslations("common");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  if (closed || params.get("compte") !== "supprime") return null;
  const close = () => {
    setClosed(true);
    router.replace(pathname);
  };
  return (
    <div className="fixed inset-x-0 top-3 z-50 flex justify-center px-4">
      <div role="status" className="flex w-full max-w-lg items-start gap-3 rounded-[18px] bg-card p-4 shadow-lg ring-1 ring-line">
        <span aria-hidden className="text-xl">
          ✅
        </span>
        <span className="flex min-w-0 grow flex-col gap-0.5">
          <strong className="font-display text-lg">{t("title")}</strong>
          <span className="text-sm text-muted">{t("text")}</span>
        </span>
        <button type="button" onClick={close} aria-label={common("close")} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-foreground/5">
          <CloseIcon size={18} />
        </button>
      </div>
    </div>
  );
}
