"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { duplicateName, duplicateStartDate, duplicateTournamentSchema, formatDateRange, shiftedEndDate, isIsoDate, validateFields } from "@tournois/core";
import { useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { duplicateTournamentAction } from "@/lib/tournament-actions";
import { CheckRow, Field } from "./controls";
import { CloseIcon, bigPrimaryButton, card, outlineButton } from "./ui";

/**
 * « Dupliquer ce tournoi » (paramètres ; organisateur et co-organisateurs) : nouveau nom (année suivante ou
 * « (copie) »), nouvelle date de début (jours, plages horaires, terrains et tableaux décalés d'autant),
 * « Reprendre les équipes » (désactivé par défaut). La copie est un brouillon ouvert aussitôt.
 */
export function DuplicateTournament({ tournament }: { tournament: { id: string; name: string; startsOn: string; endsOn: string } }) {
  const t = useTranslations("duplicate");
  const [open, setOpen] = useState(false);
  return (
    <section className={`${card} flex flex-col gap-3 p-4`}>
      <span className="font-display text-lg">{t("title")}</span>
      <p className="text-sm text-muted">{t("text")}</p>
      <button type="button" onClick={() => setOpen(true)} className={`${outlineButton} self-start`}>
        {t("button")}
      </button>
      {open && <DuplicateDialog tournament={tournament} onClose={() => setOpen(false)} />}
    </section>
  );
}

function DuplicateDialog({ tournament, onClose }: { tournament: { id: string; name: string; startsOn: string; endsOn: string }; onClose: () => void }) {
  const t = useTranslations("duplicate");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [name, setName] = useState(() => duplicateName(i18n, tournament.name));
  const [startsOn, setStartsOn] = useState(() => duplicateStartDate(tournament.name, tournament.startsOn));
  const [copyTeams, setCopyTeams] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const endsOn = isIsoDate(startsOn) ? shiftedEndDate(tournament.startsOn, tournament.endsOn, startsOn) : null;

  const submit = () => {
    setMessage(null);
    const values = { name, startsOn, copyTeams };
    const check = validateFields(duplicateTournamentSchema, values);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await duplicateTournamentAction(tournament.id, values);
        if (result.ok) {
          setMessage({ tone: "success", text: t("done") });
          router.push(`/mon-espace/tournois/${result.data}`);
        } else {
          if (result.fieldErrors) setErrors(result.fieldErrors);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("failed") });
        }
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dupliquer-titre"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100dvh-24px)] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-3xl bg-card p-5 text-foreground shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="dupliquer-titre" className="min-w-0 font-display text-xl break-words">
            {t("dialogTitle", { name: tournament.name })}
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={common("close")} className="grid size-11 shrink-0 place-items-center rounded-full border border-field hover:bg-foreground/5">
            <CloseIcon />
          </button>
        </div>
        <Field label={t("name")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} error={errors.name} />
        <Field label={t("startsOn")} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} error={errors.startsOn} />
        {endsOn && <p className="-mt-2 text-[13px] text-muted">{t("dates", { range: formatDateRange(i18n, startsOn, endsOn, true, true) })}</p>}
        <div className="overflow-hidden rounded-[18px] border border-line-subtle">
          <CheckRow label={t("copyTeams")} hint={t("copyTeamsHint")} checked={copyTeams} onChange={setCopyTeams} last />
        </div>
        <p className="text-[13px] text-muted">{t("notCopied")}</p>
        <button type="button" onClick={submit} disabled={pending} aria-busy={pending} className={`${bigPrimaryButton} h-[52px]`}>
          {pending ? t("busy") : t("submit")}
        </button>
        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
