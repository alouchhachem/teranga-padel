"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { deletionConfirmed, deletionTransfers, formatDateArrow, sportLabel } from "@tournois/core";
import type { AccountDeletionSummary } from "@tournois/supabase";
import { InfoBox, card, fieldClass } from "@/components/tournament/ui";
import { deleteAccount, type DeleteAccountState } from "@/lib/account-actions";
import { useCoreI18n, useErrorText } from "@/lib/i18n";

/** Écran d'explication et confirmation de la suppression du compte (Mon espace → Compte). */
export function DeleteAccountForm({ email, summary }: { email: string; summary: AccountDeletionSummary }) {
  const t = useTranslations("account.delete");
  const locale = useLocale();
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const confirmId = useId();
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(deleteAccount, null);
  // Par défaut : transfert au premier co-organisateur (rien n'est perdu sans choix explicite).
  const [choices, setChoices] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(summary.tournaments.map((x) => [x.id, x.candidates[0]?.userId ?? null])),
  );
  const [typed, setTyped] = useState("");
  const word = t("confirmWord");
  const confirmed = deletionConfirmed(typed, word, locale);
  const transfers = deletionTransfers(summary.tournaments, choices);

  // Lignes à zéro masquées (« Aucun pronostic » : rien à supprimer).
  const counted = [
    ["removedDevices", summary.pushTokens],
    ["removedPredictions", summary.predictions],
    ["removedFollows", summary.follows],
    ["removedPhotos", summary.photos],
    ["removedRoles", summary.staffRoles],
  ] as const;
  const removed = [
    t("removedAccount", { email }),
    ...counted.filter(([, count]) => count > 0).map(([key, count]) => t(key, { count })),
    t("removedMisc"),
  ];
  const kept = [
    t("keptTeams", { count: summary.teams }),
    t("keptFeedback", { count: summary.feedback }),
    t("keptScores"),
    ...(Object.keys(transfers).length ? [t("keptTransferred")] : []),
  ];

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="transfers" value={JSON.stringify(transfers)} />
      <p className="text-[15px] font-semibold text-danger">{t("intro")}</p>

      <div className="grid gap-3 sm:grid-cols-2">
        <section className={`${card} flex flex-col gap-2 p-[18px]`}>
          <h2 className="font-display text-lg">{t("removedTitle")}</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {removed.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden className="text-danger">
                  ✕
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className={`${card} flex flex-col gap-2 p-[18px]`}>
          <h2 className="font-display text-lg">{t("keptTitle")}</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {kept.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden className="text-accent">
                  ✓
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <InfoBox>{t("filesDelay")}</InfoBox>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl">{t("tournamentsTitle")}</h2>
        {summary.tournaments.length === 0 ? (
          <p className={`${card} p-[18px] text-[15px] text-muted`}>{t("tournamentsNone")}</p>
        ) : (
          <>
            <p className="-mt-1 text-sm text-muted">{t("tournamentsIntro")}</p>
            {summary.tournaments.map((x) => {
              const choice = choices[x.id] ?? null;
              const target = x.candidates.find((c) => c.userId === choice);
              return (
                <fieldset key={x.id} className={`${card} flex flex-col gap-3 p-[18px]`}>
                  <legend className="sr-only">{t("choiceLabel", { name: x.name })}</legend>
                  <div className="flex flex-col">
                    <span className="font-semibold">{x.name}</span>
                    <span className="text-[13px] text-muted">
                      {sportLabel(i18n, x.sport)} · {formatDateArrow(locale, x.startsOn, x.endsOn)} · {t("tournamentStats", { teams: x.teams, photos: x.photos })}
                    </span>
                  </div>
                  {x.candidates.length === 0 ? (
                    <p className="rounded-[12px] bg-danger/10 px-3 py-2.5 text-[13px] text-danger">{t("noCandidate")}</p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-1.5">
                        {x.candidates.map((c) => (
                          <label key={c.userId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[12px] border border-field px-3 has-checked:border-accent has-checked:bg-glow">
                            <input
                              type="radio"
                              name={`choix-${x.id}`}
                              checked={choice === c.userId}
                              onChange={() => setChoices((s) => ({ ...s, [x.id]: c.userId }))}
                              className="size-4 accent-(--brand-accent)"
                            />
                            <span className="text-[15px]">{t("choiceTransfer", { name: c.name })}</span>
                          </label>
                        ))}
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[12px] border border-field px-3 has-checked:border-danger has-checked:bg-danger/5">
                          <input
                            type="radio"
                            name={`choix-${x.id}`}
                            checked={choice === null}
                            onChange={() => setChoices((s) => ({ ...s, [x.id]: null }))}
                            className="size-4 accent-(--brand-danger)"
                          />
                          <span className="text-[15px]">{t("choiceDelete")}</span>
                        </label>
                      </div>
                      <p className={`text-[13px] ${target ? "text-muted" : "text-danger"}`}>
                        {target ? t("willTransfer", { name: target.name }) : t("willDelete")}
                      </p>
                    </>
                  )}
                </fieldset>
              );
            })}
          </>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-[18px] border border-danger/40 bg-danger/5 p-[18px]">
        <label htmlFor={confirmId} className="text-sm font-semibold">
          {t("confirmLabel", { word })}
        </label>
        <input
          id={confirmId}
          name="confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={state?.confirmError ? true : undefined}
          className={fieldClass}
        />
        {state?.confirmError && (
          <p role="alert" className="text-[13px] text-danger">
            {t("confirmMismatch", { word })}
          </p>
        )}
        {state?.error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {errorText(state.error)} {t("failed")}
          </p>
        )}
        <button
          type="submit"
          disabled={!confirmed || pending}
          className="flex h-14 w-full items-center justify-center rounded-full bg-danger px-6 font-display text-[15px] uppercase tracking-[1px] text-card transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-50"
        >
          {pending ? "…" : t("submit")}
        </button>
      </section>
    </form>
  );
}
