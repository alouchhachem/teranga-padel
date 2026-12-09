/**
 * Visuels à partager (lot 10) : contenu des images « Résultat », « Avec ma photo » et « Palmarès », droits
 * d'accès, couleurs et adresse du tournoi. Tout se calcule depuis le tournoi chargé (`TournamentBoard`) :
 * aucune donnée nouvelle en base. La mise en page (positions, tailles de texte) est dans `share-layout.ts`,
 * le rendu dans les apps (Canvas 2D sur le site, vues capturées dans l'app).
 *
 * Les textes sont produits dans la langue de l'interface ; les noms (tournoi, tableau, équipes) tels quels.
 */
import { boardStandings, boardTeamName, type BoardMatch, type TournamentBoard } from "./board";
import { isThemeId, themes, withAlpha, type ThemeId } from "./brand";
import { addDays, parseIsoDate } from "./dates";
import { DRAW_PHASES } from "./draws";
import { displayableUrl, publicTournamentPath, siteUrl, tournamentInitials } from "./display";
import { poolLabel } from "./generation";
import { intlTag, type CoreI18n, type TranslationValues } from "./i18n";
import { matchDuration, minutesToTime } from "./planning";
import { DEFAULT_SITE_URL } from "./registration";
import { formatScore } from "./scores";
import { mainSponsor, sponsorsMainFirst, type Sponsor, type SponsorDisplay } from "./sponsors";
import { consolationChampion, drawChampion } from "./standings";
import type { MemberRole } from "./tournament-schemas";

/* ---------- Formats, visuels, couleurs ---------- */

export const SHARE_FORMATS = ["story", "square"] as const;
export type ShareFormat = (typeof SHARE_FORMATS)[number];
/** Taille de l'image produite (px) : story 9:16 et carré 1:1. */
export const SHARE_SIZES: Record<ShareFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

/** Visuels proposés, dans l'ordre des boutons. */
export const SHARE_KINDS = ["result", "photo", "palmares"] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

/** Couleurs par défaut d'un visuel quand le tournoi n'impose pas de thème. */
export const SHARE_DEFAULT_THEME: ThemeId = "stade";

/** Thème proposé d'abord : celui du tournoi s'il en impose un (valide), sinon Vert stade. */
export function defaultShareTheme(tournamentTheme: string | null | undefined): ThemeId {
  return isThemeId(tournamentTheme) ? tournamentTheme : SHARE_DEFAULT_THEME;
}

/** Couleurs d'un visuel (chaînes CSS utilisables telles quelles en Canvas, SVG et React Native). */
export type ShareColors = {
  dark: boolean;
  background: string;
  backgroundDeep: string;
  glow: string;
  card: string;
  accent: string;
  onAccent: string;
  text: string;
  textMuted: string;
  /** Filets (séparateurs) */
  divider: string;
  /** Cases du score de l'équipe battue */
  cellMuted: string;
  /** Pastille « Consolante » */
  chip: string;
};

export function shareColors(themeId: ThemeId): ShareColors {
  const theme = themes[themeId];
  const c = theme.colors;
  const dark = theme.scheme === "dark";
  return {
    dark,
    background: c.background,
    backgroundDeep: c.backgroundDeep,
    glow: c.glow,
    card: c.card,
    accent: c.accent,
    onAccent: c.onAccent,
    text: c.text,
    textMuted: dark ? withAlpha(c.text, 0.72) : c.textMuted,
    divider: withAlpha(c.text, 0.12),
    cellMuted: withAlpha(c.text, dark ? 0.1 : 0.08),
    chip: dark ? withAlpha(c.text, 0.1) : c.card,
  };
}

/** Lien affiché sur les visuels : « tournaone.com/t/<slug> » (page publique du tournoi). */
export function shareLink(publicSlug: string, base: string = DEFAULT_SITE_URL): string {
  return displayableUrl(siteUrl(base, publicTournamentPath(publicSlug)));
}

