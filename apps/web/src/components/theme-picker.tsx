"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { THEME_PREFERENCES, themePreferenceText } from "@tournois/core";
import { ThemeSwatch } from "@/components/theme-swatch";
import { useCoreI18n } from "@/lib/i18n";
import {
  readThemePreference,
  saveThemePreference,
  subscribeThemePreference,
} from "@/lib/theme-store";

/** Rendu serveur : préférence inconnue (elle vit dans le navigateur) → aucune case cochée. */
const getServerPreference = () => null;

/** Liste des thèmes (boutons radio). Le choix s'applique immédiatement à tout le site. */
export function ThemePicker() {
  const t = useTranslations("appearance");
  const i18n = useCoreI18n();
  const preference = useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    getServerPreference,
  );

  return (
    <fieldset>
      <legend className="mb-3 text-[13px] font-semibold tracking-[1px] text-muted uppercase">{t("themeLegend")}</legend>
      <div className="space-y-2.5">
        {THEME_PREFERENCES.map((id) => {
          const selected = id === preference;
          const option = themePreferenceText(i18n, id);
          return (
            <label
              key={id}
              className={`flex cursor-pointer items-center gap-3.5 rounded-[18px] border-2 bg-card p-3 transition hover:brightness-[0.98] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${selected ? "border-accent" : "border-transparent"}`}
            >
              <input
                type="radio"
                name="theme"
                value={id}
                checked={selected}
                onChange={() => saveThemePreference(id)}
                className="sr-only"
              />
              <ThemeSwatch preference={id} />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold">{option.name}</span>
                <span className="block text-[13px] text-muted">{option.description}</span>
              </span>
              <span
                aria-hidden
                className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${selected ? "border-accent" : "border-line"}`}
              >
                {selected && <span className="size-3 rounded-full bg-accent" />}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
