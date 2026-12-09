import type { Sponsor } from "@tournois/core";

/**
 * Logo d'un sponsor (image publique du bucket, contenue sans recadrage) ou, sans logo, son nom. Toujours posé
 * sur une vignette claire (les logos sont faits pour un fond blanc) : `className` règle la taille de la
 * vignette, `textClassName` celle du nom.
 */
export function SponsorMark({
  sponsor,
  className = "",
  textClassName = "text-base",
  decorative = false,
  plain = false,
}: {
  sponsor: Pick<Sponsor, "name" | "logoUrl">;
  className?: string;
  textClassName?: string;
  /** Le nom est déjà écrit à côté (lien, liste) : l'image n'a pas besoin de texte de remplacement. */
  decorative?: boolean;
  /** Déjà posé sur un fond clair : pas de vignette blanche en plus. */
  plain?: boolean;
}) {
  return (
    <span className={`flex min-w-0 items-center justify-center overflow-hidden rounded-xl ${plain ? "" : "bg-white"} text-[#0B2423] ${className}`}>
      {sponsor.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- image publique du bucket, déjà réduite (800 px)
        <img src={sponsor.logoUrl} alt={decorative ? "" : sponsor.name} className="max-h-full max-w-full object-contain" />
      ) : (
        <span className={`truncate px-1 text-center font-display leading-tight ${textClassName}`}>{sponsor.name}</span>
      )}
    </span>
  );
}
