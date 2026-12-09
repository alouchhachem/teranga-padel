import { describe, expect, it } from "vitest";
import {
  EMPTY_MEDIA,
  fitWithin,
  isMediaPath,
  mediaFileError,
  mediaPath,
  mediaPublicUrl,
  mediaSourceError,
  mediaVersion,
  parseTournamentMedia,
  posterOrientation,
  resolveMedia,
  squareCrop,
} from "./tournament-media";

const T = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";

describe("chemins et références", () => {
  it("chemin versionné dans le dossier du tournoi", () => {
    const path = mediaPath(T, "logo", "image/webp", "abc123def456");
    expect(path).toBe(`${T}/logo-abc123def456.webp`);
    expect(mediaPath(T, "poster", "image/jpeg", "abc123def456")).toBe(`${T}/poster-abc123def456.jpg`);
    expect(isMediaPath(path, T, "logo")).toBe(true);
    expect(isMediaPath(path, T, "poster")).toBe(false);
    expect(isMediaPath(path, "11111111-2222-4333-8444-555555555555")).toBe(false);
    expect(isMediaPath(`${T}/photo.png`)).toBe(false);
  });
  it("version aléatoire : 12 caractères a-z0-9, différente à chaque envoi", () => {
    const v = mediaVersion();
    expect(v).toMatch(/^[0-9a-z]{12}$/);
    expect(mediaVersion(() => 0)).toBe("000000000000");
    expect(new Set(Array.from({ length: 20 }, () => mediaVersion())).size).toBe(20);
  });
  it("références lues en base : valeurs invalides ignorées", () => {
    expect(parseTournamentMedia({})).toEqual({ logo: null, poster: null });
    expect(parseTournamentMedia(null)).toEqual({ logo: null, poster: null });
    const poster = { path: `${T}/poster-aaaaaaaa1.jpg`, width: 1414, height: 2000 };
    expect(parseTournamentMedia({ logo: `${T}/logo-aaaaaaaa1.png`, poster })).toEqual({ logo: `${T}/logo-aaaaaaaa1.png`, poster });
    expect(parseTournamentMedia({ logo: "http://ailleurs/logo.png", poster: { ...poster, width: 0 } })).toEqual({ logo: null, poster: null });
  });
  it("adresses publiques et orientation de l'affiche", () => {
    const url = (p: string) => mediaPublicUrl("https://projet.supabase.co/", p);
    expect(url(`${T}/logo-aaaaaaaa1.png`)).toBe(`https://projet.supabase.co/storage/v1/object/public/tournament-media/${T}/logo-aaaaaaaa1.png`);
    expect(resolveMedia({ logo: null, poster: null }, url)).toEqual(EMPTY_MEDIA);
    const media = resolveMedia({ logo: null, poster: { path: `${T}/poster-aaaaaaaa1.jpg`, width: 1920, height: 1080 } }, url);
    expect(media.poster?.orientation).toBe("landscape");
    expect(posterOrientation(1414, 2000)).toBe("portrait");
    expect(posterOrientation(1000, 1000)).toBe("portrait");
  });
});

describe("préparation sur l'appareil", () => {
  it("logo : carré centré", () => {
    expect(squareCrop(1200, 800)).toEqual({ sx: 200, sy: 0, side: 800 });
    expect(squareCrop(600, 900)).toEqual({ sx: 0, sy: 150, side: 600 });
  });
  it("affiche : plus grand côté réduit, jamais agrandie", () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(2480, 3508, 2000)).toEqual({ width: 1414, height: 2000 });
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 });
  });
  it("fichiers refusés : type, poids", () => {
    expect(mediaSourceError({ type: "application/pdf", size: 10 })).toBe("tournamentMedia.errors.type");
    expect(mediaSourceError({ type: "image/heic", size: 30 * 1024 * 1024 })).toBe("tournamentMedia.errors.sourceTooBig");
    expect(mediaSourceError({ type: "image/heic", size: 3 * 1024 * 1024 })).toBeNull();
    expect(mediaFileError("logo", { type: "image/gif", size: 10 })).toBe("tournamentMedia.errors.type");
    expect(mediaFileError("logo", { type: "image/png", size: 3 * 1024 * 1024 })).toBe("tournamentMedia.errors.logoTooBig");
    expect(mediaFileError("poster", { type: "image/jpeg", size: 3 * 1024 * 1024 })).toBeNull();
    expect(mediaFileError("poster", { type: "image/jpeg", size: 6 * 1024 * 1024 })).toBe("tournamentMedia.errors.posterTooBig");
  });
});
