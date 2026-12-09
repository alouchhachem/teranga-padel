import { useTranslations } from "next-intl";
import { GlowBackground } from "@/components/glow-background";
import { Link } from "@/i18n/navigation";

/** Page introuvable (adresse inconnue, tournoi ou tableau inaccessible). */
export default function NotFound() {
  const t = useTranslations("common");
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <GlowBackground />
      <h1 className="font-display text-4xl">{t("notFound.title")}</h1>
      <p className="text-muted">{t("notFound.text")}</p>
      <Link href="/" className="mt-3 text-accent hover:underline">
        ← {t("backHome")}
      </Link>
    </main>
  );
}
