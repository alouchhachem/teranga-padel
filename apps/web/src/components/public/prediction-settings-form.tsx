"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { PREDICTION_PRIZE_MAX, type PredictionSettings, type PredictionState } from "@tournois/core";
import { bigPrimaryButton, fieldClass } from "@/components/tournament/ui";
import { useErrorText } from "@/lib/i18n";
import { savePredictionSettingsAction } from "@/lib/tournament-actions";

/**
 * Réglages « Pronostics » (maquette Prono-Reglages) : interrupteur, tableaux concernés (équipes publiques
 * seulement), barème, lot facultatif. L'onglet Pronostics apparaît alors sur la page publique (site et app).
 */
export function PredictionSettingsForm({
  tournamentId,
  initial,
  draws,
  status,
  publicPath,
  canEdit,
}: {
  tournamentId: string;
  initial: PredictionSettings;
  draws: { id: string; name: string; teamsPublic: boolean }[];
  /** État et participants des tableaux déjà ouverts */
  status: Record<string, { state: PredictionState; participants: number }>;
  /** Onglet Pronostics de la page publique (aperçu) */
  publicPath: string;
  canEdit: boolean;
}) {
  const t = useTranslations("predictionSettings");
  const errorText = useErrorText();
  const [settings, setSettings] = useState(initial);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const section = "flex flex-col gap-3 rounded-[18px] bg-card p-4";

  const set = (patch: Partial<PredictionSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };
  const toggleDraw = (id: string) =>
    set({ drawIds: settings.drawIds.includes(id) ? settings.drawIds.filter((x) => x !== id) : [...settings.drawIds, id] });

  const save = () => {
    // Seuls les tableaux encore éligibles sont gardés (équipes rendues privées depuis).
    const eligible = new Set(draws.filter((d) => d.teamsPublic).map((d) => d.id));
    const values = { ...settings, drawIds: settings.drawIds.filter((id) => eligible.has(id)) };
    if (values.enabled && values.drawIds.length === 0) {
      setMessage({ tone: "error", text: t("chooseDraw") });
      return;
    }
    startTransition(async () => {
      try {
        const result = await savePredictionSettingsAction(tournamentId, values);
        if (result.ok) {
          setSettings(result.data);
          setMessage({ tone: "success", text: t("saved") });
        } else {
          const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
          setMessage({ tone: "error", text: errorText(field ?? result.error ?? "errors.data.unknown") });
        }
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <fieldset disabled={!canEdit || pending} className="flex min-w-0 flex-col gap-4">
        <section className={section}>
          <button type="button" role="switch" aria-checked={settings.enabled} onClick={() => set({ enabled: !settings.enabled })} className="flex items-center gap-3 text-left">
            <span className="flex grow flex-col">
              <span className="font-semibold">{t("enable")}</span>
              <span className="text-[13px] text-muted">{t("enableHint")}</span>
            </span>
            <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${settings.enabled ? "justify-end bg-accent" : "justify-start bg-line"}`}>
              <span className="size-[22px] rounded-full bg-card" />
            </span>
          </button>
        </section>

        {settings.enabled && (
          <>
            <section className={section}>
              <h2 className="font-semibold">{t("draws")}</h2>
              {draws.length === 0 ? (
                <p className="text-sm text-muted">{t("noDraws")}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {draws.map((d) => {
                    const on = d.teamsPublic && settings.drawIds.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        aria-pressed={on}
                        disabled={!d.teamsPublic}
                        onClick={() => toggleDraw(d.id)}
                        className={`h-9 rounded-full border px-3 text-[13px] font-semibold transition disabled:opacity-50 ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`}
                      >
                        {on ? "✓ " : ""}
                        {d.teamsPublic ? d.name : t("hiddenTeams", { name: d.name })}
                      </button>
                    );
                  })}
                </div>
              )}
              {draws.some((d) => settings.drawIds.includes(d.id) && status[d.id]) && (
                <ul className="flex flex-col gap-1 text-[13px]">
                  {draws
                    .filter((d) => settings.drawIds.includes(d.id) && status[d.id])
                    .map((d) => (
                      <li key={d.id}>
                        <strong>{d.name}</strong> · {t("drawState", { state: status[d.id].state, count: status[d.id].participants })}
                      </li>
                    ))}
                </ul>
              )}
              <p className="text-[13px] text-muted">{t("drawsHint")}</p>
              {draws.some((d) => !d.teamsPublic) && <p className="text-xs text-muted">{t("hiddenTeamsHint")}</p>}
            </section>

            <section className={section}>
              <h2 className="font-semibold">{t("scale")}</h2>
              <p className="text-sm">{t("scaleText")}</p>
            </section>

            <section className={section}>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                {t("prize")}
                <input
                  value={settings.prize}
                  maxLength={PREDICTION_PRIZE_MAX}
                  placeholder={t("prizePlaceholder")}
                  onChange={(e) => set({ prize: e.target.value })}
                  className={`${fieldClass} font-normal`}
                />
              </label>
            </section>

            <p className="rounded-[16px] bg-glow px-4 py-3 text-[13px]">{t.rich("publicNote", { strong: (chunks) => <strong>{chunks}</strong> })}</p>
          </>
        )}

        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={save} className={`${bigPrimaryButton} sm:max-w-xs`}>
              {t("save")}
            </button>
            {initial.enabled && (
              <a href={publicPath} target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent hover:underline">
                {t("viewPublic")} ↗
              </a>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">{t("readOnly")}</p>
        )}
      </fieldset>
    </div>
  );
}
