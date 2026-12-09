import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

function Card({ title, text, visual, className = "" }: { title: string; text: string; visual: ReactNode; className?: string }) {
  return (
    <article className={`flex flex-col justify-between gap-6 overflow-hidden rounded-3xl bg-background/[0.06] p-6 ${className}`}>
      <div className="flex min-h-32 items-center justify-center" aria-hidden>
        {visual}
      </div>
      <div>
        <h3 className="font-display text-xl">{title}</h3>
        <p className="mt-2 text-sm text-background/70">{text}</p>
      </div>
    </article>
  );
}

const pill = "rounded-full bg-background px-3 py-1 text-xs font-semibold text-foreground";

export function Features() {
  const t = useTranslations("vitrine.features");
  return (
    <section id="fonctionnalites" className="bg-foreground text-background">
      <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <h2 className="max-w-2xl font-display text-4xl leading-[1.05] sm:text-5xl">{t("title")}</h2>
        <p className="mt-4 max-w-2xl text-background/70">{t("text")}</p>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <Card
            title={t("teams.title")}
            text={t("teams.text")}
            visual={
              <div className="flex -space-x-3">
                {["A", "B", "C", "D"].map((l, i) => (
                  <span key={l} className={`grid size-12 place-items-center rounded-full border-4 border-foreground font-display ${i % 2 ? "bg-glow text-foreground" : "bg-background text-accent"}`}>
                    {l}
                  </span>
                ))}
              </div>
            }
          />
          <Card
            title={t("formats.title")}
            text={t("formats.text")}
            visual={
              <div className="flex flex-wrap justify-center gap-2">
                <span className={pill}>{t("formats.pools")}</span>
                <span className={pill}>{t("formats.knockout")}</span>
                <span className={pill}>{t("formats.league")}</span>
                <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-on-accent">+ {t("formats.mixed")}</span>
              </div>
            }
          />
          <Card
            title={t("planning.title")}
            text={t("planning.text")}
            visual={
              <div className="grid w-full max-w-56 grid-cols-3 gap-1.5">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className={`h-6 rounded-md ${[1, 3, 5, 6].includes(i) ? "bg-background" : i === 4 ? "bg-accent" : "bg-background/15"}`} />
                ))}
              </div>
            }
          />
          <Card title={t("referees.title")} text={t("referees.text")} visual={<span className="font-display text-6xl text-background">🟨 🟥</span>} />
          <Card
            className="md:col-span-1"
            title={t("registration.title")}
            text={t("registration.text")}
            visual={
              <div className="w-full max-w-56 space-y-2">
                <span className="block h-8 rounded-lg bg-background/15" />
                <span className="block h-8 rounded-lg bg-background/15" />
                <span className="block h-8 rounded-full bg-accent" />
              </div>
            }
          />
          <Card
            title={t("live.title")}
            text={t("live.text")}
            visual={
              <div className="flex items-center gap-3 rounded-2xl bg-background px-5 py-3 font-display text-foreground">
                <span>LYO</span>
                <span className="text-3xl text-accent">2 – 1</span>
                <span>NAN</span>
              </div>
            }
          />
        </div>
      </div>
    </section>
  );
}
