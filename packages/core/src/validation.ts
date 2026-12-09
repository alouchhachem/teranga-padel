import { z } from "zod";
import { msg } from "./i18n";
import { maxChars, minChars } from "./zod-messages";

/*
 * Schémas des formulaires d'authentification. Les messages sont des clés traduisibles (`msg`) :
 * l'interface les affiche avec `translateMessage`, dans la langue de l'utilisateur.
 */

export const emailSchema = z
  .string()
  .trim()
  .min(1, msg("errors.validation.emailRequired"))
  .pipe(z.email(msg("errors.validation.emailInvalid")));
export const passwordSchema = z.string().min(8, minChars(8));
export const displayNameSchema = z.string().trim().min(2, minChars(2)).max(50, maxChars(50));

/** Case « J'accepte les conditions d'utilisation… » : obligatoire à l'inscription. */
export const acceptTermsSchema = z.literal(true, {
  error: msg("errors.validation.acceptTerms"),
});

export const signInSchema = z.object({
  email: emailSchema,
  // À la connexion, on ne réimpose pas la longueur : seul le serveur sait si le mot de passe est bon.
  password: z.string().min(1, msg("errors.validation.passwordRequired")),
});

export const signUpSchema = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: acceptTermsSchema,
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

/** Nouveau mot de passe (après le lien de récupération), saisi deux fois. */
export const newPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, msg("errors.validation.confirmPassword")),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: msg("errors.validation.passwordsMismatch"),
  });

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type NewPasswordInput = z.infer<typeof newPasswordSchema>;

/** Erreurs par champ (premier message de chaque champ, sous forme de clé traduisible). */
export type FieldErrors<T> = Partial<Record<keyof T & string, string>>;

/**
 * Valide `values` avec `schema` : renvoie les données si tout est bon,
 * sinon le premier message d'erreur de chaque champ (clé à traduire avec `translateMessage`).
 */
export function validateForm<S extends z.ZodType<Record<string, unknown>>>(
  schema: S,
  values: unknown,
): { success: true; data: z.infer<S> } | { success: false; errors: FieldErrors<z.infer<S>> } {
  const result = schema.safeParse(values);
  if (result.success) return { success: true, data: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !(key in errors)) errors[key] = issue.message;
  }
  return { success: false, errors: errors as FieldErrors<z.infer<S>> };
}
