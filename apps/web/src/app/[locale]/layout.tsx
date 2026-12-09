import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Saira, Space_Grotesk } from "next/font/google";
import { notFound } from "next/navigation";
import { AUTO_DARK_THEME, DEFAULT_THEME, themes } from "@tournois/core";
import { LOCALES } from "@tournois/i18n";
import { ThemeSync } from "@/components/theme-sync";
import { routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/i18n-server";
import { themeScript, themeStyles } from "@/lib/theme";
import "../globals.css";

const saira = Saira({ variable: "--font-saira", weight: "900", subsets: ["latin", "latin-ext"] });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin", "latin-ext"] });

/** Une version prérendue de chaque page par langue. */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: "Teranga Padel", template: "%s · Teranga Padel" },
    description: t("description"),
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: themes[DEFAULT_THEME].colors.background },
    { media: "(prefers-color-scheme: dark)", color: themes[AUTO_DARK_THEME].colors.background },
  ],
};

/** Textes non envoyés au navigateur : la vitrine est rendue entièrement côté serveur. */
const SERVER_ONLY_NAMESPACES = ["vitrine", "pricing", "legal", "meta"];

/*
 * Thème : rendu statique avec le thème par défaut, puis le script bloquant de <head>
 * pose le thème choisi (localStorage) avant le premier affichage. Pas de cookies() ici,
 * pour garder le rendu statique (cacheComponents) ; la langue vient de l'adresse (/en/…).
 */
export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const messages = await getMessages();
  const clientMessages = Object.fromEntries(Object.entries(messages).filter(([ns]) => !SERVER_ONLY_NAMESPACES.includes(ns)));
  return (
    <html
      lang={locale}
      data-theme={DEFAULT_THEME}
      suppressHydrationWarning
      className={`${saira.variable} ${spaceGrotesk.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <NextIntlClientProvider messages={clientMessages}>
          <ThemeSync />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
