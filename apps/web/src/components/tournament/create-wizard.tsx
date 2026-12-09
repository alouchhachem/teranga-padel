"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  SPORT_IDS,
  addDays,
  formatDateRange,
  isPlayersSport,
  sportHint,
  sportLabel,
  sportName,
  tournamentInfoSchema,
  tournamentPlaceSchema,
  validateFields,
  type SportId,
  type Visibility,
} from "@tournois/core";
import { Link, useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createTournamentAction } from "@/lib/tournament-actions";
import { Chip, Field } from "./controls";
import {
  ChevronLeftIcon,
  CloseIcon,
  FieldError,
  InfoBox,
  TeamIcon,
  bigOutlineButton,
  bigPrimaryButton,
  card,
} from "./ui";

type Step = 1 | 2 | 3 | 4;

/** Assistant de création d'un tournoi (maquettes Creation-1, 2, 4 et 5). */
export function CreateWizard({ displayName, defaultStart }: { displayName: string; defaultStart: string }) {
  const t = useTranslations("tournament.wizard");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [sport, setSport] = useState<SportId | null>(null);
  const [organizerName, setOrganizerName] = useState("");
  const start = defaultStart;
  const [startsOn, setStartsOn] = useState(start);
  const [endsOn, setEndsOn] = useState(addDays(start, 1));
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState("");
  // Noms des terrains : des données saisies (enregistrées telles quelles), proposés dans la langue de l'organisateur.
  const [courts, setCourts] = useState<string[]>(() => [t("courtDefault", { number: 1 }), t("courtDefault", { number: 2 })]);
  const [firstMatch, setFirstMatch] = useState("09:00");
  const [lastMatch, setLastMatch] = useState("20:00");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const values = { name, sport, organizerName, startsOn, endsOn, venue, city, courts, firstMatch, lastMatch, visibility };

  const next = () => {
    setServerError(null);
    if (step === 1) {
      const r = validateFields(tournamentInfoSchema, values);
      setErrors(r.success ? {} : r.errors);
      if (r.success) setStep(2);
    } else if (step === 2) {
      const r = validateFields(tournamentPlaceSchema, values);
      setErrors(r.success ? {} : r.errors);
      if (r.success) setStep(3);
    } else if (step === 3) {
      setStep(4);
    }
    window.scrollTo({ top: 0 });
  };

  const back = () => {
    setErrors({});
    setStep((s) => (s > 1 ? ((s - 1) as Step) : s));
  };

  const create = () => {
    setServerError(null);
    startTransition(async () => {
      try {
        const result = await createTournamentAction(values);
        if (result.ok) {
          router.push(`/mon-espace/tournois/${result.data}`);
          return;
        }
        if (result.fieldErrors) {
          setErrors(result.fieldErrors);
          const first = Object.keys(result.fieldErrors)[0] ?? "";
          setStep(["name", "sport", "organizerName"].includes(first) ? 1 : 2);
        }
        setServerError(result.error ? errorText(result.error) : t("checkInfo"));
      } catch {
        setServerError(errorText("errors.data.network"));
      }
    });
  };

  const title = step === 1 || !name.trim() ? t("newTitle") : name.trim();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col">
      <div className="flex grow flex-col gap-[18px] px-5 pt-8 pb-8 sm:pt-12">
        {step < 4 ? (
          <>
            <div className="flex items-center gap-3">
              <Link
                href="/mon-espace"
                aria-label={common("close")}
                className="grid size-11 shrink-0 place-items-center rounded-full border border-field transition hover:bg-foreground/5"
              >
                <CloseIcon />
              </Link>
              <div className="flex min-w-0 grow flex-col">
                <span className="text-[13px] text-muted">{t("step", { step, total: 3 })}</span>
                <span className="truncate font-display text-[22px] leading-[1.1]">{title}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5" aria-hidden>
              {[1, 2, 3].map((i) => (
                <span key={i} className={`h-1.5 rounded-full ${i <= step ? "bg-accent" : "bg-foreground/12"}`} />
              ))}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={back}
              aria-label={common("back")}
              className="grid size-11 shrink-0 place-items-center rounded-full border border-field transition hover:bg-foreground/5"
            >
              <ChevronLeftIcon />
            </button>
            <span className="font-display text-[22px]">{t("recap")}</span>
          </div>
        )}

        {step === 1 && (
          <StepInfos
            name={name}
            setName={setName}
            sport={sport}
            setSport={setSport}
            organizerName={organizerName}
            setOrganizerName={setOrganizerName}
            errors={errors}
          />
        )}
        {step === 2 && (
          <StepPlace
            {...{ startsOn, setStartsOn, endsOn, setEndsOn, venue, setVenue, city, setCity, courts, setCourts, firstMatch, setFirstMatch, lastMatch, setLastMatch, errors }}
          />
        )}
        {step === 3 && <StepVisibility visibility={visibility} setVisibility={setVisibility} displayName={displayName} />}
        {step === 4 && sport && (
          <Recap
            name={name}
            sport={sport}
            visibility={visibility}
            startsOn={startsOn}
            endsOn={endsOn}
            venue={venue}
            city={city}
            courtCount={courts.length}
            firstMatch={firstMatch}
            lastMatch={lastMatch}
            goTo={(s) => setStep(s)}
          />
        )}

        {serverError && (
          <div role="alert" className="rounded-[14px] border border-danger bg-card p-3.5 text-sm text-danger">
            {serverError}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-line-subtle bg-background px-5 pt-3 pb-8">
        {step === 1 && (
          <button type="button" onClick={next} className={bigPrimaryButton}>
            {t("next")}
          </button>
        )}
        {(step === 2 || step === 3) && (
          <div className="flex gap-2.5">
            <button type="button" onClick={back} className={`${bigOutlineButton} w-auto max-w-[40%] shrink-0`}>
              {common("back")}
            </button>
            <button type="button" onClick={next} className={bigPrimaryButton}>
              {step === 3 ? t("check") : t("next")}
            </button>
          </div>
        )}
        {step === 4 && (
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={create} disabled={pending} aria-busy={pending} className={bigPrimaryButton}>
              {pending ? t("creating") : t("create")}
            </button>
            <span className="text-center text-[13px] text-muted">{t("draftHint")}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function StepInfos({
  name,
  setName,
  sport,
  setSport,
  organizerName,
  setOrganizerName,
  errors,
}: {
  name: string;
  setName: (v: string) => void;
  sport: SportId | null;
  setSport: (v: SportId) => void;
  organizerName: string;
  setOrganizerName: (v: string) => void;
  errors: Record<string, string>;
}) {
  const t = useTranslations("tournament.wizard");
  const i18n = useCoreI18n();
  return (
    <>
      <h2 className="mt-1 font-display text-[26px]">{t("infoTitle")}</h2>
      <Field label={t("name")} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder={t("namePlaceholder")} autoComplete="off" />
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold" id="sport-label">
          {t("sport")}
        </span>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="sport-label">
          {SPORT_IDS.map((id) => (
            <Chip key={id} selected={sport === id} onClick={() => setSport(id)}>
              {sportLabel(i18n, id)}
            </Chip>
          ))}
        </div>
        <FieldError message={errors.sport} />
      </div>
      {sport && (
        <InfoBox icon={<TeamIcon />}>
          {t.rich("sportInfo", { sport: sportName(i18n, sport), strong: (chunks) => <strong>{chunks}</strong> })} {sportHint(i18n, sport)}
        </InfoBox>
      )}
      <Field
        label={t("organizer")}
        hint={t("organizerHint")}
        value={organizerName}
        onChange={(e) => setOrganizerName(e.target.value)}
        error={errors.organizerName}
        placeholder={t("organizerPlaceholder")}
      />
    </>
  );
}

function StepPlace(p: {
  startsOn: string;
  setStartsOn: (v: string) => void;
  endsOn: string;
  setEndsOn: (v: string) => void;
  venue: string;
  setVenue: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  courts: string[];
  setCourts: (v: string[]) => void;
  firstMatch: string;
  setFirstMatch: (v: string) => void;
  lastMatch: string;
  setLastMatch: (v: string) => void;
  errors: Record<string, string>;
}) {
  const t = useTranslations("tournament.wizard");
  return (
    <>
      <h2 className="mt-1 font-display text-[26px]">{t("placeTitle")}</h2>
      <div className="flex flex-col gap-1.5">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label={t("from")} type="date" value={p.startsOn} onChange={(e) => p.setStartsOn(e.target.value)} error={p.errors.startsOn} />
          <Field label={t("to")} type="date" value={p.endsOn} min={p.startsOn} onChange={(e) => p.setEndsOn(e.target.value)} error={p.errors.endsOn} />
        </div>
        <span className="text-[13px] text-muted">{t("datesHint")}</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t("venue")} value={p.venue} onChange={(e) => p.setVenue(e.target.value)} error={p.errors.venue} placeholder={t("venuePlaceholder")} />
        <Field label={t("city")} value={p.city} onChange={(e) => p.setCity(e.target.value)} error={p.errors.city} placeholder={t("cityPlaceholder")} />
      </div>
      <CourtsEditor courts={p.courts} setCourts={p.setCourts} errors={p.errors} />
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t("firstMatch")} type="time" step={300} value={p.firstMatch} onChange={(e) => p.setFirstMatch(e.target.value)} error={p.errors.firstMatch} />
        <Field label={t("lastMatch")} type="time" step={300} value={p.lastMatch} onChange={(e) => p.setLastMatch(e.target.value)} error={p.errors.lastMatch} />
      </div>
    </>
  );
}

/** Terrains nommés librement : champs, × pour retirer (au moins 1), « + Ajouter un terrain ». */
export function CourtsEditor({
  courts,
  setCourts,
  errors,
}: {
  courts: string[];
  setCourts: (v: string[]) => void;
  errors: Record<string, string>;
}) {
  const t = useTranslations("tournament.wizard");
  const rename = (i: number, value: string) => setCourts(courts.map((c, j) => (j === i ? value : c)));
  const remove = (i: number) => courts.length > 1 && setCourts(courts.filter((_, j) => j !== i));
  const add = () => {
    let n = courts.length + 1;
    while (courts.some((c) => c.trim().toLowerCase() === t("courtDefault", { number: n }).toLowerCase())) n++;
    setCourts([...courts, t("courtDefault", { number: n })]);
  };
  const listError = errors.courts && !Object.keys(errors).some((k) => k.startsWith("courts.")) ? errors.courts : undefined;
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{t("courts")}</span>
        <span className="text-[13px] text-muted">{t("courtCount", { count: courts.length })}</span>
      </span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {courts.map((court, i) => (
          <span key={i} className={`flex items-center rounded-[14px] border bg-card ${errors[`courts.${i}`] ? "border-danger" : "border-field"}`}>
            <input
              value={court}
              onChange={(e) => rename(i, e.target.value)}
              aria-label={t("courtName", { number: i + 1 })}
              aria-invalid={!!errors[`courts.${i}`] || undefined}
              placeholder={t("courtNamePlaceholder")}
              className="h-[46px] min-w-0 grow rounded-[14px] bg-transparent pl-3.5 text-[15px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-placeholder"
            />
            <button
              type="button"
              onClick={() => remove(i)}
              disabled={courts.length <= 1}
              aria-label={court ? t("removeCourt", { court }) : t("removeThisCourt")}
              className="h-[46px] w-11 shrink-0 text-lg text-muted transition hover:text-danger disabled:opacity-30"
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={add}
        className="h-12 rounded-[14px] border-2 border-dashed border-field text-sm font-semibold text-accent transition hover:bg-accent/5"
      >
        + {t("addCourt")}
      </button>
      <FieldError message={listError ?? Object.entries(errors).find(([k]) => k.startsWith("courts."))?.[1]} />
      <span className="text-[13px] text-muted">{t("courtsHint")}</span>
    </div>
  );
}

function StepVisibility({
  visibility,
  setVisibility,
  displayName,
}: {
  visibility: Visibility;
  setVisibility: (v: Visibility) => void;
  displayName: string;
}) {
  const t = useTranslations("tournament.wizard");
  const i18n = useCoreI18n();
  const options: { value: Visibility; title: string; text: string }[] = [
    { value: "public", title: t("public"), text: t("publicHint") },
    { value: "private", title: t("private"), text: t("privateHint") },
  ];
  return (
    <>
      <h2 className="mt-1 font-display text-[26px]">{t("visibilityTitle")}</h2>
      <div role="radiogroup" aria-label={t("visibilityLabel")} className="flex flex-col gap-2.5">
        {options.map((o) => {
          const selected = visibility === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setVisibility(o.value)}
              className={`flex items-center gap-3.5 rounded-[18px] bg-card px-4 py-3.5 text-left transition ${selected ? "border-2 border-accent" : "border-2 border-transparent"}`}
            >
              <span aria-hidden className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${selected ? "border-accent" : "border-field"}`}>
                {selected && <span className="size-3 rounded-full bg-accent" />}
              </span>
              <span className="flex flex-col">
                <span className="font-semibold">{o.title}</span>
                <span className="text-[13px] text-muted">{o.text}</span>
              </span>
            </button>
          );
        })}
      </div>
      <h2 className="mt-2 font-display text-[26px]">{t("staffTitle")}</h2>
      <div className={card}>
        <div className="flex items-center gap-3 border-b border-line-subtle px-4 py-3.5">
          <span aria-hidden className="grid size-9 place-items-center rounded-full bg-accent font-display text-on-accent">
            {displayName.charAt(0).toUpperCase()}
          </span>
          <span className="flex flex-col">
            <span className="font-semibold">{t("you", { name: displayName })}</span>
            <span className="text-[13px] text-muted">{t("organizerRights")}</span>
          </span>
        </div>
        <button type="button" disabled className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-semibold text-accent disabled:opacity-60">
          + {t("invite")}
          <span className="shrink-0 rounded-full bg-foreground/8 px-2 py-0.5 text-xs text-muted">{i18n.t("common.soon")}</span>
        </button>
      </div>
      <p className="text-[13px] text-muted">{t("staffHint")}</p>
    </>
  );
}

function Recap(p: {
  name: string;
  sport: SportId;
  visibility: Visibility;
  startsOn: string;
  endsOn: string;
  venue: string;
  city: string;
  courtCount: number;
  firstMatch: string;
  lastMatch: string;
  goTo: (step: Step) => void;
}) {
  const t = useTranslations("tournament.wizard");
  const i18n = useCoreI18n();
  const visibility = p.visibility === "public" ? t("public") : t("private");
  const rows: { label: string; value: string; step: Step }[] = [
    { label: t("venue"), value: `${p.venue.trim()}, ${p.city.trim()}`, step: 2 },
    { label: t("courts"), value: t("recapCourts", { count: p.courtCount, first: p.firstMatch, last: p.lastMatch }), step: 2 },
    { label: t("recapVisibility"), value: t("recapVisibilityValue", { visibility }), step: 3 },
  ];
  const examples = isPlayersSport(p.sport) ? t("examplesPlayers") : t("examplesTeams");
  return (
    <>
      <div className="flex flex-col gap-1 rounded-[20px] bg-accent p-[18px] text-on-accent">
        <span className="text-xs font-semibold uppercase tracking-[1px] opacity-80">
          {sportLabel(i18n, p.sport)} · {visibility}
        </span>
        <span className="font-display text-[26px] leading-[1.1]">{p.name.trim()}</span>
        <span className="text-sm opacity-80">{formatDateRange(i18n, p.startsOn, p.endsOn)}</span>
      </div>
      <div className={card}>
        {rows.map((row, i) => (
          <button
            key={row.label}
            type="button"
            onClick={() => p.goTo(row.step)}
            className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left ${i < rows.length - 1 ? "border-b border-line-subtle" : ""}`}
          >
            <span className="flex flex-col">
              <span className="text-xs text-muted">{row.label}</span>
              <span className="font-semibold">{row.value}</span>
            </span>
            <span className="text-sm font-semibold text-accent">{i18n.t("common.edit")}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-3 rounded-[18px] bg-glow px-4 py-3.5">
        <span className="font-display text-xl text-accent" aria-hidden>
          →
        </span>
        <span className="text-sm">{t.rich("nextSteps", { examples, strong: (chunks) => <strong>{chunks}</strong> })}</span>
      </div>
    </>
  );
}