/** Nom du fichier image : « open-de-padel-du-lac-result-story.png ». */
export function shareFileName(tournamentName: string, kind: ShareKind, format: ShareFormat): string {
  const slug = tournamentName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "tournaone"}-${kind}-${format}.png`;
}

/* ---------- Droits ---------- */

export type ShareViewer = { role: MemberRole | null; userId: string | null };

const registeredBy = (board: TournamentBoard, teamId: string | null, userId: string | null) =>
  !!userId && !!teamId && board.teams.some((t) => t.id === teamId && t.registeredBy === userId);

/**
 * Le résultat d'un match peut être partagé : match terminé (deux équipes connues), par l'équipe
 * d'organisation (organisateur, co-organisateurs, arbitres) ou par le compte qui a inscrit l'une des deux équipes.
 */
export function canShareMatch(board: TournamentBoard, match: BoardMatch | undefined | null, viewer: ShareViewer): boolean {
  if (!match || match.status !== "finished" || !match.teamA || !match.teamB) return false;
  return !!viewer.role || registeredBy(board, match.teamA, viewer.userId) || registeredBy(board, match.teamB, viewer.userId);
}

/** Le palmarès d'un tableau peut être partagé : finale jouée, par l'équipe d'organisation ou un joueur du tableau. */
export function canSharePalmares(board: TournamentBoard, drawId: string | null | undefined, viewer: ShareViewer): boolean {
  if (!drawId || !board.draws.some((d) => d.id === drawId)) return false;
  if (!drawChampion(board.matches.filter((m) => m.drawId === drawId))) return false;
  return !!viewer.role || board.teams.some((t) => t.drawId === drawId && !!viewer.userId && t.registeredBy === viewer.userId);
}

/** Ce que l'on partage : le résultat d'un match (et le palmarès de son tableau s'il est joué), ou un palmarès. */
export type ShareTarget = { matchId: string | null; drawId: string | null };

/**
 * Visuels disponibles pour une cible : Résultat et Avec ma photo pour un match terminé, Palmarès quand la
 * finale du tableau est jouée. Vide : rien à partager (ou pas le droit).
 */
export function shareKinds(board: TournamentBoard, target: ShareTarget, viewer: ShareViewer): ShareKind[] {
  const match = target.matchId ? board.matches.find((m) => m.id === target.matchId) : null;
  const drawId = match?.drawId ?? target.drawId;
  const result = canShareMatch(board, match, viewer);
  const palmares = canSharePalmares(board, drawId, viewer);
  const kinds: ShareKind[] = [];
  if (result) kinds.push("result", "photo");
  if (palmares) kinds.push(...(result ? (["palmares"] as const) : (["photo", "palmares"] as const)));
  return SHARE_KINDS.filter((k) => kinds.includes(k));
}

/* ---------- Contenu ---------- */

export type ShareTournament = {
  /** Adresse publique : `/t/<slug>` */
  publicSlug: string;
  city: string;
  /** Logo du tournoi (adresse publique) : remplace les initiales */
  logoUrl?: string | null;
  /** Sponsors du tournoi et options d'affichage (« Présenté par », logos sur les visuels) */
  sponsors?: readonly Sponsor[];
  sponsorDisplay?: Pick<SponsorDisplay, "header" | "visuals">;
};

/** Sponsor d'un visuel : nom (affiché sans logo), logo et ses proportions. */
export type ShareSponsor = { name: string; logoUrl: string | null; ratio: number };

/**
 * Sponsors d'un visuel : « Présenté par » + le principal en en-tête (option « en-tête »), les autres dans
 * l'encart « AVEC LE SOUTIEN DE » en bas (le principal y figure, en tête, si l'en-tête est désactivé).
 */
export type ShareSponsors = { presentedBy: string; main: ShareSponsor | null; supportTitle: string; others: ShareSponsor[] };

/** Ligne d'équipe du bloc score : nom, mention (« TS1 · vainqueurs »), cases du score vues de cette équipe. */
export type ShareTeamLine = { name: string; tag: string | null; cells: string[]; winner: boolean };

/** Étape du parcours : poule, tour gagné ou perdu, prochain match (`done` faux : pastille vide). */
export type JourneyStep = { label: string; detail: string; done: boolean };

/** Texte avec une partie en gras (« contre **Haddad / Morel** »). */
export type RichText = { before: string; strong: string; after: string };

/** Variante « avec ma photo » : badge, grand nom, adversaire et score, pied. */
export type PhotoContent = { badge: string; name: string; versus: RichText | null; score: string | null; footer: string };

type Common = {
  tournamentName: string;
  /** Initiales de la pastille (« OPL ») */
  initials: string;
  /** Logo du tournoi (adresse publique), à la place des initiales */
  logoUrl: string | null;
  /** « tournaone.com/t/<slug> » */
  link: string;
  drawName: string;
  photo: PhotoContent;
  /** Sponsors (null : aucun, ou option « visuels » désactivée) */
  sponsors: ShareSponsors | null;
};

export type ResultContent = Common & {
  kind: "result";
  /** « Mardi 17 novembre · Court 1 » */
  when: string;
  /** « VICTOIRE » ou « MATCH NUL » */
  badge: string;
  /** « P500 Hommes · Quart de finale » */
  stage: string;
  /** Vainqueur en haut (ou équipe A si match nul) */
  top: ShareTeamLine;
  bottom: ShareTeamLine;
  /** « 6-3 · 7-6 · 1 h 32 », « Forfait de … », « 6-3 · 2-1 · abandon de … » */
  detail: string;
  /** « LEUR PARCOURS » */
  journeyTitle: string;
  journey: JourneyStep[];
};

export type PalmaresContent = Common & {
  kind: "palmares";
  /** « OPEN DE PADEL DU LAC · P500 HOMMES » */
  heading: string;
  /** « VAINQUEURS » */
  title: string;
  champion: string;
  /** « Finale : 6-4 · 3-6 · 10-7 face à Ruiz / Marchand » */
  final: string | null;
  /** « Consolante : Faure / Leclerc » */
  consolation: string | null;
  /** « 17 – 18 novembre 2026 · Annecy » */
  dates: string;
};

export type ShareContent = ResultContent | PalmaresContent;

const SEPARATOR = " · ";
const MARK = "⁣";

/** Traduit un message en isolant la valeur `strong` (mise en gras par le rendu). */
function rich(i18n: CoreI18n, key: string, values: TranslationValues, strong: string): RichText {
  const text = i18n.t(key, { ...values, [strong]: MARK });
  const at = text.indexOf(MARK);
  if (at < 0) return { before: text, strong: "", after: "" };
  return { before: text.slice(0, at), strong: String(values[strong] ?? ""), after: text.slice(at + MARK.length) };
}

const upper = (i18n: CoreI18n, text: string) => text.toLocaleUpperCase(intlTag(i18n));

function dateText(i18n: CoreI18n, iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(intlTag(i18n), { timeZone: "UTC", ...options }).format(parseIsoDate(iso));
}

/** « 17 nov. » */
export function shareShortDate(i18n: CoreI18n, iso: string): string {
  return dateText(i18n, iso, { day: "numeric", month: "short" });
}

/** « Mardi 17 novembre » */
function longDate(i18n: CoreI18n, iso: string): string {
  const text = dateText(i18n, iso, { weekday: "long", day: "numeric", month: "long" });
  return text.charAt(0).toLocaleUpperCase(intlTag(i18n)) + text.slice(1);
}

/** Période compacte : « 17 – 18 novembre 2026 », « 30 nov. – 1 déc. 2026 », « 17 novembre 2026 ». */
export function shareDateRange(i18n: CoreI18n, from: string, to: string): string {
  const full = (iso: string) => dateText(i18n, iso, { day: "numeric", month: "long", year: "numeric" });
  if (from === to) return full(from);
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  let left: string;
  if (a.getUTCFullYear() !== b.getUTCFullYear()) left = full(from);
  else if (a.getUTCMonth() !== b.getUTCMonth()) left = dateText(i18n, from, { day: "numeric", month: "short" });
  else left = dateText(i18n, from, { day: "numeric" });
  const right = a.getUTCMonth() !== b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear() ? dateText(i18n, to, { day: "numeric", month: "short", year: "numeric" }) : full(to);
  return i18n.t("share.visual.dateRange", { from: left, to: right });
}

/** Phase sans numéro : « Quart de finale », « Poule A », « Consolante · Finale ». */
export function shareStage(i18n: CoreI18n, board: TournamentBoard, match: Pick<BoardMatch, "poolId" | "phase" | "bracket">): string {
  if (match.poolId) {
    const pool = board.pools.find((p) => p.id === match.poolId);
    return pool ? poolLabel(i18n, pool.position) : i18n.t("core.phases.poules");
  }
  const label = i18n.t("share.visual.phase", { phase: match.phase });
  return match.bracket === "consolation" ? i18n.t("core.consolation.match", { match: label }) : label;
}

/**
 * Durée du match, si elle est connue : de « Démarrer le match » (LIVE) à l'enregistrement du score.
 * Ignorée si elle n'est pas plausible (score saisi sans démarrage, ou corrigé bien plus tard).
 */
export function matchPlayedMinutes(board: TournamentBoard, match: BoardMatch): number | null {
  if (!match.startedAt || !match.scoredAt) return null;
  const minutes = Math.round((Date.parse(match.scoredAt) - Date.parse(match.startedAt)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 10) return null;
  const planned = matchDuration({ draws: board.draws.map((d) => ({ id: d.id, startsOn: d.startsOn, endsOn: d.endsOn, matchMinutes: d.matchMinutes })) }, match);
  return minutes > Math.max(planned * 2, 60) ? null : minutes;
}

/** « 1 h 32 », « 45 min » */
export function formatPlayedMinutes(i18n: CoreI18n, minutes: number): string {
  if (minutes < 60) return i18n.t("share.visual.durationMinutes", { minutes });
  return i18n.t("share.visual.duration", { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, "0") });
}

/** Score vu d'une équipe (« 6-3 · 7-6 »), vide pour un forfait. */
function scoreFor(i18n: CoreI18n, board: TournamentBoard, match: BoardMatch, teamId: string | null): string {
  if (match.finish === "walkover") return "";
  return formatScore(i18n, match.score, board.tournament.sport, teamId !== null && teamId === match.teamB);
}

/** Cases du score vues d'une équipe : jeux de chaque set, ou buts / points. */
function cellsFor(match: BoardMatch, side: "a" | "b"): string[] {
  const score = match.finish === "walkover" ? null : match.score;
  if (!score) return [];
  if (score.kind === "goals") return [String(side === "a" ? score.a : score.b)];
  return score.sets.map(([a, b]) => String(side === "a" ? a : b));
}

/** Quand a lieu un match à venir : « aujourd'hui à 18:30 · Central », « horaire à venir ». */
function upcomingText(i18n: CoreI18n, board: TournamentBoard, match: BoardMatch, today: string): string {
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  let when: string;
  if (match.status === "in_progress") when = i18n.t("share.visual.live");
  else if (match.day === null || match.start === null) return i18n.t("share.visual.notScheduled");
  else {
    const time = minutesToTime(match.start);
    if (match.day === today) when = i18n.t("share.visual.today", { time });
    else if (match.day === addDays(today, 1)) when = i18n.t("share.visual.tomorrow", { time });
    else when = i18n.t("share.visual.onDay", { date: dateText(i18n, match.day, { weekday: "long", day: "numeric", month: "long" }), time });
  }
  return court ? `${when}${SEPARATOR}${court}` : when;
}

const phaseIndex = (m: Pick<BoardMatch, "phase" | "bracket">) => DRAW_PHASES.indexOf(m.phase) * 2 + (m.bracket === "consolation" ? 1 : 0);
const placed = (m: BoardMatch) => (m.day !== null && m.start !== null ? `${m.day} ${String(m.start).padStart(4, "0")}` : "9999");

/**
 * Parcours d'une équipe dans son tableau : sa poule (rang si la poule est terminée, victoires / défaites),
 * ses matchs de phase finale joués (tableau principal puis consolante), puis son prochain match
 * (heure et terrain s'il est planifié). Au plus `limit` étapes : les plus récentes, le prochain match compris.
 */
export function teamJourney(i18n: CoreI18n, board: TournamentBoard, teamId: string, drawId: string, today: string, limit = 4): JourneyStep[] {
  const done: JourneyStep[] = [];
  const pool = board.pools.find((p) => p.drawId === drawId && p.teamIds.includes(teamId));
  if (pool) {
    const standing = boardStandings(board, drawId).find((s) => s.pool.id === pool.id);
    const row = standing?.rows.find((r) => r.teamId === teamId);
    if (standing && row && row.played > 0) {
      const record = row.draws
        ? i18n.t("share.visual.recordWithDraws", { wins: row.wins, draws: row.draws, losses: row.losses })
        : i18n.t("share.visual.record", { wins: row.wins, losses: row.losses });
      done.push({
        label: poolLabel(i18n, pool.position),
        detail: standing.complete ? `${i18n.t("share.visual.rank", { rank: row.rank })}${SEPARATOR}${record}` : record,
        done: standing.complete,
      });
    }
  }
  const mine = board.matches.filter((m) => m.drawId === drawId && !m.poolId && (m.teamA === teamId || m.teamB === teamId));
  for (const m of mine.filter((x) => x.status === "finished").sort((x, y) => phaseIndex(x) - phaseIndex(y))) {
    const opponent = boardTeamName(i18n, board, m.teamA === teamId ? m.teamB : m.teamA);
    const won = m.winner === teamId;
    let detail: string;
    if (m.finish === "walkover") detail = i18n.t(won ? "share.visual.wonWalkover" : "share.visual.lostWalkover", { team: opponent });
    else {
      detail = i18n.t(won ? "share.visual.won" : "share.visual.lost", { score: scoreFor(i18n, board, m, teamId), team: opponent });
      if (m.finish === "retired") detail += `${SEPARATOR}${i18n.t("share.visual.retiredShort")}`;
    }
    done.push({ label: shareStage(i18n, board, m), detail, done: true });
  }
  const next = board.matches
    .filter((m) => m.drawId === drawId && (m.teamA === teamId || m.teamB === teamId) && (m.status === "scheduled" || m.status === "in_progress"))
    .sort((x, y) => (x.status === "in_progress" ? -1 : 0) - (y.status === "in_progress" ? -1 : 0) || placed(x).localeCompare(placed(y)) || phaseIndex(x) - phaseIndex(y))[0];
  const steps = next
    ? [...done.slice(Math.max(0, done.length - (limit - 1))), { label: next.poolId ? i18n.t("share.visual.nextMatch") : shareStage(i18n, board, next), detail: upcomingText(i18n, board, next, today), done: false }]
    : done.slice(Math.max(0, done.length - limit));
  return limit <= 0 ? [] : steps;
}

/** Sponsors d'un visuel selon les options du tournoi ; null s'il n'y en a pas ou si l'option est désactivée. */
export function shareSponsors(i18n: CoreI18n, tournament: Pick<ShareTournament, "sponsors" | "sponsorDisplay">): ShareSponsors | null {
  const list = tournament.sponsors ?? [];
  if (!list.length || tournament.sponsorDisplay?.visuals === false) return null;
  const view = (s: Sponsor): ShareSponsor => ({ name: s.name, logoUrl: s.logoUrl, ratio: s.ratio });
  const main = tournament.sponsorDisplay?.header === false ? null : mainSponsor(list);
  return {
    presentedBy: i18n.t("share.visual.presentedBy"),
    main: main ? view(main) : null,
    supportTitle: upper(i18n, i18n.t("share.visual.supportedBy")),
    others: sponsorsMainFirst(list)
      .filter((s) => s !== main)
      .map(view),
  };
}

function common(i18n: CoreI18n, board: TournamentBoard, tournament: ShareTournament, drawId: string, base?: string) {
  const draw = board.draws.find((d) => d.id === drawId);
  return {
    tournamentName: board.tournament.name,
    initials: tournamentInitials(board.tournament.name),
    logoUrl: tournament.logoUrl ?? null,
    link: shareLink(tournament.publicSlug, base),
    drawName: draw?.name ?? "",
    sponsors: shareSponsors(i18n, tournament),
    draw,
  };
}

/**
 * Contenu du visuel « Résultat » d'un match terminé (vu du vainqueur ; match nul : équipe A en haut,
 * ou l'équipe `focusTeamId`). `today` : jour du tournoi courant (« aujourd'hui à 18:30 »).
 */
export function resultContent(
  i18n: CoreI18n,
  board: TournamentBoard,
  tournament: ShareTournament,
  matchId: string,
  options: { today: string; focusTeamId?: string | null; siteBase?: string; journeyLimit?: number },
): ResultContent | null {
  const match = board.matches.find((m) => m.id === matchId);
  if (!match || match.status !== "finished" || !match.teamA || !match.teamB) return null;
  const { draw, ...base } = common(i18n, board, tournament, match.drawId, options.siteBase);
  const drawn = !match.winner;
  const topId = drawn ? (options.focusTeamId === match.teamB ? match.teamB : match.teamA) : match.winner!;
  const bottomId = topId === match.teamA ? match.teamB : match.teamA;
  const showSeeds = !!draw && draw.kind !== "team";
  const seedOf = (id: string) => {
    const ts = board.teams.find((t) => t.id === id)?.ts;
    return showSeeds && ts ? i18n.t("core.seedBadge", { rank: ts }) : null;
  };
  const topSeed = seedOf(topId);
  const top: ShareTeamLine = {
    name: boardTeamName(i18n, board, topId),
    tag: drawn ? topSeed : [topSeed, i18n.t("share.visual.winnersTag")].filter(Boolean).join(SEPARATOR),
    cells: cellsFor(match, topId === match.teamA ? "a" : "b"),
    winner: !drawn,
  };
  const bottom: ShareTeamLine = { name: boardTeamName(i18n, board, bottomId), tag: seedOf(bottomId), cells: cellsFor(match, bottomId === match.teamA ? "a" : "b"), winner: false };
  const score = scoreFor(i18n, board, match, topId);
  let detail: string;
  if (match.finish === "walkover") detail = i18n.t("share.visual.walkoverOf", { team: bottom.name });
  else if (match.finish === "retired") detail = [score, i18n.t("share.visual.retiredOf", { team: bottom.name })].filter(Boolean).join(SEPARATOR);
  else {
    const minutes = matchPlayedMinutes(board, match);
    detail = [score, minutes ? formatPlayedMinutes(i18n, minutes) : null].filter(Boolean).join(SEPARATOR);
  }
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  const when = match.day ? [longDate(i18n, match.day), court].filter(Boolean).join(SEPARATOR) : draw ? shareDateRange(i18n, draw.startsOn, draw.endsOn) : "";
  const stage = shareStage(i18n, board, match);
  const badge = upper(i18n, i18n.t(drawn ? "share.visual.drawn" : "share.visual.victory"));
  return {
    kind: "result",
    ...base,
    when,
    badge,
    stage: [base.drawName, stage].filter(Boolean).join(SEPARATOR),
    top,
    bottom,
    detail,
    journeyTitle: upper(i18n, i18n.t("share.visual.journey")),
    journey: teamJourney(i18n, board, topId, match.drawId, options.today, options.journeyLimit ?? 4),
    photo: {
      badge: `${badge}${SEPARATOR}${upper(i18n, stage)}`,
      name: top.name,
      versus: rich(i18n, "share.visual.versus", { team: bottom.name }, "team"),
      score: match.finish === "walkover" ? i18n.t("share.visual.walkover") : score,
      footer: [base.drawName, match.day ? shareShortDate(i18n, match.day) : null].filter(Boolean).join(SEPARATOR),
    },
  };
}

/** Contenu du visuel « Palmarès » d'un tableau dont la finale est jouée. */
export function palmaresContent(i18n: CoreI18n, board: TournamentBoard, tournament: ShareTournament, drawId: string, options: { siteBase?: string } = {}): PalmaresContent | null {
  const list = board.matches.filter((m) => m.drawId === drawId);
  const champion = drawChampion(list);
  if (!champion) return null;
  const { draw, ...base } = common(i18n, board, tournament, drawId, options.siteBase);
  const final = list.find((m) => !m.poolId && m.bracket === "main" && m.phase === "r2")!;
  const runnerUpId = final.teamA === champion ? final.teamB : final.teamA;
  const runnerUp = boardTeamName(i18n, board, runnerUpId);
  const score = scoreFor(i18n, board, final, champion);
  let finalText: string;
  if (final.finish === "walkover") finalText = i18n.t("share.visual.finalWalkover", { team: runnerUp });
  else if (final.finish === "retired") finalText = i18n.t("share.visual.finalRetired", { score, team: runnerUp });
  else finalText = i18n.t("share.visual.final", { score, team: runnerUp });
  const consolation = consolationChampion(list);
  const name = boardTeamName(i18n, board, champion);
  const title = upper(i18n, i18n.t("share.visual.winners"));
  const range = draw ? shareDateRange(i18n, draw.startsOn, draw.endsOn) : shareDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn);
  const lastDay = final.day ?? draw?.endsOn ?? board.tournament.endsOn;
  return {
    kind: "palmares",
    ...base,
    heading: upper(i18n, [base.tournamentName, base.drawName].filter(Boolean).join(SEPARATOR)),
    title,
    champion: name,
    final: finalText,
    consolation: consolation ? i18n.t("share.visual.consolation", { team: boardTeamName(i18n, board, consolation) }) : null,
    dates: [range, tournament.city.trim()].filter(Boolean).join(SEPARATOR),
    photo: {
      badge: [title, upper(i18n, base.drawName)].filter(Boolean).join(SEPARATOR),
      name,
      versus: rich(i18n, "share.visual.finalVersus", { team: runnerUp }, "team"),
      score: final.finish === "walkover" ? i18n.t("share.visual.walkover") : score,
      footer: [base.drawName, shareShortDate(i18n, lastDay)].filter(Boolean).join(SEPARATOR),
    },
  };
}

/**
 * Contenu d'un visuel : Résultat (et Avec ma photo) d'un match, ou Palmarès d'un tableau.
 * « Avec ma photo » reprend le résultat du match s'il y en a un, sinon le palmarès.
 */
export function shareContent(
  i18n: CoreI18n,
  board: TournamentBoard,
  tournament: ShareTournament,
  target: ShareTarget,
  kind: ShareKind,
  options: { today: string; focusTeamId?: string | null; siteBase?: string; journeyLimit?: number },
): ShareContent | null {
  const match = target.matchId ? board.matches.find((m) => m.id === target.matchId) : null;
  const drawId = match?.drawId ?? target.drawId;
  if (kind === "palmares" || (kind === "photo" && !match)) return drawId ? palmaresContent(i18n, board, tournament, drawId, options) : null;
  return match ? resultContent(i18n, board, tournament, match.id, options) : null;
}

/**
 * Équipe du joueur dans un match ou un tableau (la première qu'il a inscrite), pour orienter un match nul.
 */
export function viewerTeam(board: TournamentBoard, target: ShareTarget, userId: string | null): string | null {
  if (!userId) return null;
  const match = target.matchId ? board.matches.find((m) => m.id === target.matchId) : null;
  const candidates = match ? [match.teamA, match.teamB] : board.teams.filter((t) => t.drawId === target.drawId).map((t) => t.id);
  return candidates.find((id) => registeredBy(board, id, userId)) ?? null;
}
