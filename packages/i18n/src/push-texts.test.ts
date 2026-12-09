import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import de from "../messages/de.json";
import en from "../messages/en.json";
import es from "../messages/es.json";
import fr from "../messages/fr.json";
import nl from "../messages/nl.json";
import pl from "../messages/pl.json";
import { LOCALES } from "./index";

/*
 * Les notifications des appels et des annonces sont écrites par la base (pg_net vers Expo) : leurs textes sont
 * copiés dans une migration (`private.notification_texts`, bloc `$texts$…$texts$`). Ce test vérifie que la
 * dernière copie est identique à `notifications.push` des messages, dans les 6 langues.
 */
const MIGRATIONS = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const MESSAGES = { fr, en, es, de, pl, nl } as Record<string, { notifications: { push: Record<string, string> } }>;

function lastTexts(): Record<string, Record<string, string>> {
  let found: string | null = null;
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    for (const m of sql.matchAll(/\$texts\$(\{[\s\S]*?\})\$texts\$/g)) found = m[1];
  }
  if (!found) throw new Error("Aucun bloc $texts$ dans les migrations");
  return JSON.parse(found);
}

describe("textes des notifications (base)", () => {
  const texts = lastTexts();
  it("les 6 langues", () => {
    expect(Object.keys(texts).sort()).toEqual([...LOCALES].sort());
  });
  for (const locale of LOCALES) {
    it(`${locale} : identiques à notifications.push`, () => {
      expect(texts[locale]).toEqual(MESSAGES[locale].notifications.push);
    });
  }
});
