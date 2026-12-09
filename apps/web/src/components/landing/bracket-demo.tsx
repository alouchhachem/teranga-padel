import { useTranslations } from "next-intl";
import { phaseLabel } from "@tournois/core";
import { useCoreI18n } from "@/lib/i18n";

type Match = [string, number, string, number];

const ROUNDS: { phase: "r4" | "r2"; matches: Match[] }[] = [
  {
    phase: "r4",
    matches: [
      ["Lyon", 3, "Nantes", 1],
      ["Lille", 0, "Rennes", 2],
    ],
  },
  { phase: "r2", matches: [["Lyon", 2, "Rennes", 1]] },
];

function Team({ name, score, winner }: { name: string; score: number; winner: boolean }) {
  return (
    <div className={`flex items-center justify-between rounded-full px-4 py-2 text-sm ${winner ? "bg-accent font-semibold text-on-accent" : "bg-foreground/10"}`}>
      <span>{name}</span>
      <span className="font-display">{score}</span>
    </div>
  );
}

export function BracketDemo() {
  const t = useTranslations("vitrine.live");
  const i18n = useCoreI18n();
  return (
    <section className="relative overflow-hidden py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-4xl leading-[1.05] sm:text-5xl">
            {t.rich("title", { accent: (chunks) => <span className="text-accent">{chunks}</span> })}
          </h2>
          <p className="mt-4 text-muted">{t("text")}</p>
          <div className="mt-6 flex flex-wrap gap-2 text-sm">
            {(["website", "app", "bigScreen"] as const).map((key, i) => (
              <span key={key} className={`rounded-full px-4 py-2 ${i === 0 ? "bg-foreground text-background" : "border border-line"}`}>
                {t(key)}
              </span>
            ))}
          </div>
        </div>
        <div className="rounded-3xl border border-line bg-background-deep/70 p-6" aria-label={t("bracketLabel")}>
          <div className="grid grid-cols-2 items-center gap-6">
            {ROUNDS.map((round) => (
              <div key={round.phase} className="space-y-6">
                <p className="text-xs uppercase tracking-wider text-muted">{phaseLabel(i18n, round.phase)}</p>
                {round.matches.map(([a, sa, b, sb]) => (
                  <div key={a + b} className="space-y-1.5">
                    <Team name={a} score={sa} winner={sa > sb} />
                    <Team name={b} score={sb} winner={sb > sa} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
