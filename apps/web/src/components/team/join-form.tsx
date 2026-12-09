"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState, useSyncExternalStore } from "react";
import { cleanPin, firstNameSchema, joinErrorKey, minutesUntil } from "@tournois/core";
import { joinTeamByLink, toDataError } from "@tournois/supabase";
import { bigPrimaryButton, fieldClass } from "@/components/tournament/ui";
import { getPathname } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

const noop = () => () => {};
/** Écran tactile : on propose d'ouvrir l'app installée (tournois://rejoindre/…). */
const useTouch = () =>
  useSyncExternalStore(noop, () => window.matchMedia("(pointer: coarse)").matches, () => false);

/**
 * Formulaire d'arrivée par lien : prénom (obligatoire, historique des scores), code à 4 chiffres pour le
 * co-organisateur, « Commencer ». Tout se passe dans le navigateur : session anonyme (cookies, comme une
 * connexion) puis `join_tournament_by_link`.
 */
export function JoinForm({
  code,
  pinRequired,
  accountName,
  appUrl,
}: {
  code: string;
  pinRequired: boolean;
  accountName: string | null;
  appUrl: string;
}) {
  const t = useTranslations("staff.join");
  const errorText = useErrorText();
  const locale = useLocale();
  const touch = useTouch();
  const nameId = useId();
  const pinId = useId();
  const [name, setName] = useState(accountName?.split(/\s+/)[0] ?? "");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = firstNameSchema.safeParse(name);
    if (!parsed.success) return setError(t("errors.name"));
    if (pinRequired && pin.length !== 4) return setError(t("errors.pinRequired"));
    setBusy(true);
    setError(null);
    try {
      const device = window.matchMedia("(pointer: coarse)").matches ? "phone" : "computer";
      const result = await joinTeamByLink(createClient(), { code, firstName: parsed.data, pin: pinRequired ? pin : null, device });
      if (result.status === "ok") {
        const base = `/mon-espace/tournois/${result.tournamentId}`;
        // Chargement complet : la nouvelle session (cookies) est lue par toutes les pages du back-office.
        window.location.assign(getPathname({ href: result.role === "referee" ? `${base}/matchs` : base, locale }));
        return;
      }
      if (result.status === "pin") setPin("");
      setError(
        result.status === "locked"
          ? t("errors.locked", { minutes: minutesUntil(result.retryAt) })
          : result.status === "pin"
            ? t(result.remaining > 0 ? "errors.pin" : "errors.pinLast", { count: result.remaining })
            : t((joinErrorKey(result) ?? "errors.unknown") as "errors.unknown"),
      );
    } catch (err) {
      setError(errorText(toDataError(err).message));
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-4" noValidate>
      {accountName && <p className="rounded-[14px] bg-glow px-3.5 py-2.5 text-[13px]">{t("asAccount", { name: accountName })}</p>}
      <div className="flex flex-col gap-1.5 text-left">
        <label htmlFor={nameId} className="text-sm font-semibold">
          {t("firstName")}
        </label>
        <input
          id={nameId}
          name="prenom"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
          maxLength={40}
          required
          className={fieldClass}
        />
        <span className="text-xs text-muted">{t("firstNameHint")}</span>
      </div>
      {pinRequired && (
        <div className="flex flex-col gap-1.5 text-left">
          <label htmlFor={pinId} className="text-sm font-semibold">
            {t("pin")}
          </label>
          <input
            id={pinId}
            name="code"
            value={pin}
            onChange={(e) => setPin(cleanPin(e.target.value))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{4}"
            maxLength={4}
            className={`${fieldClass} font-display text-xl tracking-[8px]`}
          />
          <span className="text-xs text-muted">{t("pinHint")}</span>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-[14px] border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-left text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={bigPrimaryButton}>
        {busy ? t("starting") : t("start")}
      </button>
      <span className="text-[13px] text-muted">{t("keep")}</span>
      {touch && (
        <a href={appUrl} className="text-[13px] font-semibold text-accent hover:underline">
          {t("openApp")} ›
        </a>
      )}
    </form>
  );
}
