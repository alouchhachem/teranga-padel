/**
 * Dates des tournois : chaînes ISO « AAAA-MM-JJ » (type SQL `date`) et heures « HH:MM ».
 * Calculs en UTC pour ne pas dépendre du fuseau de l'appareil ; libellés dans la langue de
 * l'utilisateur via Intl.DateTimeFormat (fuseau UTC : la date ne glisse jamais d'un jour).
 */
import { intlTag, type CoreI18n } from "./i18n";

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Formateur Intl en UTC, mis en cache (sa création est coûteuse sur mobile). */
function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const tag = intlTag(locale);
  const id = `${tag}|${JSON.stringify(options)}`;
  let format = formatters.get(id);
  if (!format) {
    format = new Intl.DateTimeFormat(tag, { timeZone: "UTC", ...options });
    formatters.set(id, format);
  }
  return format;
}

const fmt = (locale: string, iso: string, options: Intl.DateTimeFormatOptions) =>
  dateFormat(locale, options).format(parseIsoDate(iso));

const upperFirst = (locale: string, text: string) => text.charAt(0).toLocaleUpperCase(intlTag(locale)) + text.slice(1);

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** « 2026-11-09 » est une date réelle. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return toIsoDate(date) === value;
}

export function parseIsoDate(value: string): Date {
  const match = ISO_DATE.exec(value);
  if (!match) return new Date(Number.NaN);
  return new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Date du jour (fuseau de l'appareil) au format ISO. */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDate(date);
}

/** Nombre de jours de `from` à `to` (0 si même jour). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / 86_400_000);
}

/** Tous les jours de `from` à `to` inclus. */
export function eachDay(from: string, to: string): string[] {
  const n = daysBetween(from, to);
  return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

/** « lun. 9 nov. 2026 » (sans l'année si `year` est faux). */
export function formatDateShort(locale: string, iso: string, year = true): string {
  return fmt(locale, iso, { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
}

/** « Samedi 14 novembre » */
export function formatDateLong(locale: string, iso: string, year = false): string {
  return upperFirst(locale, fmt(locale, iso, { weekday: "long", day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}) }));
}

/** « samedi 14 novembre », « Saturday 14 November » : dans une phrase (sans majuscule ajoutée). */
export function formatDateDay(locale: string, iso: string): string {
  return fmt(locale, iso, { weekday: "long", day: "numeric", month: "long" });
}

/** « Novembre 2026 » (en-tête d'un calendrier). */
export function formatMonth(locale: string, year: number, monthIndex: number): string {
  return upperFirst(locale, dateFormat(locale, { month: "long", year: "numeric" }).format(new Date(Date.UTC(year, monthIndex, 1))));
}

/** Initiales des jours, du lundi au dimanche (« L M M J V S D »). */
export function weekdayInitials(locale: string): string[] {
  const format = dateFormat(locale, { weekday: "narrow" });
  // Le 16 novembre 2026 est un lundi.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2026, 10, 16 + i))).toLocaleUpperCase(intlTag(locale)));
}

/**
 * Période lisible :
 * « Du lun. 9 au dim. 22 novembre 2026 », « Du lun. 30 nov. au mar. 1 déc. 2026 », « Le sam. 14 novembre 2026 ».
 * `year` faux : sans l'année. `inline` : au milieu d'une phrase (« … à répartir du lun. 9 au … »).
 */
export function formatDateRange(i18n: CoreI18n, from: string, to: string, year = true, inline = false): string {
  const { locale, t } = i18n;
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  const y = year ? ({ year: "numeric" } as const) : {};
  if (from === to) {
    const date = fmt(locale, from, { weekday: "short", day: "numeric", month: "long", ...y });
    return t(inline ? "core.dates.singleInline" : "core.dates.single", { date });
  }
  let left: string;
  let right: string;
  if (a.getUTCFullYear() !== b.getUTCFullYear()) {
    left = formatDateShort(locale, from, year);
    right = formatDateShort(locale, to, year);
  } else if (a.getUTCMonth() === b.getUTCMonth()) {
    left = fmt(locale, from, { weekday: "short", day: "numeric" });
    right = fmt(locale, to, { weekday: "short", day: "numeric", month: "long", ...y });
  } else {
    left = fmt(locale, from, { weekday: "short", day: "numeric", month: "short" });
    right = fmt(locale, to, { weekday: "short", day: "numeric", month: "short", ...y });
  }
  return t(inline ? "core.dates.rangeInline" : "core.dates.range", { from: left, to: right });
}

/** « lun. 9 → dim. 15 nov. » (cartes des tableaux). */
export function formatDateArrow(locale: string, from: string, to: string): string {
  if (from === to) return formatDateShort(locale, from, false);
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  const left =
    a.getUTCMonth() === b.getUTCMonth() ? fmt(locale, from, { weekday: "short", day: "numeric" }) : formatDateShort(locale, from, false);
  return `${left} → ${formatDateShort(locale, to, false)}`;
}

/**
 * Semaines (lundi → dimanche) couvertes par une période, bornées à la période :
 * sert aux raccourcis « Semaine 1 », « Semaine 2 » du choix de période d'un tableau (voir `weekLabel`).
 */
export function tournamentWeeks(from: string, to: string): { index: number; start: string; end: string }[] {
  const weeks: { index: number; start: string; end: string }[] = [];
  let start = from;
  while (daysBetween(start, to) >= 0) {
    const weekday = (parseIsoDate(start).getUTCDay() + 6) % 7; // 0 = lundi
    const sunday = addDays(start, 6 - weekday);
    const end = daysBetween(sunday, to) >= 0 ? sunday : to;
    weeks.push({ index: weeks.length + 1, start, end });
    start = addDays(end, 1);
  }
  return weeks;
}

/** « Semaine 2 » */
export function weekLabel(i18n: CoreI18n, index: number): string {
  return i18n.t("core.dates.week", { index });
}

/** Jour n (1 = premier jour) sur le total, ou null hors de la période. */
export function tournamentDayIndex(from: string, to: string, today: string): { day: number; total: number } | null {
  const total = daysBetween(from, to) + 1;
  const day = daysBetween(from, today) + 1;
  return day >= 1 && day <= total ? { day, total } : null;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** « 08:30 » valide (les secondes éventuelles de Postgres sont acceptées : « 08:30:00 »). */
export function isTime(value: unknown): value is string {
  return typeof value === "string" && TIME.test(value.slice(0, 5)) && (value.length === 5 || /^:\d\d$/.test(value.slice(5)));
}

/** « 08:30:00 » → « 08:30 » */
export function formatTime(value: string): string {
  return value.slice(0, 5);
}

export function timeToMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}
