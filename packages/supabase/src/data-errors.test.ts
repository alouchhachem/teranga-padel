import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMsg } from "@tournois/core";
import fr from "@tournois/i18n/messages/fr.json";
import { AUTH_ERROR_MESSAGES } from "./auth-errors";
import { DATA_ERROR_MESSAGES, sqlMessageKey, toDataError } from "./data-errors";

const MIGRATIONS = join(__dirname, "../../../supabase/migrations");

/** Tous les messages `raise exception '…'` des migrations, avec des valeurs d'exemple à la place des %. */
function sqlMessages(): string[] {
  const messages = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    for (const match of sql.matchAll(/raise exception '((?:[^']|'')*)'/g)) {
      const text = match[1].replace(/''/g, "'");
      messages.add(text.startsWith("En %") ? text.replace("%", "padel") : text.replace(/%/g, "12"));
    }
  }
  return [...messages];
}

function hasKey(key: string): boolean {
  let node: unknown = fr;
  for (const part of key.split(".")) {
    if (!node || typeof node !== "object" || !(part in node)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string";
}

describe("erreurs traduisibles", () => {
  it("chaque message SQL des migrations a sa clé de traduction", () => {
    const messages = sqlMessages();
    expect(messages.length).toBeGreaterThan(40);
    for (const message of messages) {
      const key = sqlMessageKey(message);
      expect(key, message).not.toBeNull();
      expect(hasKey(parseMsg(key!)!.key), message).toBe(true);
    }
  });

  it("paramètres des messages SQL", () => {
    expect(parseMsg(sqlMessageKey("Le tableau est complet (16 équipes).")!)).toEqual({ key: "errors.sql.drawFullCount", values: { count: 16 } });
    expect(parseMsg(sqlMessageKey("En padel, un tableau est en simple ou en double.")!)).toEqual({
      key: "errors.sql.drawKindPlayers",
      values: { sport: "@core.sports.padel.inline" },
    });
  });

  it("erreurs PostgREST : message connu, contrainte ou message générique", () => {
    expect(toDataError({ code: "23514", message: "Le tableau compte 4 poules." }).message).toBe('errors.sql.poolCountMismatch|{"count":4}');
    expect(toDataError({ code: "23505", message: 'duplicate key value violates unique constraint "courts_name_unique"' }).message).toBe(
      "errors.constraint.courts_name_unique",
    );
    expect(toDataError({ code: "42501", message: "permission denied for table teams" }).message).toBe("errors.data.forbidden");
    expect(toDataError(new TypeError("Failed to fetch")).kind).toBe("network");
  });

  it("toutes les clés génériques existent", () => {
    for (const key of [...Object.values(DATA_ERROR_MESSAGES), ...Object.values(AUTH_ERROR_MESSAGES)]) expect(hasKey(key), key).toBe(true);
  });
});
