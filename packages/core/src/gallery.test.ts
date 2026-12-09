import { describe, expect, it } from "vitest";
import {
  DEFAULT_GALLERY_SETTINGS,
  filterPhotos,
  galleryCountdown,
  galleryDays,
  galleryReminderEmail,
  galleryUntil,
  gallerySettingsSchema,
  isPhotoPath,
  parseGallerySettings,
  photoFileError,
  photoFileName,
  photoPaths,
  photoSourceError,
  photosLeft,
  zipBatches,
  zipFileName,
} from "./gallery";
import { publicTabs } from "./public-page";
import { testI18n } from "./test-i18n";

const T = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const P = "11111111-2222-4333-8444-555555555555";

describe("réglages", () => {
  it("désactivée par défaut, équipe d'organisation, validation, 7 jours", () => {
    expect(parseGallerySettings({})).toEqual(DEFAULT_GALLERY_SETTINGS);
    expect(DEFAULT_GALLERY_SETTINGS).toEqual({ enabled: false, contributors: "team", moderation: true, retentionDays: 7 });
  });
  it("valeurs invalides remplacées", () => {
    expect(parseGallerySettings({ enabled: true, contributors: "tous", moderation: "oui", retentionDays: 5 })).toEqual({ ...DEFAULT_GALLERY_SETTINGS, enabled: true });
    expect(parseGallerySettings({ enabled: true, contributors: "accounts", moderation: false, retentionDays: 14 })).toEqual({
      enabled: true,
      contributors: "accounts",
      moderation: false,
      retentionDays: 14,
    });
  });
  it("schéma : 3, 7 ou 14 jours", () => {
    expect(gallerySettingsSchema.safeParse({ ...DEFAULT_GALLERY_SETTINGS, retentionDays: 3 }).success).toBe(true);
    expect(gallerySettingsSchema.safeParse({ ...DEFAULT_GALLERY_SETTINGS, retentionDays: 10 }).success).toBe(false);
  });
  it("onglet Photos seulement si la galerie est activée, avant Infos", () => {
    const sections = { programme: true, results: true, draws: true, teams: true, infos: true };
    expect(publicTabs({ sections })).not.toContain("photos");
    expect(publicTabs({ sections }, { photos: true })).toEqual(["programme", "draws", "teams", "photos", "infos"]);
  });
});

describe("dates", () => {
  it("disponible jusqu'à la fin du tournoi + N jours", () => {
    expect(galleryUntil("2026-11-22", 7)).toBe("2026-11-29");
    expect(galleryUntil("2026-11-29", 3)).toBe("2026-12-02");
    expect(galleryUntil("2026-12-28", 14)).toBe("2027-01-11");
  });
  it("compte à rebours : prévenu 2 jours avant", () => {
    expect(galleryCountdown("2026-11-29", "2026-11-22")).toEqual({ days: 8, soon: false, expired: false });
    expect(galleryCountdown("2026-11-29", "2026-11-27")).toEqual({ days: 3, soon: false, expired: false });
    expect(galleryCountdown("2026-11-29", "2026-11-28")).toEqual({ days: 2, soon: true, expired: false });
    expect(galleryCountdown("2026-11-29", "2026-11-29")).toEqual({ days: 1, soon: true, expired: false });
    expect(galleryCountdown("2026-11-29", "2026-11-30")).toEqual({ days: 0, soon: true, expired: true });
  });
});

