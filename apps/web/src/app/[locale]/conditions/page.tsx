import { getTranslations } from "next-intl/server";
import { LEGAL_PATHS } from "@tournois/core";
import { LegalPage } from "@/components/legal/legal-page";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("legal.docs.terms");
  return pageMetadata(LEGAL_PATHS.terms, t("title"), t("description"));
}

export default function Page() {
  return <LegalPage doc="terms" />;
}
