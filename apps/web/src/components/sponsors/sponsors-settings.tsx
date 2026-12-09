"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type DragEvent } from "react";
import {
  SPONSORS_MAX,
  SPONSOR_LOGO_MAX_SIDE,
  SPONSOR_NAME_MAX,
  courtLabel,
  displayableUrl,
  sponsorFormSchema,
  translateMessage,
  type Sponsor,
  type SponsorDisplay,
  type SponsorPlace,
} from "@tournois/core";
import {
  deleteSponsor,
  getSponsorSettings,
  reorderSponsors,
  saveSponsor,
  saveSponsorDisplay,
  setCourtSponsor,
  setMainSponsor,
  type SponsorLogoFile,
  type SponsorSettings,
} from "@tournois/supabase";
import { FieldError, card, outlineButton, primaryPill, selectClass, smallFieldClass } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { prepareSponsorLogo } from "@/lib/media-image";
import { createClient } from "@/lib/supabase/client";
import { SponsorMark } from "./sponsor-mark";

const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml,.svg";
const PLACES: SponsorPlace[] = ["band", "screen", "header", "page", "visuals", "emails"];

type Draft = { id: string | null; name: string; url: string; logo: (SponsorLogoFile & { preview: string }) | "remove" | null; current: string | null };

/**
 * Réglages « Sponsors » (maquette Sponsors-Reglages) : liste ordonnable (glisser ⠿ ou flèches), ajout et
 * modification (logo préparé dans le navigateur, SVG converti en PNG ; nom ; lien https), retrait avec
 * confirmation, ★ sponsor principal (un seul), « Où les afficher » et terrains sponsorisés. Chaque action est
 * enregistrée aussitôt. Organisateur et co-organisateurs ; lecture seule pour les arbitres.
 */
