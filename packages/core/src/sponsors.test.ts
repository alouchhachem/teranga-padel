import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPONSOR_DISPLAY,
  courtLabel,
  labelCourts,
  mainSponsor,
  normalizeSponsorUrl,
  parseSponsorDisplay,
  parseSponsors,
  partnerGridColumns,
  sponsorFormSchema,
  sponsorTileWidth,
  sponsorsEmailFooter,
  sponsorsMainFirst,
  wrapTiles,
} from "./sponsors";
import { callEmail } from "./calls";
import { galleryReminderEmail } from "./gallery";
import { isMediaPath, mediaPath } from "./tournament-media";
import { i18nFr, testI18n } from "./test-i18n";

const T = "11111111-2222-4333-8444-555555555555";

describe("lien du sponsor", () => {
  it("https ajouté, http refusé, forme vérifiée (même règle que la base)", () => {
    expect(normalizeSponsorUrl("")).toEqual({ url: null });
    expect(normalizeSponsorUrl("  teranga-sport.sn ")).toEqual({ url: "https://teranga-sport.sn" });
    expect(normalizeSponsorUrl("https://Teranga-Sport.SN/Boutique?x=1#a")).toEqual({ url: "https://teranga-sport.sn/Boutique?x=1#a" });
    expect(normalizeSponsorUrl("http://teranga.sn")).toEqual({ error: "errors.validation.sponsorUrlHttps" });
    expect(normalizeSponsorUrl("javascript:alert(1)")).toEqual({ error: "errors.validation.sponsorUrl" });
    expect(normalizeSponsorUrl("https://exemple .fr")).toEqual({ error: "errors.validation.sponsorUrl" });
    expect(normalizeSponsorUrl("localhost")).toEqual({ error: "errors.validation.sponsorUrl" });
    expect(normalizeSponsorUrl(`https://a.fr/${"x".repeat(300)}`)).toEqual({ error: "errors.validation.sponsorUrl" });
  });

  it("formulaire : nom obligatoire (60 caractères), lien normalisé", () => {
    expect(sponsorFormSchema.parse({ name: " Café Baobab ", url: "cafe-baobab.sn" })).toEqual({ name: "Café Baobab", url: "https://cafe-baobab.sn" });
    expect(sponsorFormSchema.safeParse({ name: "  ", url: "" }).success).toBe(false);
    expect(sponsorFormSchema.safeParse({ name: "x".repeat(61), url: "" }).success).toBe(false);
    expect(sponsorFormSchema.safeParse({ name: "A", url: "http://a.fr" }).error?.issues[0].message).toContain("sponsorUrlHttps");
  });
});

describe("terrains sponsorisés", () => {
  it("même règle que court_label en SQL", () => {
    expect(courtLabel("Court 1", "Teranga Sport")).toBe("Court Teranga Sport");
    expect(courtLabel("Pista  12", "Café Baobab")).toBe("Pista Café Baobab");
    expect(courtLabel("Central", "Teranga Sport")).toBe("Central · Teranga Sport");
    expect(courtLabel("Court 1", "Teranga Sport", true)).toBe("Court 1 · Teranga Sport");
    expect(courtLabel("Court 1", null)).toBe("Court 1");
    expect(courtLabel("Court 1 bis", "X")).toBe("Court 1 bis · X");
  });

  it("libellés d'un tournoi : sponsor partagé, sponsor inconnu ignoré", () => {
    const courts = [
      { id: "c1", name: "Court 1", sponsor_id: "s1" },
      { id: "c2", name: "Court 2", sponsor_id: null },
      { id: "c3", name: "Court 3", sponsor_id: "s2" },
      { id: "c4", name: "Court 4", sponsor_id: "s2" },
      { id: "c5", name: "Court 5", sponsor_id: "inconnu" },
    ];
    const labels = labelCourts(courts, [
      { id: "s1", name: "Teranga Sport" },
      { id: "s2", name: "Garage du Lac" },
    ]);
    expect(labels.map((c) => c.name)).toEqual(["Court Teranga Sport", "Court 2", "Court 3 · Garage du Lac", "Court 4 · Garage du Lac", "Court 5"]);
    expect(labels[0]).toMatchObject({ baseName: "Court 1", sponsorId: "s1" });
    expect(labels[4].sponsorId).toBeNull();
  });
});

