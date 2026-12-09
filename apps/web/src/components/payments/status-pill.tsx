"use client";

import { paymentStatusLabel, type PaymentStatus } from "@tournois/core";
import { useCoreI18n } from "@/lib/i18n";

/** Couleur de chaque statut (maquette : vert payé, orange partiel, rouge pas payé ; offert en neutre). */
export const STATUS_TONES: Record<PaymentStatus | "refund", string> = {
  paid: "bg-glow text-accent",
  partial: "border border-warning-line bg-warning-surface text-warning",
  unpaid: "bg-danger/10 text-danger",
  waived: "bg-foreground/8 text-muted",
  refund: "border border-warning-line bg-warning-surface text-warning",
};

/** Pastille « Payé / Partiel / Pas payé / Offert ». */
export function StatusPill({ status, small = false, label }: { status: PaymentStatus | "refund"; small?: boolean; label?: string }) {
  const i18n = useCoreI18n();
  const text = status === "refund" ? i18n.t("core.payments.status.refund") : paymentStatusLabel(i18n, status);
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full font-semibold whitespace-nowrap ${small ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-[13px]"} ${STATUS_TONES[status]}`}
      title={label}
    >
      {text}
    </span>
  );
}
