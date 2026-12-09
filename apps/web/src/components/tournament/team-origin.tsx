"use client";

import { useTranslations } from "next-intl";
import { teamOriginLabel, type TeamContact, type TeamOrigin } from "@tournois/core";
import { useCoreI18n } from "@/lib/i18n";

/*
 * Origine d'une équipe et contact (maquette Inscription-Orga) : visibles seulement de l'organisateur et des
 * co-organisateurs — la base ne renvoie rien aux autres (`get_team_contacts`), ces éléments ne s'affichent alors pas.
 */

const TONES: Record<Exclude<TeamOrigin, "manual">, string> = {
  guest: "bg-warning-surface text-warning",
  account: "bg-glow text-accent",
  linked: "bg-glow text-accent",
};

/** Étiquette « Sans compte » / « Compte » / « Sans compte → compte créé » (rien pour une saisie manuelle). */
export function OriginBadge({ origin }: { origin: TeamOrigin | null | undefined }) {
  const i18n = useCoreI18n();
  if (!origin || origin === "manual") return null;
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${TONES[origin]}`}>{teamOriginLabel(i18n, origin)}</span>;
}

/** « ✉ awa@exemple.com · ☎ +221… », « ✉ via son compte · ☎ — », « ✉ … (rattachée à son compte) ». */
export function ContactLine({ contact }: { contact: Partial<TeamContact> & { origin: TeamOrigin | null | undefined } }) {
  const t = useTranslations("registration.contacts");
  if (!contact.origin || contact.origin === "manual") {
    return contact.phone ? (
      <span className="text-xs text-muted">
        <span aria-label={t("phoneLabel")}>☎</span> {contact.phone}
      </span>
    ) : null;
  }
  const email =
    contact.origin === "account" ? t("viaAccount") : contact.origin === "linked" && contact.email ? t("linkedEmail", { email: contact.email }) : contact.email ?? "—";
  return (
    <span className="text-xs break-words text-muted">
      <span aria-label={t("emailLabel")}>✉</span>{" "}
      {contact.origin === "guest" && contact.email ? (
        <a href={`mailto:${contact.email}`} className="hover:underline">
          {email}
        </a>
      ) : (
        email
      )}
      {contact.origin !== "linked" && (
        <>
          {" · "}
          <span aria-label={t("phoneLabel")}>☎</span>{" "}
          {contact.phone ? (
            <a href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`} className="hover:underline">
              {contact.phone}
            </a>
          ) : (
            "—"
          )}
        </>
      )}
    </span>
  );
}

/** Rappel sous une liste qui contient une équipe sans compte, et mention de confidentialité des contacts. */
export function GuestTeamsNote({ hasGuest, hasContacts }: { hasGuest: boolean; hasContacts: boolean }) {
  const t = useTranslations("registration.contacts");
  if (!hasGuest && !hasContacts) return null;
  return (
    <div className="flex flex-col gap-2">
      {hasGuest && (
        <p className="rounded-[14px] bg-warning-surface px-3.5 py-3 text-[13px]">{t.rich("guestReminder", { b: (chunks) => <strong>{chunks}</strong> })}</p>
      )}
      {hasContacts && <p className="text-xs text-muted">{t("privateNote")}</p>}
    </div>
  );
}
