import { useTranslations } from "next-intl";

const AUDIENCES = ["organizers", "players", "supporters"] as const;

export function Audiences() {
  const t = useTranslations("vitrine.audiences");
  return (
    <section className="bg-foreground text-background">
      <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
        <h2 className="max-w-3xl font-display text-4xl leading-[1.05] sm:text-6xl">
          {t.rich("title", { accent: (chunks) => <span className="text-glow">{chunks}</span> })}
        </h2>
        <div className="mt-14 grid gap-8 md:grid-cols-3">
          {AUDIENCES.map((a, i) => (
            <div key={a} className="border-t-2 border-background pt-6">
              <p className="font-display text-sm text-glow">0{i + 1}</p>
              <h3 className="mt-2 font-display text-2xl">{t(`${a}.title`)}</h3>
              <p className="mt-3 text-background/70">{t(`${a}.text`)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
