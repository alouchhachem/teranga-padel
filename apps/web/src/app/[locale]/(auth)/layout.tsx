import { Logo } from "@/components/landing/logo";

/**
 * Pages d'authentification : le contenu des maquettes mobiles dans une colonne centrée,
 * sous l'en-tête (logo) de la vitrine.
 */
export default function AuthLayout({ children }: LayoutProps<"/[locale]">) {
  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-linear-to-b from-background to-background-deep" />
      <header className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 pt-2 pb-8 sm:pt-10 sm:pb-16">
        {children}
      </main>
    </div>
  );
}