describe("photos", () => {
  const photos = [
    { id: "a", day: "2026-11-21", mine: true, status: "published" as const, reports: 0 },
    { id: "b", day: "2026-11-22", mine: false, status: "pending" as const, reports: 0 },
    { id: "c", day: "2026-11-21", mine: false, status: "published" as const, reports: 2 },
  ];
  it("filtres : toutes, par jour, mes photos, en attente, signalées", () => {
    expect(galleryDays(photos)).toEqual(["2026-11-21", "2026-11-22"]);
    expect(filterPhotos(photos, { kind: "all" }).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(filterPhotos(photos, { kind: "day", day: "2026-11-21" }).map((p) => p.id)).toEqual(["a", "c"]);
    expect(filterPhotos(photos, { kind: "mine" }).map((p) => p.id)).toEqual(["a"]);
    expect(filterPhotos(photos, { kind: "pending" }).map((p) => p.id)).toEqual(["b"]);
    expect(filterPhotos(photos, { kind: "reported" }).map((p) => p.id)).toEqual(["c"]);
  });
  it("photos restantes : limite du tournoi et limite horaire", () => {
    expect(photosLeft({ total: 10, maxPhotos: 300, myLastHour: 0, maxPerHour: 25 })).toBe(25);
    expect(photosLeft({ total: 290, maxPhotos: 300, myLastHour: 0, maxPerHour: 25 })).toBe(10);
    expect(photosLeft({ total: 10, maxPhotos: 300, myLastHour: 24, maxPerHour: 25 })).toBe(1);
    expect(photosLeft({ total: 300, maxPhotos: 300, myLastHour: 0, maxPerHour: 25 })).toBe(0);
  });
  it("chemins : photo et vignette dans le dossier du tournoi", () => {
    expect(photoPaths(T, P)).toEqual({ path: `${T}/${P}.jpg`, thumbPath: `${T}/${P}-t.jpg` });
    expect(isPhotoPath(`${T}/${P}.jpg`, T)).toBe(true);
    expect(isPhotoPath(`${T}/${P}-t.jpg`)).toBe(true);
    expect(isPhotoPath(`${T}/${P}.png`)).toBe(false);
    expect(isPhotoPath(`${T}/${P}.jpg`, P)).toBe(false);
  });
  it("fichiers refusés : type, poids, dimensions", () => {
    expect(photoSourceError({ type: "video/mp4", size: 10 })).toBe("gallery.errors.type");
    expect(photoSourceError({ type: "image/heic", size: 50 * 1024 * 1024 })).toBe("gallery.errors.sourceTooBig");
    expect(photoSourceError({ type: "image/heic", size: 5 * 1024 * 1024 })).toBeNull();
    expect(photoFileError({ type: "image/jpeg", size: 500_000 }, 2000, 1500)).toBeNull();
    expect(photoFileError({ type: "image/png", size: 500_000 }, 2000, 1500)).toBe("gallery.errors.type");
    expect(photoFileError({ type: "image/jpeg", size: 3_000_000 }, 2000, 1500)).toBe("gallery.errors.tooBig");
    expect(photoFileError({ type: "image/jpeg", size: 500_000 }, 2400, 1500)).toBe("gallery.errors.readFailed");
  });
});

describe("ZIP", () => {
  it("lots de 100 photos", () => {
    const list = Array.from({ length: 250 }, (_, i) => i);
    expect(zipBatches(list).map((b) => b.length)).toEqual([100, 100, 50]);
    expect(zipBatches([])).toEqual([]);
  });
  it("noms des fichiers", () => {
    expect(zipFileName("open-du-lac")).toBe("open-du-lac-photos.zip");
    expect(zipFileName("open-du-lac", { day: "2026-11-21" })).toBe("open-du-lac-photos-2026-11-21.zip");
    expect(zipFileName("open-du-lac", { part: 2, parts: 3 })).toBe("open-du-lac-photos-2-3.zip");
    expect(photoFileName({ id: P, createdAt: "2026-11-21T13:05:00Z" })).toBe("2026-11-21_13-05_11111111.jpg");
  });
});

describe("e-mail de rappel", () => {
  it("dans la langue du destinataire, avec la date et le lien", () => {
    const fr = galleryReminderEmail(testI18n("fr"), { name: "Jules", tournament: "Open du Lac", until: "2026-11-29", photos: 3, url: "https://tournaone.com/t/x?onglet=photos" });
    expect(fr.subject).toContain("Open du Lac");
    expect(fr.text).toContain("Jules");
    expect(fr.text).toContain("29 novembre");
    expect(fr.text).toContain("https://tournaone.com/t/x?onglet=photos");
    const en = galleryReminderEmail(testI18n("en"), { name: "", tournament: "Lake Open", until: "2026-11-29", photos: 1, url: "https://x" });
    expect(en.text).toContain("29 November");
  });
});