export function SponsorsSettings({ tournamentId, initial, canEdit }: { tournamentId: string; initial: SponsorSettings; canEdit: boolean }) {
  const t = useTranslations("sponsors");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErrors, setDraftErrors] = useState<{ name?: string; url?: string }>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { sponsors } = data;
  const full = sponsors.length >= SPONSORS_MAX;

  /** Lance une action, recharge les réglages, affiche le résultat. */
  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setData(await getSponsorSettings(createClient(), tournamentId));
      if (success) setMessage({ tone: "success", text: success });
      return true;
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "errors.data.unknown") });
      // Ordre ou principal refusé : on revient à l'état enregistré.
      setData(await getSponsorSettings(createClient(), tournamentId).catch(() => data));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= sponsors.length || from === to) return;
    const next = [...sponsors];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setData({ ...data, sponsors: next });
    void run(() => reorderSponsors(createClient(), tournamentId, next.map((s) => s.id)));
  };

  const onDrop = (e: DragEvent, target: string) => {
    e.preventDefault();
    const from = sponsors.findIndex((s) => s.id === dragging);
    const to = sponsors.findIndex((s) => s.id === target);
    setDragging(null);
    if (from >= 0 && to >= 0) move(from, to);
  };

  const toggleMain = (s: Sponsor) => run(() => setMainSponsor(createClient(), tournamentId, s.isMain ? null : s.id));

  const remove = (s: Sponsor) => {
    if (!window.confirm(t("removeConfirm", { name: s.name }))) return;
    void run(() => deleteSponsor(createClient(), tournamentId, s.id), t("removed"));
  };

  const openDraft = (s: Sponsor | null) => {
    setMessage(null);
    setDraftErrors({});
    setDraft(s ? { id: s.id, name: s.name, url: s.url ?? "", logo: null, current: s.logoUrl } : { id: null, name: "", url: "", logo: null, current: null });
  };

  const pickLogo = async (file: File | undefined) => {
    if (!file || !draft) return;
    setMessage(null);
    try {
      const prepared = await prepareSponsorLogo(file);
      setDraft({ ...draft, logo: { body: prepared.blob, type: prepared.type, width: prepared.width, height: prepared.height, preview: URL.createObjectURL(prepared.blob) } });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "tournamentMedia.errors.readFailed") });
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const submit = async () => {
    if (!draft) return;
    const parsed = sponsorFormSchema.safeParse({ name: draft.name, url: draft.url });
    if (!parsed.success) {
      const errors: { name?: string; url?: string } = {};
      for (const issue of parsed.error.issues) errors[issue.path[0] as "name" | "url"] ??= translateMessage(i18n.t, issue.message);
      setDraftErrors(errors);
      return;
    }
    setDraftErrors({});
    const logo = draft.logo === "remove" ? "remove" : draft.logo ? { body: draft.logo.body, type: draft.logo.type, width: draft.logo.width, height: draft.logo.height } : undefined;
    const ok = await run(() => saveSponsor(createClient(), tournamentId, draft.id, parsed.data, logo), t("saved"));
    if (ok) setDraft(null);
  };

  const placeOn = (place: SponsorPlace) => (place === "screen" ? data.partnersScreen : data.display[place]);
  const togglePlace = (place: SponsorPlace) => {
    const display: SponsorDisplay = { ...data.display };
    let screen = data.partnersScreen;
    if (place === "screen") screen = !screen;
    else display[place] = !display[place];
    setData({ ...data, display, partnersScreen: screen });
    void run(() => saveSponsorDisplay(createClient(), tournamentId, display, screen));
  };

  const courtsOf = (id: string) => data.courts.filter((c) => c.sponsorId === id);
  const sharedCount = (sponsorId: string | null) => (sponsorId ? data.courts.filter((c) => c.sponsorId === sponsorId).length : 0);
  const sponsorName = (id: string | null) => sponsors.find((s) => s.id === id)?.name ?? null;
  const labelOf = (c: SponsorSettings["courts"][number]) => courtLabel(c.name, sponsorName(c.sponsorId), sharedCount(c.sponsorId) > 1);

  const toggle = (on: boolean) => (
    <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${on ? "justify-end bg-accent" : "justify-start bg-line"}`}>
      <span className="size-[22px] rounded-full bg-card" />
    </span>
  );
  const iconButton = "grid size-11 shrink-0 place-items-center rounded-full text-lg transition hover:bg-foreground/5 disabled:opacity-30";
  const previewLogo = draft?.logo && draft.logo !== "remove" ? draft.logo.preview : draft?.logo === "remove" ? null : draft?.current ?? null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t("intro")}</p>
      {!canEdit && <p className="rounded-[14px] border border-warning-line bg-warning-surface px-4 py-3 text-sm text-warning">{t("readOnly")}</p>}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-[14px] px-4 py-3 text-sm font-semibold ${message.tone === "error" ? "bg-danger/10 text-danger" : "bg-glow text-foreground"}`}>
          {message.text}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
        {/* Liste des sponsors */}
        <section className="flex min-w-0 flex-col gap-2" aria-labelledby="sponsors-list">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="sponsors-list" className="font-semibold">
              {t("title")}
            </h2>
            <span className="text-[13px] text-muted">{t("count", { count: sponsors.length, max: SPONSORS_MAX })}</span>
          </div>
          {sponsors.length === 0 && <p className={`${card} px-4 py-5 text-sm text-muted`}>{t("empty")}</p>}
          <ul className="flex flex-col gap-2">
            {sponsors.map((s, i) => {
              const courts = courtsOf(s.id);
              const sub = [s.url ? displayableUrl(s.url) : t("noLink"), ...courts.map((c) => c.name)].join(" · ");
              return (
                <li
                  key={s.id}
                  onDragOver={(e) => canEdit && dragging && e.preventDefault()}
                  onDrop={(e) => canEdit && onDrop(e, s.id)}
                  className={`flex flex-col gap-2.5 rounded-[18px] border-2 bg-card px-3.5 py-3 ${s.isMain ? "border-[#E8590C]" : "border-transparent"} ${dragging === s.id ? "opacity-50" : ""}`}
                >
                  <div className="flex items-center gap-2.5">
                    {canEdit && (
                      <span
                        draggable
                        onDragStart={(e) => {
                          setDragging(s.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragging(null)}
                        role="img"
                        aria-label={t("drag", { name: s.name })}
                        className="cursor-grab px-1 text-lg text-foreground/40 select-none active:cursor-grabbing"
                      >
                        ⠿
                      </span>
                    )}
                    <SponsorMark sponsor={s} decorative className="h-[46px] w-[72px] shrink-0 rounded-xl border border-line-subtle p-1" textClassName="text-[10px]" />
                    <span className="flex min-w-0 grow flex-col">
                      <span className="truncate font-semibold">{s.name}</span>
                      <span className="truncate text-xs text-muted">{sub}</span>
                    </span>
                    <button
                      type="button"
                      disabled={!canEdit || busy}
                      aria-pressed={s.isMain}
                      onClick={() => toggleMain(s)}
                      aria-label={s.isMain ? t("unsetMain", { name: s.name }) : t("setMain", { name: s.name })}
                      className={`${iconButton} text-[22px] ${s.isMain ? "text-[#E8590C]" : "text-foreground/25"}`}
                    >
                      ★
                    </button>
                  </div>
                  {(s.isMain || canEdit) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {s.isMain && <span className="rounded-[10px] bg-[#E8590C]/10 px-2.5 py-1 text-xs font-semibold text-[#B3440A]">{t("mainBadge")}</span>}
                      {canEdit && (
                        <span className="ml-auto flex items-center gap-1.5">
                          <button type="button" disabled={busy || i === 0} onClick={() => move(i, i - 1)} aria-label={t("moveUp", { name: s.name })} className={iconButton}>
                            ↑
                          </button>
                          <button type="button" disabled={busy || i === sponsors.length - 1} onClick={() => move(i, i + 1)} aria-label={t("moveDown", { name: s.name })} className={iconButton}>
                            ↓
                          </button>
                          <button type="button" disabled={busy} onClick={() => openDraft(s)} aria-label={t("editNamed", { name: s.name })} className="min-h-9 rounded-full border border-field px-3.5 text-[13px] font-semibold hover:bg-foreground/5">
                            {t("edit")}
                          </button>
                          <button type="button" disabled={busy} onClick={() => remove(s)} aria-label={t("removeNamed", { name: s.name })} className="min-h-9 rounded-full border border-field px-3.5 text-[13px] font-semibold text-danger hover:bg-foreground/5">
                            {t("remove")}
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {canEdit && !draft && (
            <button
              type="button"
              disabled={busy || full}
              onClick={() => openDraft(null)}
              className="h-12 rounded-full border-[1.5px] border-dashed border-foreground/40 font-semibold text-accent transition hover:bg-foreground/5 disabled:opacity-50"
            >
              {t("add")}
            </button>
          )}
          {full && canEdit && <p className="text-xs text-muted">{t("limit", { max: SPONSORS_MAX })}</p>}
          {canEdit && <p className="text-xs text-muted">{t("listHint")}</p>}

          {/* Ajout / modification */}
          {draft && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className={`${card} flex flex-col gap-3 border-2 border-accent px-4 py-4`}
              aria-labelledby="sponsor-form-title"
            >
              <h3 id="sponsor-form-title" className="font-display text-lg">
                {draft.id ? t("editTitle") : t("addTitle")}
              </h3>
              <div className="flex items-center gap-3">
                <SponsorMark
                  sponsor={{ name: draft.name || t("namePlaceholder"), logoUrl: previewLogo }}
                  className="h-[72px] w-[148px] shrink-0 rounded-2xl border border-line-subtle p-2"
                  textClassName="text-sm"
                />
                <span className="flex flex-col gap-1.5">
                  <span className="flex flex-wrap gap-2">
                    <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} data-testid="sponsor-logo-input" />
                    <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="min-h-10 rounded-full border border-field bg-card px-4 text-[13px] font-semibold hover:bg-foreground/5">
                      {previewLogo ? t("changeLogo") : t("chooseLogo")}
                    </button>
                    {previewLogo && (
                      <button type="button" disabled={busy} onClick={() => setDraft({ ...draft, logo: draft.current ? "remove" : null })} className="min-h-10 rounded-full border border-field bg-card px-4 text-[13px] font-semibold text-danger hover:bg-foreground/5">
                        {t("removeLogo")}
                      </button>
                    )}
                  </span>
                  <span className="text-xs text-muted">{previewLogo ? t("logoHint", { size: SPONSOR_LOGO_MAX_SIDE }) : t("noLogo")}</span>
                </span>
              </div>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                {t("name")}
                <input
                  value={draft.name}
                  maxLength={SPONSOR_NAME_MAX}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={t("namePlaceholder")}
                  aria-invalid={!!draftErrors.name}
                  aria-describedby={draftErrors.name ? "sponsor-name-error" : undefined}
                  className={smallFieldClass}
                  autoFocus
                />
                <FieldError id="sponsor-name-error" message={draftErrors.name} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                {t("url")}
                <input
                  value={draft.url}
                  inputMode="url"
                  type="text"
                  onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                  placeholder={t("urlPlaceholder")}
                  aria-invalid={!!draftErrors.url}
                  aria-describedby={draftErrors.url ? "sponsor-url-error" : "sponsor-url-hint"}
                  className={smallFieldClass}
                />
                <FieldError id="sponsor-url-error" message={draftErrors.url} />
                {!draftErrors.url && (
                  <span id="sponsor-url-hint" className="text-xs font-normal text-muted">
                    {t("urlHint")}
                  </span>
                )}
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={busy} onClick={() => setDraft(null)} className={outlineButton}>
                  {t("cancel")}
                </button>
                <button type="submit" disabled={busy} className={primaryPill}>
                  {busy ? t("saving") : t("save")}
                </button>
              </div>
            </form>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-4">
          {/* Où les afficher */}
          <section className={`${card} flex flex-col px-4 py-1.5`} aria-labelledby="sponsor-places">
            <h2 id="sponsor-places" className="pt-2.5 pb-1 font-semibold">
              {t("places.title")}
            </h2>
            {PLACES.map((place) => {
              const on = placeOn(place);
              return (
                <button
                  key={place}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  disabled={!canEdit || busy}
                  onClick={() => togglePlace(place)}
                  className="flex min-h-[58px] items-center gap-3 border-t border-line-subtle py-1.5 text-left disabled:opacity-60"
                >
                  <span className="flex grow flex-col">
                    <span className="text-[15px] font-semibold">{t(`places.${place}.name`)}</span>
                    <span className="text-xs text-muted">{t(`places.${place}.hint`)}</span>
                  </span>
                  {toggle(on)}
                </button>
              );
            })}
          </section>

          {/* Terrains sponsorisés */}
          <section className={`${card} flex flex-col gap-2.5 px-4 py-3.5`} aria-labelledby="sponsor-courts">
            <h2 id="sponsor-courts" className="font-semibold">
              {t("courts.title")}
            </h2>
            <p className="text-xs text-muted">{t("courts.hint")}</p>
            {sponsors.length === 0 && <p className="text-[13px] text-muted">{t("courts.noSponsors")}</p>}
            {data.courts.map((c) => (
              <label key={c.id} className="flex flex-col gap-1 rounded-[14px] border border-line-subtle bg-background px-3 py-2">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-semibold">{c.name}</span>
                  <span className={`truncate text-[13px] ${c.sponsorId ? "font-semibold text-foreground" : "text-muted"}`}>{c.sponsorId ? labelOf(c) : t("courts.none")}</span>
                </span>
                <select
                  value={c.sponsorId ?? ""}
                  disabled={!canEdit || busy || sponsors.length === 0}
                  aria-label={t("courts.label", { court: c.name })}
                  onChange={(e) => {
                    const sponsorId = e.target.value || null;
                    setData({ ...data, courts: data.courts.map((x) => (x.id === c.id ? { ...x, sponsorId } : x)) });
                    void run(() => setCourtSponsor(createClient(), c.id, sponsorId));
                  }}
                  className={selectClass}
                >
                  <option value="">{t("courts.none")}</option>
                  {sponsors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>

          <p className="rounded-2xl bg-glow px-3.5 py-3 text-[13px]">{t("plan")}</p>
        </div>
      </div>
    </div>
  );
}