describe("sponsors lus en base", () => {
  it("ordre, logo valide seulement, proportions, principal", () => {
    const list = parseSponsors(
      [
        { id: "b", name: "Café Baobab", url: null, logo_path: null, logo_width: null, logo_height: null, position: 1, is_main: false },
        { id: "a", name: "Teranga Sport", url: "https://t.sn", logo_path: `${T}/sponsor-abcdefgh12.png`, logo_width: 800, logo_height: 200, position: 0, is_main: true },
        { id: "c", name: "Pirate", url: "", logo_path: "../../x.png", logo_width: 1, logo_height: 1, position: 2, is_main: false },
        { name: "sans id" },
      ],
      (path) => `https://cdn/${path}`,
    );
    expect(list.map((s) => s.name)).toEqual(["Teranga Sport", "Café Baobab", "Pirate"]);
    expect(list[0]).toMatchObject({ logoUrl: `https://cdn/${T}/sponsor-abcdefgh12.png`, ratio: 4, isMain: true, url: "https://t.sn" });
    expect(list[2]).toMatchObject({ logoUrl: null, ratio: 1, url: null });
    expect(mainSponsor(list)?.id).toBe("a");
    expect(sponsorsMainFirst([list[1], list[0]]).map((s) => s.id)).toEqual(["a", "b"]);
    expect(parseSponsors(null, String)).toEqual([]);
  });

  it("où les afficher : tout par défaut, valeurs booléennes seulement", () => {
    expect(parseSponsorDisplay({})).toEqual(DEFAULT_SPONSOR_DISPLAY);
    expect(parseSponsorDisplay({ band: false, emails: "non", autre: false })).toEqual({ ...DEFAULT_SPONSOR_DISPLAY, band: false });
    expect(parseSponsorDisplay(null)).toEqual(DEFAULT_SPONSOR_DISPLAY);
  });

  it("chemins des logos dans le dossier du tournoi", () => {
    const path = mediaPath(T, "sponsor", "image/png", "abcdefghij12");
    expect(path).toBe(`${T}/sponsor-abcdefghij12.png`);
    expect(isMediaPath(path, T, "sponsor")).toBe(true);
    expect(isMediaPath(path, T, "logo")).toBe(false);
    expect(isMediaPath(path, T)).toBe(true);
  });
});

describe("disposition des logos", () => {
  it("largeur selon les proportions, bornée", () => {
    expect(sponsorTileWidth(4, 60, 10, { min: 80, max: 240 })).toBe(180);
    expect(sponsorTileWidth(20, 60, 10, { min: 80, max: 240 })).toBe(220);
    expect(sponsorTileWidth(0.2, 60, 10, { min: 80, max: 240 })).toBe(80);
  });
  it("retour à la ligne", () => {
    expect(wrapTiles([100, 100, 100, 300, 50], 320, 10)).toEqual([[0, 1, 2], [3], [4]]);
    expect(wrapTiles([500], 320, 10)).toEqual([[0]]);
    expect(wrapTiles([], 320, 10)).toEqual([]);
  });
  it("colonnes de la grille des partenaires", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 11].map((n) => partnerGridColumns(n))).toEqual([1, 2, 3, 4, 3, 3, 4, 4]);
    expect(partnerGridColumns(4, 2)).toBe(2);
  });
});

describe("e-mails : « Avec le soutien de … »", () => {
  const sponsors = [
    { name: "Teranga Sport", logoUrl: "https://cdn/x/sponsor-1.png" },
    { name: "Café <Baobab>", logoUrl: null },
    { name: "Garage du Lac", logoUrl: "javascript:alert(1)" },
  ];
  it("noms en liste, logos https seulement, texte échappé", () => {
    const footer = sponsorsEmailFooter(i18nFr, sponsors)!;
    expect(footer.text).toBe("Avec le soutien de Teranga Sport, Café <Baobab> et Garage du Lac.");
    expect(footer.html).toContain('<img src="https://cdn/x/sponsor-1.png" alt="Teranga Sport"');
    expect(footer.html).not.toContain("javascript:");
    expect(footer.html).toContain("Café &lt;Baobab&gt;");
    expect(sponsorsEmailFooter(testI18n("en"), sponsors.slice(0, 2))!.text).toBe("With the support of Teranga Sport and Café <Baobab>.");
    expect(sponsorsEmailFooter(i18nFr, [])).toBeNull();
    expect(sponsorsEmailFooter(i18nFr, undefined)).toBeNull();
  });
  it("e-mails d'appel et rappel de la galerie : ligne en bas seulement avec des sponsors", () => {
    const base = { title: "📣 C'est à vous ! Court Teranga Sport", body: "Lambert / Roche", tournament: "Open", url: "https://tournaone.com/t/x", kind: "call" as const, reason: null };
    const without = callEmail(i18nFr, base);
    expect(without.text).not.toContain("soutien");
    const withSponsors = callEmail(i18nFr, { ...base, sponsors });
    expect(withSponsors.text.split("\n").at(-1)).toBe("Avec le soutien de Teranga Sport, Café <Baobab> et Garage du Lac.");
    expect(withSponsors.html.indexOf("Avec le soutien de")).toBeGreaterThan(withSponsors.html.indexOf("tournaone.com/t/x"));
    const gallery = galleryReminderEmail(i18nFr, { name: "Awa", tournament: "Open", until: "2026-11-30", photos: 3, url: "https://tournaone.com/t/x", sponsors: sponsors.slice(0, 1) });
    expect(gallery.text).toContain("Avec le soutien de Teranga Sport.");
  });
});
