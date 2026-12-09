"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { signInWithGoogle } from "@/lib/auth-actions";
import { Link } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { FormMessage } from "./fields";

/**
 * Logo « G » officiel de Google (4 couleurs), tel que fourni dans les règles de marque de Google Identity :
 * jamais recoloré ni déformé.
 */
export function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden focusable="false" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

/**
 * Bouton « Continuer avec Google » selon les règles de marque de Google : fond blanc, bordure #747775, texte #1F1F1F
 * (variante claire, lisible sur tous les thèmes du site), logo à gauche, forme arrondie.
 */
const googleButton =
  "flex min-h-14 w-full items-center justify-center gap-3 rounded-full border border-[#747775] bg-white px-6 py-2 text-center font-[Roboto,Arial,sans-serif] text-[15px] font-medium text-[#1F1F1F] transition hover:bg-[#F8F9FA] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";

function GoogleSubmit() {
  const t = useTranslations("auth.google");
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={googleButton}>
      <GoogleLogo />
      <span>{pending ? t("redirecting") : t("continue")}</span>
    </button>
  );
}

/** Séparateur « ou » entre Google et le formulaire e-mail / mot de passe. */
export function OrSeparator() {
  const t = useTranslations("auth.google");
  return (
    <div className="flex items-center gap-3 text-sm text-muted" role="separator">
      <span className="h-px flex-1 bg-line" aria-hidden />
      <span>{t("or")}</span>
      <span className="h-px flex-1 bg-line" aria-hidden />
    </div>
  );
}

/**
 * « Continuer avec Google » : action serveur → écran Google → /auth/confirm (PKCE) → page d'origine (`next`, gardé
 * dans le cookie de retour) ou Mon espace. `error` : clé du message d'un essai précédent (`?erreur=` de la connexion).
 * `terms` : rappel des conditions (création de compte : la case n'est pas cochée quand on passe par Google).
 */
export function GoogleSignIn({ next, error, terms = false }: { next?: string | null; error?: string | null; terms?: boolean }) {
  const t = useTranslations("auth.google");
  const errorText = useErrorText();
  const [state, action] = useActionState(signInWithGoogle, null);
  const message = state?.error?.message ?? error;
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="google-sign-in">
      {next && <input type="hidden" name="suivant" value={next} />}
      <input type="hidden" name="locale" value={useLocale()} />
      <FormMessage message={message ? errorText(message) : undefined} />
      <GoogleSubmit />
      {terms && (
        <p className="text-center text-[13px] leading-[18px] text-muted">
          {t.rich("terms", {
            terms: (chunks) => (
              <Link href="/conditions" target="_blank" className="text-accent underline">
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href="/confidentialite" target="_blank" className="text-accent underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}
    </form>
  );
}
