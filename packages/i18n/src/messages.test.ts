import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import de from "../messages/de.json";
import en from "../messages/en.json";
import es from "../messages/es.json";
import fr from "../messages/fr.json";
import nl from "../messages/nl.json";
import pl from "../messages/pl.json";
import { LOCALES, type Locale } from "./index";

const MESSAGES: Record<Locale, unknown> = { fr, en, es, de, pl, nl };

/** Toutes les clés « a.b.c » → message. */
function flatten(node: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (typeof node === "string") out[prefix] = node;
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) flatten(value, prefix ? `${prefix}.${key}` : key, out);
  }
  return out;
}

type Signature = { args: Set<string>; tags: Set<string>; plurals: { name: string; options: string[] }[] };

/** Paramètres ICU (nom:type), balises de texte enrichi et options des pluriels d'un message. */
function signature(message: string): Signature {
  const sig: Signature = { args: new Set(), tags: new Set(), plurals: [] };
  const walk = (elements: MessageFormatElement[]) => {
    for (const el of elements) {
      switch (el.type) {
        case TYPE.argument:
          sig.args.add(`${el.value}`);
          break;
        case TYPE.number:
        case TYPE.date:
        case TYPE.time:
          sig.args.add(`${el.value}:${el.type}`);
          break;
        case TYPE.select:
          sig.args.add(`${el.value}:select`);
          for (const option of Object.values(el.options)) walk(option.value);
          break;
        case TYPE.plural:
          sig.args.add(`${el.value}:plural`);
          sig.plurals.push({ name: `${el.value}:${el.pluralType}`, options: Object.keys(el.options) });
          for (const option of Object.values(el.options)) walk(option.value);
          break;
        case TYPE.tag:
          sig.tags.add(el.value);
          walk(el.children);
          break;
      }
    }
  };
  walk(parse(message));
  return sig;
}

const reference = flatten(fr);

describe("messages", () => {
  for (const locale of LOCALES) {
    const messages = flatten(MESSAGES[locale]);

    it(`${locale} : exactement les clés du français`, () => {
      expect(Object.keys(messages).sort()).toEqual(Object.keys(reference).sort());
    });

    it(`${locale} : mêmes paramètres ICU et balises que le français, syntaxe valide`, () => {
      for (const [key, message] of Object.entries(messages)) {
        if (!(key in reference)) continue;
        const ours = signature(message);
        const theirs = signature(reference[key]);
        // Mêmes noms de paramètres (un « {count} » peut devenir « {count, plural, …} » selon la langue).
        const names = (sig: Signature) => [...new Set([...sig.args].map((a) => a.split(":")[0]))].sort();
        expect(names(ours), `${locale} ${key}`).toEqual(names(theirs));
        expect([...ours.tags].sort(), `${locale} ${key}`).toEqual([...theirs.tags].sort());
      }
    });

    it(`${locale} : chaque pluriel a la forme « other » et les formes de la langue`, () => {
      const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
      for (const [key, message] of Object.entries(messages)) {
        for (const plural of signature(message).plurals) {
          expect(plural.options, `${locale} ${key}`).toContain("other");
          // Un pluriel cardinal qui distingue « one » doit aussi donner les autres formes de la langue
          // (polonais : few et many ; « =0 », « =1 »… seuls suffisent pour les cas exacts).
          if (plural.name.endsWith(":cardinal") && plural.options.includes("one")) {
            for (const category of categories) {
              if (category === "many" && locale !== "pl") continue; // « many » des millions (fr, es) : « other » convient
              expect(plural.options, `${locale} ${key} (${category})`).toContain(category);
            }
          }
        }
      }
    });
  }
});
