import { tournamentInitials } from "@tournois/core";

/**
 * Logo du tournoi (maquette Logo-Affiche) : l'image dans un rond blanc cerclé de la couleur du thème, ou, sans
 * logo, les initiales du tournoi sur la couleur du thème. Décoratif : le nom du tournoi est toujours écrit à côté.
 * `className` : taille et taille du texte des initiales (ex. « size-16 text-xl »).
 */
export function TournamentLogo({ name, logoUrl, className = "" }: { name: string; logoUrl: string | null | undefined; className?: string }) {
  if (logoUrl) {
    return (
      <span aria-hidden className={`grid shrink-0 place-items-center overflow-hidden rounded-full border-[3px] border-accent bg-white ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- image publique du bucket, déjà réduite (512 px) */}
        <img src={logoUrl} alt="" className="size-[70%] object-contain" />
      </span>
    );
  }
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-accent font-display text-on-accent ${className}`}>
      {tournamentInitials(name)}
    </span>
  );
}
