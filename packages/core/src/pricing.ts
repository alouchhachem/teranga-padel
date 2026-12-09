/**
 * Offres Teranga Padel, affichées sur la page « Tarifs » du site.
 * Prix en euros TTC ; `null` = sur devis. Les textes (nom, étiquette, description, fonctionnalités,
 * bouton) sont dans les messages : `core.plans.<id>.…` (voir `planText`).
 */
import { intlTag, type CoreI18n } from "./i18n";

export type PlanBilling = "event" | "year";

export type Plan = {
  id: "decouverte" | "competition" | "elite" | "saison" | "federation";
  billing: PlanBilling;
  price: number | null;
  /** Fonctionnalités listées, dans l'ordre (`core.plans.<id>.features.<feature>`). */
  features: readonly string[];
  /** Offre mise en avant. */
  highlighted?: boolean;
  /** Plafond d'équipes par tournoi (`null` = illimité). */
  maxTeams: number | null;
  /** Plafond de tournois par an pour un abonnement (`null` = illimité). */
  maxTournamentsPerYear?: number | null;
};

export const PLANS: readonly Plan[] = [
  { id: "decouverte", billing: "event", price: 0, features: ["teams", "registration", "pools", "live"], maxTeams: 8 },
  { id: "competition", billing: "event", price: 35, features: ["teams", "branding", "staff", "sponsors"], highlighted: true, maxTeams: 60 },
  { id: "elite", billing: "event", price: 100, features: ["teams", "liveScoring", "calls"], maxTeams: null },
  {
    id: "saison",
    billing: "year",
    price: 300,
    features: ["tournaments", "teams", "renewal", "fairUse"],
    highlighted: true,
    maxTeams: null,
    maxTournamentsPerYear: 30,
  },
  { id: "federation", billing: "year", price: null, features: ["tournaments", "support"], maxTeams: null, maxTournamentsPerYear: null },
];

export function plansFor(billing: PlanBilling): Plan[] {
  return PLANS.filter((plan) => plan.billing === billing);
}

/** Textes d'une offre dans la langue de l'utilisateur. */
export function planText(i18n: CoreI18n, plan: Plan) {
  const { t } = i18n;
  const base = `core.plans.${plan.id}`;
  return {
    /** Nom de l'offre (« Découverte », « Discovery »…). */
    name: t(`${base}.name`),
    /** Étiquette courte (« Le plus choisi »…). */
    tag: t(`${base}.tag`),
    description: t(`${base}.description`),
    /** Titre au-dessus de la liste (« Fonctionnalités clés », « Tout dans …, plus »). */
    featuresTitle: t(`${base}.featuresTitle`),
    features: plan.features.map((feature) => ({
      label: t(`${base}.features.${feature}.label`),
      detail: t(`${base}.features.${feature}.detail`),
    })),
    cta: t(`${base}.cta`),
  };
}

/** Montant en euros au format de la langue : « 35 € », « €35 », « 35,00 € » n'est jamais affiché. */
export function formatEuros(locale: string, amount: number): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Prix affiché : « Gratuit », « 35 € », « Sur demande ». */
export function formatPlanPrice(i18n: CoreI18n, plan: Plan): string {
  if (plan.price === null) return i18n.t("core.plans.onRequest");
  if (plan.price === 0) return i18n.t("core.plans.free");
  return formatEuros(i18n.locale, plan.price);
}
