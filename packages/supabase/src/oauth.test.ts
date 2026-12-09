import { describe, expect, it } from "vitest";
import { translateMessage } from "@tournois/core";
import fr from "@tournois/i18n/messages/fr.json";
import {
  OAUTH_ERROR_MESSAGES,
  getOAuthErrorKind,
  isDefaultDisplayName,
  providerDisplayName,
  shouldUseProviderName,
} from "./oauth";

const lookup = (key: string) =>
  key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], fr);

describe("getOAuthErrorKind", () => {
  it("classe les retours de Supabase Auth (paramètres réels du projet)", () => {
    // Annulation sur l'écran Google : Supabase renvoie « error=access_denied&error_description= ».
    expect(getOAuthErrorKind({ error: "access_denied", error_description: "" })).toBe("cancelled");
    expect(getOAuthErrorKind({ error: "access_denied", error_code: "user_banned", error_description: "User is banned" })).toBe("disabled");
    expect(getOAuthErrorKind({ error: "access_denied", error_code: "signup_disabled" })).toBe("signup_disabled");
    expect(getOAuthErrorKind({ error: "server_error", error_code: "provider_email_needs_verification" })).toBe("unverified");
    expect(getOAuthErrorKind({ error: "server_error", error_description: "Unable to exchange external code" })).toBe("failed");
    expect(getOAuthErrorKind({ error: ["access_denied"] })).toBe("cancelled");
    expect(getOAuthErrorKind({})).toBe("failed");
  });

  it("chaque erreur a son message en français", () => {
    for (const key of Object.values(OAUTH_ERROR_MESSAGES)) expect(typeof lookup(key)).toBe("string");
    expect(translateMessage(((key: string) => String(lookup(key))) as never, OAUTH_ERROR_MESSAGES.cancelled)).toMatch(/Google/);
  });
});

describe("nom affiché d'un compte Google", () => {
  const google = (meta: Record<string, unknown>, email = "awa.diop@gmail.com", providers = ["google"]) => ({
    email,
    user_metadata: meta,
    identities: providers.map((provider) => ({ provider })) as never,
  });

  it("prend full_name puis name, 2 à 50 caractères", () => {
    expect(providerDisplayName(google({ full_name: "  Awa   Diop ", name: "Awa" }))).toBe("Awa Diop");
    expect(providerDisplayName(google({ name: "Moussa Sow" }))).toBe("Moussa Sow");
    expect(providerDisplayName(google({ name: "A" }))).toBeNull();
    expect(providerDisplayName(google({}))).toBeNull();
    expect(providerDisplayName(google({ name: "x".repeat(80) }))).toHaveLength(50);
  });

  it("reconnaît le nom donné par la base faute de nom", () => {
    expect(isDefaultDisplayName("awa.diop", "awa.diop@gmail.com")).toBe(true);
    expect(isDefaultDisplayName("Joueur", "a@gmail.com")).toBe(true);
    expect(isDefaultDisplayName("Spieler", "a@gmail.com")).toBe(true);
    expect(isDefaultDisplayName("Awa", "awa.diop@gmail.com")).toBe(false);
  });

  it("ne remplace jamais un nom choisi", () => {
    expect(shouldUseProviderName(google({ full_name: "Awa Diop" }), "awa.diop")).toBe(true);
    // Nom saisi à l'inscription par e-mail, ou compte e-mail / mot de passe relié à Google.
    expect(shouldUseProviderName(google({ display_name: "Awa", full_name: "Awa Diop" }), "awa.diop")).toBe(false);
    expect(shouldUseProviderName(google({ full_name: "Awa Diop" }, "awa.diop@gmail.com", ["email", "google"]), "awa.diop")).toBe(false);
    // Nom déjà changé dans le profil.
    expect(shouldUseProviderName(google({ full_name: "Awa Diop" }), "Awa D.")).toBe(false);
  });
});
