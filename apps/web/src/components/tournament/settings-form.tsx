"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import {
  eachDay,
  formatDateShort,
  isIsoDate,
  sportLabel,
  tournamentSettingsSchema,
  validateFields,
  type SportId,
  type Visibility,
} from "@tournois/core";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { updateTournamentAction } from "@/lib/tournament-actions";
import { Chip, Field } from "./controls";
import { FieldError, bigPrimaryButton, card, smallFieldClass } from "./ui";

type Court = { id?: string; name: string };
type Day = { day: string; firstMatch: string; lastMatch: string };

/** Paramètres du tournoi : infos, dates, terrains et plage horaire jour par jour. */
export function SettingsForm({
  tournament,
}: {
  tournament: {
    id: string;
    name: string;
    sport: SportId;
    organizerName: string | null;
    startsOn: string;
    endsOn: string;
    venue: string;
    city: string;
    visibility: Visibility;
    courts: { id: string; name: string }[];
    days: { day: string; firstMatchAt: string; lastMatchAt: string }[];
  };
}) {
  const t = useTranslations("tournament.settingsForm");
  const wizard = useTranslations("tournament.wizard");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [name, setName] = useState(tournament.name);
  const [organizerName, setOrganizerName] = useState(tournament.organizerName ?? "");
  const [startsOn, setStartsOn] = useState(tournament.startsOn);
  const [endsOn, setEndsOn] = useState(tournament.endsOn);
  const [venue, setVenue] = useState(tournament.venue);
  const [city, setCity] = useState(tournament.city);
  const [visibility, setVisibility] = useState<Visibility>(tournament.visibility);
  const [courts, setCourts] = useState<Court[]>(tournament.courts.map((c) => ({ id: c.id, name: c.name })));
  const [hours, setHours] = useState<Record<string, Day>>(() =>
    Object.fromEntries(tournament.days.map((d) => [d.day, { day: d.day, firstMatch: d.firstMatchAt, lastMatch: d.lastMatchAt }])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Jours affichés : ceux de la période saisie ; un nouveau jour reprend les horaires du premier.
  const days = useMemo<Day[]>(() => {
    if (!isIsoDate(startsOn) || !isIsoDate(endsOn)) return [];
    const fallback = tournament.days[0];
    return eachDay(startsOn, endsOn).slice(0, 366).map(
      (day) => hours[day] ?? { day, firstMatch: fallback?.firstMatchAt ?? "09:00", lastMatch: fallback?.lastMatchAt ?? "21:00" },
    );
  }, [startsOn, endsOn, hours, tournament.days]);

  const setDay = (day: Day) => setHours((h) => ({ ...h, [day.day]: day }));

  const submit = () => {
    setMessage(null);
    const values = { name, organizerName, startsOn, endsOn, venue, city, visibility, courts, days };
    const check = validateFields(tournamentSettingsSchema, values);
    if (!check.success) {
      setErrors(check.errors);
      setMessage({ tone: "error", text: t("checkFields") });
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await updateTournamentAction(tournament.id, values);
        if (result.ok) setMessage({ tone: "success", text: t("saved") });
        else {
          if (result.fieldErrors) setErrors(result.fieldErrors);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("checkFields") });
        }
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });
  };

  const courtError = errors.courts && !Object.keys(errors).some((k) => k.startsWith("courts.")) ? errors.courts : Object.entries(errors).find(([k]) => k.startsWith("courts."))?.[1];

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3.5">
        <h2 className="font-display text-xl">{t("info")}</h2>
        <Field label={wizard("name")} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{wizard("sport")}</span>
          <span className="text-[15px]">
            {sportLabel(i18n, tournament.sport)} <span className="text-[13px] text-muted">· {t("sportFixed")}</span>
          </span>
        </div>
        <Field label={wizard("organizer")} hint={t("optional")} value={organizerName} onChange={(e) => setOrganizerName(e.target.value)} error={errors.organizerName} />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{wizard("visibilityTitle")}</span>
          <div className="flex gap-2">
            <Chip selected={visibility === "public"} onClick={() => setVisibility("public")}>
              {wizard("public")}
            </Chip>
            <Chip selected={visibility === "private"} onClick={() => setVisibility("private")}>
              {wizard("private")}
            </Chip>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3.5">
        <h2 className="font-display text-xl">{t("datesPlace")}</h2>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label={wizard("from")} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} error={errors.startsOn} />
          <Field label={wizard("to")} type="date" min={startsOn} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} error={errors.endsOn} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label={wizard("venue")} value={venue} onChange={(e) => setVenue(e.target.value)} error={errors.venue} />
          <Field label={wizard("city")} value={city} onChange={(e) => setCity(e.target.value)} error={errors.city} />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="flex items-baseline justify-between gap-2 font-display text-xl">
          {wizard("courts")} <span className="font-sans text-[13px] text-muted">{wizard("courtCount", { count: courts.length })}</span>
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {courts.map((court, i) => (
            <span key={court.id ?? `nouveau-${i}`} className={`flex items-center rounded-[14px] border bg-card ${errors[`courts.${i}.name`] ? "border-danger" : "border-field"}`}>
              <input
                value={court.name}
                onChange={(e) => setCourts(courts.map((c, j) => (j === i ? { ...c, name: e.target.value } : c)))}
                aria-label={wizard("courtName", { number: i + 1 })}
                placeholder={wizard("courtNamePlaceholder")}
                className="h-[46px] min-w-0 grow rounded-[14px] bg-transparent pl-3.5 text-[15px] font-semibold text-foreground outline-none"
              />
              <button
                type="button"
                onClick={() => courts.length > 1 && setCourts(courts.filter((_, j) => j !== i))}
                disabled={courts.length <= 1}
                aria-label={court.name ? wizard("removeCourt", { court: court.name }) : wizard("removeThisCourt")}
                className="h-[46px] w-11 shrink-0 text-lg text-muted hover:text-danger disabled:opacity-30"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setCourts([...courts, { name: wizard("courtDefault", { number: courts.length + 1 }) }])}
          className="h-12 rounded-[14px] border-2 border-dashed border-field text-sm font-semibold text-accent hover:bg-accent/5"
        >
          + {wizard("addCourt")}
        </button>
        <FieldError message={courtError} />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl">{t("hours")}</h2>
        <span className="text-[13px] text-muted">{t("hoursHint")}</span>
        <ul className={card}>
          {days.map((d, i) => (
            <li key={d.day} className={`grid grid-cols-[minmax(0,1fr)_92px_92px] items-center gap-2 px-4 py-2 ${i < days.length - 1 ? "border-b border-line-subtle" : ""}`}>
              <span className="text-sm font-semibold">{formatDateShort(i18n.locale, d.day, false)}</span>
              <input
                type="time"
                step={300}
                value={d.firstMatch}
                onChange={(e) => setDay({ ...d, firstMatch: e.target.value })}
                aria-label={t("firstMatchOn", { date: formatDateShort(i18n.locale, d.day) })}
                aria-invalid={!!errors[`days.${i}.firstMatch`] || undefined}
                className={smallFieldClass}
              />
              <input
                type="time"
                step={300}
                value={d.lastMatch}
                onChange={(e) => setDay({ ...d, lastMatch: e.target.value })}
                aria-label={t("lastMatchOn", { date: formatDateShort(i18n.locale, d.day) })}
                aria-invalid={!!errors[`days.${i}.lastMatch`] || undefined}
                className={smallFieldClass}
              />
              {(errors[`days.${i}.lastMatch`] || errors[`days.${i}.firstMatch`]) && (
                <span className="col-span-3">
                  <FieldError message={errors[`days.${i}.lastMatch`] ?? errors[`days.${i}.firstMatch`]} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="sticky bottom-24 flex flex-col gap-2 border-t border-line-subtle bg-background pt-3 pb-6 lg:bottom-0">
        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}
        <button type="button" onClick={submit} disabled={pending} aria-busy={pending} className={bigPrimaryButton}>
          {pending ? t("saving") : t("save")}
        </button>
      </div>
    </div>
  );
}
