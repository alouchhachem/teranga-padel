"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import {
  FEEDBACK_ICONS,
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_SCREENSHOT_TYPES,
  screenshotError,
  screenshotPath,
  type FeedbackContext,
  type FeedbackKind,
} from "@tournois/core";
import { removeFeedbackScreenshot, uploadFeedbackScreenshot } from "@tournois/supabase";
import { bigPrimaryButton, fieldClass } from "@/components/tournament/ui";
import { useErrorText } from "@/lib/i18n";
import { submitFeedbackAction } from "@/lib/feedback-actions";
import { createClient } from "@/lib/supabase/client";

/** Navigateur et système, en clair (« Chrome · macOS ») : rien d'autre de l'appareil n'est envoyé. */
function browserSummary(ua: string): string {
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" · ");
}

/**
 * Formulaire « Suggestions et problèmes » (maquette Retours-App) : type, message, capture d'écran
 * (problème seulement : déposée dans le dossier du compte, bucket privé), « Me répondre par e-mail »,
 * contexte technique joint automatiquement ; puis remerciement.
 */
export function FeedbackForm({
  userId,
  email,
  route,
  tournament,
}: {
  userId: string;
  email: string;
  /** Page d'où l'on vient */
  route: string;
  tournament: { id: string; name: string } | null;
}) {
  const t = useTranslations("feedback");
  const locale = useLocale();
  const errorText = useErrorText();
  const [kind, setKind] = useState<FeedbackKind>("idea");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [replyByEmail, setReplyByEmail] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const pick = (f: File | null) => {
    setFileError(null);
    if (!f) return setFile(null);
    const problem = screenshotError(f);
    if (problem) {
      setFileError(problem);
      setFile(null);
    } else setFile(f);
  };

  const send = async () => {
    setError(null);
    setPending(true);
    const supabase = createClient();
    let path: string | null = null;
    try {
      if (kind === "bug" && file) {
        const target = screenshotPath(userId, crypto.randomUUID(), file.type);
        if (target) path = await uploadFeedbackScreenshot(supabase, target, file, file.type);
      }
      const context: FeedbackContext = {
        route,
        platform: "web",
        appVersion: "",
        locale,
        tournamentId: tournament?.id ?? null,
        tournamentName: tournament?.name ?? null,
        device: browserSummary(navigator.userAgent),
      };
      const result = await submitFeedbackAction({ kind, message, replyByEmail, screenshotPath: path, context });
      if (!result.ok) {
        if (path) await removeFeedbackScreenshot(supabase, path);
        setError(errorText(result.fieldErrors ? Object.values(result.fieldErrors)[0] : (result.error ?? "feedback.form.failed")));
        return;
      }
      setSent(true);
      setMessage("");
      setFile(null);
    } catch (e) {
      if (path) await removeFeedbackScreenshot(supabase, path);
      setError(errorText(e instanceof Error ? e.message : "feedback.form.failed"));
    } finally {
      setPending(false);
    }
  };

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[22px] bg-card px-6 py-10 text-center" role="status">
        <span aria-hidden className="grid size-20 place-items-center rounded-full bg-glow text-4xl">
          🙏
        </span>
        <h2 className="font-display text-2xl">{t("thanks.title")}</h2>
        <p className="text-[15px] text-muted">{t("thanks.text")}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <a href="#mes-demandes" className="flex h-11 items-center rounded-full bg-accent px-5 text-sm font-semibold text-on-accent hover:brightness-110">
            {t("thanks.mine")}
          </a>
          <button type="button" onClick={() => setSent(false)} className="h-11 rounded-full border border-field px-5 text-sm font-semibold hover:bg-foreground/5">
            {t("thanks.another")}
          </button>
        </div>
      </div>
    );
  }

  const tooShort = message.trim().length < 5;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooShort && !pending) void send();
      }}
    >
      <div role="radiogroup" aria-label={t("form.kindLabel")} className="flex flex-col gap-2">
        {FEEDBACK_KINDS.map((k) => {
          const on = kind === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setKind(k)}
              className={`flex flex-col items-start gap-0.5 rounded-[16px] border-2 bg-card px-4 py-3 text-left transition ${on ? "border-accent" : "border-transparent hover:border-line"}`}
            >
              <span className="font-semibold">
                {FEEDBACK_ICONS[k]} {t("kinds.label", { kind: k })}
              </span>
              <span className="text-[13px] text-muted">{t("kinds.hint", { kind: k })}</span>
            </button>
          );
        })}
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t("form.message")}
        <textarea
          required
          rows={6}
          value={message}
          maxLength={FEEDBACK_MESSAGE_MAX}
          placeholder={t("form.placeholder", { kind })}
          onChange={(e) => setMessage(e.target.value)}
          className={`${fieldClass} h-auto min-h-[130px] py-3 text-[15px] leading-normal font-normal`}
        />
        <span className="self-end text-xs font-normal text-muted">{t("form.counter", { count: message.length, max: FEEDBACK_MESSAGE_MAX })}</span>
      </label>
      {kind === "bug" && (
        <div className="flex flex-col gap-1">
          <input ref={input} type="file" accept={FEEDBACK_SCREENSHOT_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          <button
            type="button"
            onClick={() => {
              if (file) {
                setFile(null);
                if (input.current) input.current.value = "";
              } else input.current?.click();
            }}
            className="flex h-12 items-center gap-2.5 rounded-[16px] border border-dashed border-field bg-card px-4 text-left font-semibold hover:bg-foreground/3"
          >
            <span aria-hidden>📎</span>
            <span className="truncate">{file ? t("form.remove", { name: file.name }) : t("form.attach")}</span>
          </button>
          <span className={`text-xs ${fileError ? "text-danger" : "text-muted"}`} role={fileError ? "alert" : undefined}>
            {fileError ? errorText(fileError) : t("form.screenshotHint")}
          </span>
        </div>
      )}
      <button type="button" role="switch" aria-checked={replyByEmail} onClick={() => setReplyByEmail((v) => !v)} className="flex items-center gap-3 rounded-[16px] bg-card px-4 py-3 text-left">
        <span className="flex grow flex-col">
          <span className="font-semibold">{t("form.replyByEmail")}</span>
          <span className="text-[13px] text-muted">{email}</span>
        </span>
        <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${replyByEmail ? "justify-end bg-accent" : "justify-start bg-line"}`}>
          <span className="size-[22px] rounded-full bg-background" />
        </span>
      </button>
      {tournament && <span className="text-xs text-muted">{t("form.tournament", { name: tournament.name })}</span>}
      <span className="text-xs text-muted">{t("form.contextNoteWeb")}</span>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={tooShort || pending} className={bigPrimaryButton}>
        {pending ? t("form.sending") : t("form.send")}
      </button>
    </form>
  );
}
