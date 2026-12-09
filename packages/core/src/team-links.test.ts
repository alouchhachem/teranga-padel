import { describe, expect, it } from "vitest";
import {
  appJoinUrl,
  cleanPin,
  firstNameSchema,
  formatLinkCode,
  groupLinkMembers,
  isLinkAccessOpen,
  joinErrorKey,
  joinPath,
  linkValidUntil,
  minutesUntil,
  normalizeLinkCode,
  parseJoinResult,
  roleAccess,
  type LinkMember,
} from "./team-links";

describe("équipe d'organisation par lien", () => {
  it("codes : forme, adresses complètes, caractères ambigus refusés", () => {
    expect(normalizeLinkCode("k7p2-9qxm")).toBe("K7P29QXM");
    expect(normalizeLinkCode(" K7P2 9QXM ")).toBe("K7P29QXM");
    expect(normalizeLinkCode("https://tournaone.com/en/rejoindre/K7P2-9QXM")).toBe("K7P29QXM");
    expect(normalizeLinkCode("tournois://rejoindre/K7P2-9QXM")).toBe("K7P29QXM");
    expect(normalizeLinkCode("K7P2-9QX")).toBeNull();
    expect(normalizeLinkCode("K7P2-9QX0")).toBeNull();
    expect(normalizeLinkCode("K7P2-9QXI")).toBeNull();
    expect(normalizeLinkCode(null)).toBeNull();
    expect(formatLinkCode("k7p29qxm")).toBe("K7P2-9QXM");
    expect(joinPath("K7P29QXM")).toBe("/rejoindre/K7P2-9QXM");
    expect(appJoinUrl("K7P29QXM")).toBe("tournois://rejoindre/K7P2-9QXM");
  });

  it("prénom obligatoire, 40 caractères au plus ; code à 4 chiffres", () => {
    expect(firstNameSchema.safeParse("  Marc   Antoine ").data).toBe("Marc Antoine");
    expect(firstNameSchema.safeParse("   ").success).toBe(false);
    expect(firstNameSchema.safeParse("x".repeat(41)).success).toBe(false);
    expect(cleanPin("12a3 45")).toBe("1234");
  });

  it("droits affichés par rôle : l'équipe d'organisation reste à l'organisateur", () => {
    expect(roleAccess("organizer")).toEqual({ manage: true, score: true, team: true, fullMenu: true });
    expect(roleAccess("co_organizer")).toEqual({ manage: true, score: true, team: false, fullMenu: true });
    expect(roleAccess("referee")).toEqual({ manage: false, score: true, team: false, fullMenu: false });
    expect(roleAccess(null).score).toBe(false);
  });

  it("validité : jusqu'au lendemain de la fin du tournoi", () => {
    expect(linkValidUntil("2026-11-22")).toBe("2026-11-23");
    expect(linkValidUntil("2026-12-31")).toBe("2027-01-01");
    expect(isLinkAccessOpen("2026-11-22", "2026-11-23")).toBe(true);
    expect(isLinkAccessOpen("2026-11-22", "2026-11-24")).toBe(false);
  });

  it("personnes : même prénom et même rôle = une personne sur plusieurs appareils", () => {
    const m = (userId: string, displayName: string, role: LinkMember["role"], joinedAt: string, anonymous = true, device: LinkMember["device"] = "phone"): LinkMember => ({
      userId, displayName, role, joinedAt, device, anonymous,
    });
    const people = groupLinkMembers([
      m("s2", "sofia", "referee", "2026-11-18T09:50:00Z", true, null),
      m("m1", "Marc", "referee", "2026-11-18T09:12:00Z"),
      m("s1", "Sofia", "referee", "2026-11-18T09:40:00Z"),
      m("j1", "Julien D.", "co_organizer", "2026-11-16T08:00:00Z", true, "computer"),
      m("m2", "Marc", "co_organizer", "2026-11-18T10:00:00Z"),
      m("a1", "Marc", "referee", "2026-11-18T11:00:00Z", false),
    ]);
    expect(people.map((p) => `${p.displayName}:${p.role}:${p.devices}:${p.userIds.join("+")}:${p.withAccount}`)).toEqual([
      "Julien D.:co_organizer:1:j1:false",
      "Marc:referee:1:m1:false",
      "Sofia:referee:2:s1+s2:false",
      "Marc:co_organizer:1:m2:false",
      "Marc:referee:1:a1:true",
    ]);
    expect(people[2]!.device).toBe("phone");
  });

  it("réponse de l'arrivée et messages", () => {
    expect(parseJoinResult({ status: "ok", tournament_id: "t1", role: "co_organizer" })).toEqual({ status: "ok", tournamentId: "t1", role: "co_organizer" });
    expect(parseJoinResult({ status: "pin", remaining: 3 })).toEqual({ status: "pin", remaining: 3 });
    expect(parseJoinResult({ status: "locked", retry_at: "2026-11-20T10:15:00Z" })).toEqual({ status: "locked", retryAt: "2026-11-20T10:15:00Z" });
    expect(parseJoinResult(null)).toEqual({ status: "unknown" });
    expect(joinErrorKey({ status: "pin", remaining: 2 })).toBe("errors.pin");
    expect(joinErrorKey({ status: "pin", remaining: 0 })).toBe("errors.pinLast");
    expect(joinErrorKey({ status: "expired" })).toBe("errors.expired");
    expect(joinErrorKey({ status: "ok", tournamentId: "t", role: "referee" })).toBeNull();
    expect(minutesUntil("2026-11-20T10:15:00Z", new Date("2026-11-20T10:01:30Z"))).toBe(14);
    expect(minutesUntil(null)).toBe(15);
  });
});
