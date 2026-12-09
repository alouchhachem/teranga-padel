import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  formatLegalDate,
  formatPlanPrice,
  LEGAL_DOCS,
  LEGAL_INFO,
  LEGAL_LINK_TAGS,
  LEGAL_PATHS,
  legalSections,
  legalValues,
  PLANS,
  planText,
  type LegalDoc,
  type LegalSection,
} from "@tournois/core";
import { GlowBackground } from "@/components/glow-background";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";

type Chunks = (chunks: ReactNode) => ReactNode;
/** Accès aux clés construites dynamiquement (`docs.terms.sections.account.p2`). */
type LegalT = {
  (key: string, values?: Record<string, string>): string;
  rich: (key: string, values: Record<string, string | Chunks>) => ReactNode;
  raw: (key: string) => unknown;
};

const LINK = "font-medium text-accent underline underline-offset-2 hover:no-underline";

/** Balises des textes légaux : gras, e-mail de contact, liens vers les autres pages et sites officiels. */
function richTags(): Record<string, Chunks> {
  const tags: Record<string, Chunks> = {
    b: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
    mail: (chunks) => (
      <a href={`mailto:${LEGAL_INFO.email}`} className={LINK}>
        {chunks}
      </a>
    ),
  };
  for (const [tag, target] of Object.entries(LEGAL_LINK_TAGS)) {
    if ("url" in target) {
      tags[tag] = (chunks) => (
        <a href={target.url} target="_blank" rel="noopener noreferrer" className={LINK}>
          {chunks}
        </a>
      );
    } else {
      const href = "doc" in target ? LEGAL_PATHS[target.doc] : target.web;
      tags[tag] = (chunks) => (
        <Link href={href} className={LINK}>
          {chunks}
        </Link>
      );
    }
  }
  return tags;
}

/**
 * Page légale du site (mentions légales, conditions d'utilisation, conditions de vente, confidentialité) :
 * onglets entre les documents, date de mise à jour, sommaire avec ancres, sections numérotées.
 * Textes : messages `legal.docs.<doc>` ; informations de l'éditeur : `LEGAL_INFO` (@tournois/core).
 */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  const t = useTranslations("legal") as unknown as LegalT;
  const i18n = useCoreI18n();
  const base = `docs.${doc}`;
  const sections = legalSections(t.raw(`${base}.sections`));
  const values = { ...legalValues(t("ui.placeholder")), ...richTags() };
  const text = (key: string) => t.rich(key, values);
  const title = (section: LegalSection) => t(`${base}.sections.${section.id}.title`);

  const toc = (
    <ol className="space-y-1.5 text-sm">
      {sections.map((section, index) => (
        <li key={section.id}>
          <a href={`#${section.id}`} className="flex gap-2 rounded-lg px-2 py-1 text-muted transition hover:bg-foreground/5 hover:text-foreground">
            <span className="w-5 shrink-0 text-right tabular-nums">{index + 1}.</span>
            <span>{title(section)}</span>
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <div className="relative">
        <GlowBackground variant="section" />
        <SiteHeader />
        <main id="haut" className="relative mx-auto w-full max-w-6xl px-4 pt-6 pb-20 sm:px-6 sm:pt-10">
          <nav aria-label={t("ui.otherDocs")} className="flex flex-wrap gap-2">
            {LEGAL_DOCS.map((d) => (
              <Link
                key={d}
                href={LEGAL_PATHS[d]}
                aria-current={d === doc ? "page" : undefined}
                className={`rounded-full border px-3.5 py-1.5 text-sm whitespace-nowrap transition ${
                  d === doc ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-foreground/5 hover:text-foreground"
                }`}
              >
                {t(`links.${d}`)}
              </Link>
            ))}
          </nav>

          <header className="mt-8 max-w-3xl">
            <h1 className="font-display text-4xl leading-none break-words sm:text-5xl">{t(`${base}.title`)}</h1>
            <p className="mt-3 text-sm text-muted">{t("ui.updated", { date: formatLegalDate(i18n) })}</p>
            <p className="mt-5 text-lg leading-relaxed text-muted">{text(`${base}.intro`)}</p>
            <p className="mt-5 rounded-[14px] border border-line bg-card px-4 py-3 text-sm text-muted">{t("ui.frenchPrevails")}</p>
          </header>

          <div className="mt-10 grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-12">
            <nav aria-label={t("ui.toc")} className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
              <details className="rounded-[18px] bg-card p-4 lg:hidden">
                <summary className="cursor-pointer font-display text-sm">{t("ui.toc")}</summary>
                <div className="mt-3">{toc}</div>
              </details>
              <div className="hidden rounded-[18px] bg-card p-4 lg:block">
                <p className="mb-3 px-2 font-display text-sm">{t("ui.toc")}</p>
                {toc}
              </div>
            </nav>

            <article className="min-w-0 max-w-3xl">
              {sections.map((section, index) => (
                <section
                  key={section.id}
                  id={section.id}
                  aria-labelledby={`${section.id}-titre`}
                  className="scroll-mt-6 border-t border-line pt-8 pb-2 first:border-0 first:pt-0"
                >
                  <h2 id={`${section.id}-titre`} className="font-display text-2xl leading-tight">
                    {index + 1}. {title(section)}
                  </h2>
                  {section.blocks.map((block) => {
                    const key = `${base}.sections.${section.id}`;
                    if (block.kind === "list") {
                      return (
                        <ul key={block.keys[0]} className="mt-4 list-disc space-y-2 pl-5 leading-relaxed marker:text-accent">
                          {block.keys.map((k) => (
                            <li key={k}>{text(`${key}.${k}`)}</li>
                          ))}
                        </ul>
                      );
                    }
                    if (block.kind === "plans") {
                      return (
                        <div key={block.key}>
                          <p className="mt-4 leading-relaxed">{text(`${key}.${block.key}`)}</p>
                          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                            {PLANS.map((plan) => {
                              const p = planText(i18n, plan);
                              return (
                                <li key={plan.id} className="rounded-[14px] border border-line bg-card p-4">
                                  <p className="font-semibold">
                                    {p.name} · {formatPlanPrice(i18n, plan)}{" "}
                                    <span className="font-normal text-muted">{t(plan.billing === "event" ? "ui.perTournament" : "ui.perYear")}</span>
                                  </p>
                                  <p className="mt-1 text-sm text-muted">{p.description}</p>
                                  <ul className="mt-2 space-y-0.5 text-sm">
                                    {p.features.map((f) => (
                                      <li key={f.label}>✓ {f.label}</li>
                                    ))}
                                  </ul>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    }
                    return (
                      <p key={block.key} className="mt-4 leading-relaxed">
                        {text(`${key}.${block.key}`)}
                      </p>
                    );
                  })}
                </section>
              ))}
              <p className="mt-10 text-sm">
                <a href="#haut" className={LINK}>
                  ↑ {t("ui.backToTop")}
                </a>
              </p>
            </article>
          </div>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
