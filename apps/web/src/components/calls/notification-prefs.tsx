"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { getDataErrorMessage, saveNotificationPrefs, type NotificationPrefs } from "@tournois/supabase";
import { Switch } from "@/components/tournament/controls";
import { InfoBox } from "@/components/tournament/ui";
import { useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

/** Notifications de l'app et e-mail de secours (page compte du site ; l'app a les mêmes réglages). */
export function NotificationPrefsForm({ userId, initial, devices }: { userId: string; initial: NotificationPrefs; devices: number }) {
  const t = useTranslations("calls.prefs");
  const errorText = useErrorText();
  const [prefs, setPrefs] = useState(initial);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (next: NotificationPrefs) => {
    const before = prefs;
    setPrefs(next);
    try {
      setPrefs(await saveNotificationPrefs(createClient(), userId, next));
      setStatus({ ok: true, text: t("saved") });
    } catch (e) {
      setPrefs(before);
      setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Switch checked={prefs.push} onChange={(push) => void save({ ...prefs, push })} label={t("pushLabel")} hint={t("pushHint")} />
      <Switch checked={prefs.email} onChange={(email) => void save({ ...prefs, email })} label={t("emailLabel")} hint={t("emailHint")} />
      <InfoBox>
        <span className="flex flex-col gap-1">
          <span>{t("web")}</span>
          <span className="font-semibold">{t("devices", { count: devices })}</span>
        </span>
      </InfoBox>
      {status && (
        <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-accent" : "text-danger"}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}
