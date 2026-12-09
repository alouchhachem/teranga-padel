"use client";

import { useTranslations } from "next-intl";

/** Heure sur 24 h au pas de 5 minutes (deux listes : heures, minutes), indépendante de la langue du navigateur. */
export function TimeField({ label, value, onChange, strong }: { label: string; value: number; onChange: (minutes: number) => void; strong?: boolean }) {
  const t = useTranslations("planning");
  const h = Math.floor(value / 60) % 24;
  const m = value % 60;
  const cls = `h-full min-w-0 appearance-none bg-transparent px-1.5 text-center text-[15px] font-semibold outline-none`;
  return (
    <span
      role="group"
      aria-label={label}
      className={`flex h-11 items-center justify-center rounded-xl bg-background ${strong ? "border-2 border-accent" : "border border-field"}`}
    >
      <select aria-label={t("hourOf", { label })} value={h} onChange={(e) => onChange(Number(e.target.value) * 60 + m)} className={cls}>
        {Array.from({ length: 24 }, (_, i) => (
          <option key={i} value={i}>
            {String(i).padStart(2, "0")}
          </option>
        ))}
      </select>
      :
      <select aria-label={t("minuteOf", { label })} value={m - (m % 5)} onChange={(e) => onChange(h * 60 + Number(e.target.value))} className={cls}>
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={i * 5}>
            {String(i * 5).padStart(2, "0")}
          </option>
        ))}
      </select>
    </span>
  );
}
