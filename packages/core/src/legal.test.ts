import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { LOCALES, type Locale } from "@tournois/i18n";
import de from "@tournois/i18n/messages/de.json";
import en from "@tournois/i18n/messages/en.json";
import es from "@tournois/i18n/messages/es.json";
import fr from "@tournois/i18n/messages/fr.json";
import nl from "@tournois/i18n/messages/nl.json";
import pl from "@tournois/i18n/messages/pl.json";
import {
  formatLegalDate,
  LEGAL_DOCS,
  LEGAL_INFO,
  LEGAL_LINK_TAGS,
  LEGAL_PATHS,
  legalSections,
  legalValues,
  missingLegalFields,
} from "./legal";

const MESSAGES: Record<Locale, Record<string, unknown>> = { fr, en, es, de, pl, nl };
const TAGS = ["b", "mail", ...Object.keys(LEGAL_LINK_TAGS)];

describe("pages légales", () => {
  it("découpe une section en paragraphes, listes et offres, dans l'ordre", () => {
    const sections = legalSections({ a: { title: "T", p1: "x", l1: "y", l2: "z", p2: "w", plans: "o", l3: "v" } });
    expect(sections).toEqual([
      {
        id: "a",
        blocks: [
          { kind: "paragraph", key: "p1" },
          { kind: "list", keys: ["l1", "l2"] },
          { kind: "paragraph", key: "p2" },
          { kind: "plans", key: "plans" },
          { kind: "list", keys: ["l3"] },
        ],
      },
    ]);
    expect(legalSections(null)).toEqual([]);
  });

  it("valeur manquante → emplacement « à compléter », régime de TVA inconnu", () => {
    const values = legalValues("[à compléter]", { ...LEGAL_INFO, publisherName: "", rccm: " SN-DKR-2027-A-1 " });
    expect(values.publisherName).toBe("[à compléter]");
    expect(values.rccm).toBe("SN-DKR-2027-A-1");
    expect(values.email).toBe("contact@tournaone.com");
    expect(values.vat).toBe("unknown");
    expect(legalValues("?", { ...LEGAL_INFO, vatRegime: "franchise" }).vat).toBe("franchise");
    expect(missingLegalFields({ ...LEGAL_INFO, publisherName: "X" })).not.toContain("publisherName");
    expect(missingLegalFields()).not.toContain("email");
  });

  it("date de mise à jour selon la langue", () => {
    expect(formatLegalDate({ locale: "fr" }, "2026-11-24")).toBe("24 novembre 2026");
    expect(formatLegalDate({ locale: "en" }, "2026-11-24")).toBe("24 November 2026");
  });

  it("adresses distinctes", () => {
    expect(new Set(Object.values(LEGAL_PATHS)).size).toBe(LEGAL_DOCS.length);
  });

  for (const locale of LOCALES) {
    it(`${locale} : chaque bloc se formate avec les valeurs et les balises connues`, () => {
      const t = createTranslator({
        locale,
        messages: MESSAGES[locale],
        namespace: "legal",
        onError: (error) => {
          throw error;
        },
      }) as unknown as {
        raw: (key: string) => unknown;
        markup: (key: string, values: Record<string, unknown>) => string;
      };
      const tags = Object.fromEntries(TAGS.map((tag) => [tag, (chunks: string) => `[${tag}:${chunks}]`]));
      // Régime de TVA inconnu, franchise, TVA applicable : les trois branches du « select ».
      for (const vat of ["unknown", "franchise", "applicable"]) {
        const values = { ...legalValues("[?]"), vat, ...tags };
        for (const doc of LEGAL_DOCS) {
          const base = `docs.${doc}`;
          for (const key of ["title", "description", "intro"]) expect(t.markup(`${base}.${key}`, values).length).toBeGreaterThan(5);
          const sections = legalSections(t.raw(`${base}.sections`));
          expect(sections.length).toBeGreaterThan(2);
          for (const section of sections) {
            const keys = section.blocks.flatMap((b) => (b.kind === "list" ? b.keys : [b.key]));
            for (const key of [...keys, "title"]) {
              const text = t.markup(`${base}.sections.${section.id}.${key}`, values);
              expect(text, `${locale} ${doc}.${section.id}.${key}`).not.toMatch(/[{}<>]/);
            }
          }
        }
      }
    });
  }
});
