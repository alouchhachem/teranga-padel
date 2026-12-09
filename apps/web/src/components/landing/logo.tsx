import { useTranslations } from "next-intl";
import { BRAND_NAME } from "@tournois/core";
import { TrophyIcon } from "@/components/trophy-icon";
import { Link } from "@/i18n/navigation";

export function Logo({ className = "" }: { className?: string }) {
  const t = useTranslations("common");
  return (
    <Link href="/" className={`flex items-center gap-2 font-display text-xl ${className}`} aria-label={t("logoLabel")}>
      <TrophyIcon size={32} />
      <span>
        {BRAND_NAME.start}
        <span className="text-accent">{BRAND_NAME.end}</span>
      </span>
    </Link>
  );
}
