import { useTranslations } from "next-intl";
import { ScreenHeader, card } from "./ui";

/** Section du back-office prévue à un lot suivant. */
export function BackOfficeSoon({ tournamentId, title, text }: { tournamentId: string; title: string; text: string }) {
  const t = useTranslations("tournament.soon");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${tournamentId}`} label={t("back")} title={title} />
      <div className={`${card} flex flex-col gap-2 p-5`}>
        <span className="self-start rounded-full bg-glow px-3 py-1 text-xs font-semibold text-accent">{t("badge")}</span>
        <p className="text-[15px] text-muted">{text}</p>
      </div>
    </div>
  );
}
