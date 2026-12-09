import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import {
  BRAND_NAME,
  displayableUrl,
  formatDateRange,
  isThemeId,
  logoMark,
  publicTournamentPath,
  siteUrl,
  sportLabel,
  themes,
  tournamentInitials,
  type Translate,
} from "@tournois/core";
import { LOCALES, type Locale } from "@tournois/i18n";
import { getPublicTournament, type Database } from "@tournois/supabase";
import { SITE_URL } from "@/lib/i18n-server";

/**
 * Image d'aperçu des liens partagés (Open Graph, 1200×630) d'un tournoi publié qui n'a pas d'affiche :
 * logo (ou initiales), nom, sport · ville, dates et adresse de la page, aux couleurs de la page (Vert stade si
 * chacun garde ses couleurs). `?langue=en` : langue des libellés. Lecture sans session (jamais un brouillon).
 */
const OG_SIZE = { width: 1200, height: 630 };

let fonts: Promise<{ name: string; data: Buffer; weight: 900 | 600; style: "normal" }[]> | null = null;
function loadFonts() {
  fonts ??= Promise.all([
    readFile(join(process.cwd(), "assets/og/Saira-Black.ttf")).then((data) => ({ name: "Saira", data, weight: 900 as const, style: "normal" as const })),
    readFile(join(process.cwd(), "assets/og/SpaceGrotesk-SemiBold.ttf")).then((data) => ({ name: "Space Grotesk", data, weight: 600 as const, style: "normal" as const })),
  ]);
  return fonts;
}

export async function GET(request: Request, { params }: RouteContext<"/api/apercu/[slug]">) {
  const { slug } = await params;
  const requested = new URL(request.url).searchParams.get("langue");
  const locale: Locale = (LOCALES as readonly string[]).includes(requested ?? "") ? (requested as Locale) : "fr";
  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = await getPublicTournament(supabase, slug).catch(() => null);
  if (result?.status !== "ok" || result.data.preview) return new Response(null, { status: 404 });
  const { board, page, media, city, publicSlug } = result.data;
  const t = (await getTranslations({ locale })) as unknown as Translate;
  const i18n = { t, locale };
  const colors = themes[page.theme !== "visitor" && isThemeId(page.theme) ? page.theme : "stade"].colors;
  const name = board.tournament.name;
  const nameSize = name.length > 48 ? 58 : name.length > 28 ? 72 : 88;
  const [vx, vy, vw] = logoMark.viewBox.split(" ").map(Number);
  // Le rendu de l'aperçu lit le PNG et le JPEG (pas le WebP) : sinon, les initiales.
  const logoUrl = media.logoUrl && /\.(png|jpg)$/.test(media.logoUrl) ? media.logoUrl : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          color: colors.text,
          fontFamily: "Space Grotesk",
          background: `radial-gradient(circle at 85% 10%, ${colors.glow} 0, transparent 520px), linear-gradient(${colors.background}, ${colors.backgroundDeep})`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          {logoUrl ? (
            <div style={{ display: "flex", width: 132, height: 132, borderRadius: 66, background: "#FFFFFF", border: `5px solid ${colors.accent}`, alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- rendu de l'image d'aperçu (satori) */}
              <img src={logoUrl} width={88} height={88} style={{ objectFit: "contain" }} alt="" />
            </div>
          ) : (
            <div style={{ display: "flex", width: 132, height: 132, borderRadius: 66, background: colors.accent, color: colors.onAccent, alignItems: "center", justifyContent: "center", fontFamily: "Saira", fontSize: 44 }}>
              {tournamentInitials(name)}
            </div>
          )}
          <div style={{ display: "flex", fontSize: 30, color: colors.accent, letterSpacing: 2 }}>{sportLabel(i18n, board.tournament.sport).toLocaleUpperCase(locale)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontFamily: "Saira", fontSize: nameSize, lineHeight: 1.02 }}>{name}</div>
          <div style={{ display: "flex", fontSize: 34, color: colors.textMuted }}>
            {[city, formatDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn)].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 28 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width={52} height={52} viewBox={`${vx} ${vy} ${vw} ${vw}`}>
              {logoMark.accent.map((d) => (
                <path key={d} d={d} fill={colors.accent} />
              ))}
              {logoMark.ink.map((d) => (
                <path key={d} d={d} fill={colors.text} />
              ))}
            </svg>
            <div style={{ display: "flex", fontFamily: "Saira", fontSize: 36 }}>
              {BRAND_NAME.start}
              <span style={{ color: colors.accent }}>{BRAND_NAME.end}</span>
            </div>
          </div>
          <div style={{ display: "flex", color: colors.textMuted }}>{displayableUrl(siteUrl(SITE_URL, publicTournamentPath(publicSlug)))}</div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: await loadFonts(),
      headers: { "Cache-Control": "public, max-age=600, s-maxage=600" },
    },
  );
}
