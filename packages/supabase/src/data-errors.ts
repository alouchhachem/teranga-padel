import { isSportId, msg } from "@tournois/core";

/**
 * Erreurs des requêtes de données (PostgREST / fonctions SQL), converties en messages traduisibles.
 *
 * `DataError.message` est une clé de `@tournois/i18n` produite par `msg` (« errors.data.network »,
 * « errors.sql.drawFullCount|{"count":16} ») : l'interface l'affiche avec `translateMessage`.
 * Les fonctions SQL lèvent des messages en français (la base n'a pas de langue) : ceux que l'on connaît
 * sont reconnus et remplacés par leur clé ; les autres reçoivent un message générique.
 */
export type DataErrorKind = "network" | "forbidden" | "not_found" | "invalid" | "conflict" | "unknown";

export class DataError extends Error {
  kind: DataErrorKind;
  constructor(kind: DataErrorKind, message: string) {
    super(message);
    this.name = "DataError";
    this.kind = kind;
  }
}

/** Message générique de chaque catégorie (clé traduisible). */
export const DATA_ERROR_MESSAGES: Record<DataErrorKind, string> = {
  network: "errors.data.network",
  forbidden: "errors.data.forbidden",
  not_found: "errors.data.not_found",
  invalid: "errors.data.invalid",
  conflict: "errors.data.conflict",
  unknown: "errors.data.unknown",
};

const CONSTRAINTS = [
  "courts_name_unique",
  "tournaments_dates_check",
  "tournament_days_hours_check",
  "draws_dates_check",
  "draws_pools_check",
  "draws_qualified_check",
  "teams_position_unique",
  "pool_teams_team_unique",
  "matches_number_unique",
  "tournaments_public_slug_key",
  "tournaments_public_slug_check",
  "tournaments_predictions_check",
  "tournaments_media_check",
  "tournaments_gallery_check",
  "tournaments_currency_check",
  "draws_entry_fee_check",
  "payments_amount_check",
  "tournaments_sponsor_display_check",
  "tournament_sponsors_name_check",
  "tournament_sponsors_url_check",
  "tournament_sponsors_logo_check",
  "tournament_sponsors_one_main",
  "courts_sponsor_fkey",
  "tournaments_payment_instructions_check",
] as const;

const sport = (value: string) => (isSportId(value) ? `@core.sports.${value}.inline` : value);

/**
 * Messages levés par nos fonctions SQL (`raise exception`), du texte exact à la clé `errors.sql.*`.
 * Les `%` de Postgres deviennent des groupes ; `params` les nomme (et les convertit si besoin).
 */
const SQL_MESSAGES: { pattern: RegExp; key: string; params?: (match: RegExpExecArray) => Record<string, string | number> }[] = [
  // Classement ASPS
  { pattern: /^Fiche introuvable\.$/, key: "playerNotFound" },
  { pattern: /^Place (\d+) hors du tournoi \((\d+) paires\)\.$/, key: "rankOutside", params: (m) => ({ place: Number(m[1]), pairs: Number(m[2]) }) },
  { pattern: /^Un tournoi dames ne compte que des joueuses\.$/, key: "womenOnly" },
  { pattern: /^Réservé à l'ASPS\.$/, key: "aspsOnly" },
  { pattern: /^Tournoi introuvable ou déjà envoyé\.$/, key: "rankingSubmitted" },
  { pattern: /^Tournoi introuvable ou déjà validé\.$/, key: "rankingValidated" },
  { pattern: /^Votre compte est déjà relié à une fiche du classement\.$/, key: "accountLinked" },
  { pattern: /^Cette fiche est déjà reliée à un compte\.$/, key: "playerLinked" },
  { pattern: /^Demande introuvable ou déjà traitée\.$/, key: "claimResolved" },
  { pattern: /^Le propriétaire du tournoi ne peut pas être changé\.$/, key: "ownerLocked" },
  { pattern: /^Le sport ne peut plus être changé : le tournoi a déjà des tableaux\.$/, key: "sportLocked" },
  { pattern: /^Un tableau sort des nouvelles dates du tournoi : modifiez d'abord sa période\.$/, key: "drawOutsideDates" },
  { pattern: /^Ce jour est en dehors des dates du tournoi\.$/, key: "dayOutside" },
  { pattern: /^La période du tableau doit être comprise dans les dates du tournoi\.$/, key: "drawPeriod" },
  { pattern: /^En (\w+), un tableau est en simple ou en double\.$/, key: "drawKindPlayers", params: (m) => ({ sport: sport(m[1]) }) },
  { pattern: /^En (\w+), un tableau regroupe des équipes \(ni simple ni double\)\.$/, key: "drawKindTeam", params: (m) => ({ sport: sport(m[1]) }) },
  {
    pattern: /^Le tableau compte déjà (\d+) équipes : impossible d'en prévoir (\d+)\.$/,
    key: "teamCountTooLow",
    params: (m) => ({ teams: Number(m[1]), count: Number(m[2]) }),
  },
  { pattern: /^Impossible de passer en simple : des équipes ont deux joueurs\.$/, key: "singleHasPairs" },
  { pattern: /^Nommez l'équipe\.$/, key: "teamName" },
  { pattern: /^En simple ou en double, le seed se saisit pour chaque joueur\.$/, key: "seedPerPlayer" },
  { pattern: /^Le tableau est complet \((\d+) équipes\)\.$/, key: "drawFullCount", params: (m) => ({ count: Number(m[1]) }) },
  { pattern: /^En simple, une équipe compte un seul joueur\.$/, key: "singleOnePlayer" },
  { pattern: /^En double, une équipe compte deux joueurs\.$/, key: "doubleTwoPlayers" },
  { pattern: /^En sport collectif, le seed se saisit pour l'équipe, pas pour les joueurs\.$/, key: "seedPerTeam" },
  { pattern: /^Connectez-vous pour créer un tournoi\.$/, key: "signInToCreate" },
  { pattern: /^Ajoutez au moins un terrain\.$/, key: "courtsRequired" },
  { pattern: /^Le dernier match doit être après le premier\.$/, key: "lastMatchBeforeFirst" },
  { pattern: /^Vous ne pouvez pas modifier ce tournoi\.$/, key: "cannotEditTournament" },
  { pattern: /^Gardez au moins un terrain\.$/, key: "courtsKeepOne" },
  { pattern: /^Tableau introuvable\.$/, key: "drawNotFound" },
  { pattern: /^Équipe introuvable\.$/, key: "teamNotFound" },
  { pattern: /^Cette équipe est placée dans une poule : régénérez les poules d'abord\.$/, key: "teamInPoolRegenerate" },
  { pattern: /^Cette équipe est placée dans une poule : supprimez ou régénérez les poules d'abord\.$/, key: "teamInPoolDelete" },
  { pattern: /^Les poules sont générées : supprimez-les d'abord pour changer le nombre de poules, de qualifiés ou le type\.$/, key: "poolsGenerated" },
  { pattern: /^Connectez-vous pour vous inscrire\.$/, key: "signInToRegister" },
  { pattern: /^Les inscriptions de ce tournoi ne sont pas encore ouvertes\.$/, key: "registrationNotOpen" },
  { pattern: /^Les inscriptions de ce tableau sont fermées\.$/, key: "registrationClosed" },
  { pattern: /^Les inscriptions de ce tableau sont closes : la date limite est passée\.$/, key: "registrationExpired" },
  { pattern: /^Le tableau est complet : plus aucune place disponible\.$/, key: "drawFull" },
  {
    pattern: /^Vous avez déjà (\d+) demandes en attente pour ce tableau : attendez la réponse de l'organisateur\.$/,
    key: "tooManyPending",
    params: (m) => ({ count: Number(m[1]) }),
  },
  { pattern: /^Un joueur attendu\.$/, key: "playersExpected", params: () => ({ count: 1 }) },
  { pattern: /^Deux joueurs attendus\.$/, key: "playersExpected", params: () => ({ count: 2 }) },
  { pattern: /^Nommez l'équipe \(2 caractères minimum\)\.$/, key: "teamNameMin" },
  { pattern: /^Nom du joueur : 2 à 80 caractères\.$/, key: "playerNameLength" },
  { pattern: /^Numéro de téléphone invalide\.$/, key: "phoneInvalid" },
  { pattern: /^Vous avez déjà inscrit cette équipe dans ce tableau\.$/, key: "alreadyRegistered" },
  { pattern: /^Vous ne pouvez pas modifier ce tableau\.$/, key: "cannotEditDraw" },
  { pattern: /^Un match du tableau a déjà un score : les poules ne peuvent plus être régénérées\.$/, key: "scoredNoRegenerate" },
  { pattern: /^Le tableau compte (\d+) poules\.$/, key: "poolCountMismatch", params: (m) => ({ count: Number(m[1]) }) },
  { pattern: /^Pas assez d'équipes confirmées : au moins 2 par poule\.$/, key: "notEnoughTeams" },
  { pattern: /^Les poules doivent contenir toutes les équipes confirmées du tableau, une seule fois\.$/, key: "poolsIncomplete" },
  { pattern: /^Chaque poule compte au moins 2 équipes\.$/, key: "poolMinTeams" },
  { pattern: /^Rencontres de poule incomplètes\.$/, key: "poolMatchesIncomplete" },
  { pattern: /^Structure de la phase finale incomplète\.$/, key: "knockoutIncomplete" },
  { pattern: /^Équipes introuvables dans les poules de ce tableau\.$/, key: "teamsNotInPools" },
  { pattern: /^Choisissez une équipe d'une autre poule\.$/, key: "chooseOtherPool" },
  { pattern: /^Un match du tableau a déjà un score : les poules sont figées\.$/, key: "scoredFrozen" },
  { pattern: /^Un match du tableau a déjà un score : les poules ne peuvent plus être supprimées\.$/, key: "scoredNoDelete" },
  // Lots 3 et 4 : planning, scores, consolante, scores saisis par les joueurs
  { pattern: /^Les poules sont générées : supprimez-les d'abord pour changer la consolante\.$/, key: "consolationLocked" },
  { pattern: /^Structure de la consolante incomplète\.$/, key: "consolationIncomplete" },
  { pattern: /^Match introuvable\.$/, key: "matchNotFound" },
  { pattern: /^Les deux équipes du match ne sont pas encore connues\.$/, key: "teamsUnknown" },
  { pattern: /^Score invalide\.$/, key: "scoreInvalid" },
  { pattern: /^Le vainqueur doit être l'une des deux équipes du match\.$/, key: "winnerNotInMatch" },
  { pattern: /^Choisissez le vainqueur du match\.$/, key: "chooseWinner" },
  { pattern: /^Il faut un vainqueur : complétez le score ou le départage\.$/, key: "winnerRequired" },
  { pattern: /^Le vainqueur ne correspond pas au score\.$/, key: "winnerMismatch" },
  {
    pattern: /^Correction impossible : le match n°(\d+) \(suivant dans le tableau\) a déjà commencé\. Effacez d'abord son score\.$/,
    key: "correctionBlocked",
    params: (m) => ({ number: Number(m[1]) }),
  },
  { pattern: /^Vous ne pouvez pas saisir le score de ce match\.$/, key: "cannotScore" },
  { pattern: /^Ce match est terminé : corrigez ou effacez son score\.$/, key: "matchFinished" },
  { pattern: /^Appareil invalide\.$/, key: "liveDevice" },
  { pattern: /^Événements LIVE invalides\.$/, key: "liveInvalid" },
  { pattern: /^Trop d'événements pour ce match\.$/, key: "liveTooMany" },
  { pattern: /^Réaction invalide\.$/, key: "reactionInvalid" },
  { pattern: /^Ce match n'est pas en cours\.$/, key: "matchNotLive" },
  { pattern: /^Vous ne pouvez pas modifier le planning de ce tournoi\.$/, key: "cannotPlan" },
  { pattern: /^Choisissez un terrain et une heure de début\.$/, key: "courtAndTime" },
  { pattern: /^Terrain introuvable\.$/, key: "courtNotFound" },
  { pattern: /^Connectez-vous pour saisir un score\.$/, key: "signInToScore" },
  { pattern: /^La saisie des scores par les joueurs n'est pas activée pour ce tournoi\.$/, key: "playerScoringOff" },
  { pattern: /^Vous ne jouez pas ce match\.$/, key: "notYourMatch" },
  { pattern: /^Ce match a déjà un score\.$/, key: "alreadyScored" },
  { pattern: /^Votre adversaire a déjà saisi un score : confirmez-le ou contestez-le\.$/, key: "opponentReported" },
  { pattern: /^Aucun score à confirmer pour ce match\.$/, key: "nothingToConfirm" },
  { pattern: /^Seule l'équipe adverse peut confirmer ce score\.$/, key: "opponentOnly" },
  // Lot 6 : page publique, suivi des tournois
  { pattern: /^Connectez-vous pour suivre un tournoi\.$/, key: "signInToFollow" },
  { pattern: /^Tournoi introuvable\.$/, key: "tournamentNotFound" },
  // Pronostics
  { pattern: /^Connectez-vous pour faire vos pronostics\.$/, key: "signInToPredict" },
  { pattern: /^Les pronostics ne sont pas ouverts pour ce tableau\.$/, key: "predictionsOff" },
  { pattern: /^Les pronostics ouvriront quand les places de la phase finale seront connues\.$/, key: "predictionsWaiting" },
  { pattern: /^Les pronostics sont clos : la phase finale a commencé\.$/, key: "predictionsClosed" },
  { pattern: /^Pronostic incomplet : choisissez le vainqueur de chaque match\.$/, key: "predictionIncomplete" },
  // Suggestions et problèmes
  { pattern: /^Connectez-vous pour envoyer un message\.$/, key: "signInToFeedback" },
  { pattern: /^Vous avez envoyé beaucoup de messages aujourd'hui : réessayez demain\.$/, key: "feedbackTooMany" },
  { pattern: /^Message : 5 à 2000 caractères\.$/, key: "feedbackLength" },
  { pattern: /^Capture d'écran introuvable : joignez-la à nouveau\.$/, key: "screenshotMissing" },
  { pattern: /^Contexte technique invalide\.$/, key: "feedbackContext" },
  { pattern: /^Réservé à l'administrateur\.$/, key: "adminOnly" },
  { pattern: /^Réponse : 4000 caractères au plus\.$/, key: "replyTooLong" },
  { pattern: /^Demande introuvable\.$/, key: "feedbackNotFound" },
  // Liste d'attente et duplication
  { pattern: /^Il reste des places dans ce tableau : ajoutez l'équipe directement\.$/, key: "waitlistNotFull" },
  { pattern: /^La liste d'attente a changé : rechargez la page\.$/, key: "waitlistChanged" },
  { pattern: /^Inscription introuvable\.$/, key: "registrationNotFound" },
  // Inscription sans compte
  { pattern: /^Adresse e-mail invalide\.$/, key: "emailInvalid" },
  { pattern: /^Acceptez les conditions d'utilisation et la politique de confidentialité\.$/, key: "acceptTerms" },
  {
    pattern: /^Cette adresse e-mail a déjà (\d+) demandes en attente pour ce tableau : attendez la réponse de l'organisateur\.$/,
    key: "tooManyPendingEmail",
    params: (m) => ({ count: Number(m[1]) }),
  },
  { pattern: /^Trop de demandes envoyées depuis cet appareil : réessayez dans une heure\.$/, key: "guestRateDevice" },
  { pattern: /^Trop de demandes pour cette adresse e-mail aujourd'hui : réessayez demain\.$/, key: "guestRateEmail" },
  { pattern: /^Cette équipe est déjà inscrite avec cette adresse e-mail dans ce tableau\.$/, key: "guestAlreadyRegistered" },
  { pattern: /^Nom de l'équipe : 80 caractères au plus\.$/, key: "teamNameMax" },
  { pattern: /^Votre équipe est placée dans une poule : contactez l'organisateur pour vous retirer\.$/, key: "withdrawInPool" },
  { pattern: /^Vous ne pouvez pas dupliquer ce tournoi\.$/, key: "cannotDuplicate" },
  { pattern: /^Nom du tournoi : 3 à 80 caractères\.$/, key: "tournamentNameLength" },
  { pattern: /^Choisissez la date de début du nouveau tournoi\.$/, key: "duplicateStartRequired" },
  // Équipe d'organisation par lien
  { pattern: /^Seul l'organisateur gère l'équipe d'organisation\.$/, key: "teamOrganizerOnly" },
  { pattern: /^Le code à 4 chiffres est réservé au lien co-organisateur\.$/, key: "pinCoOrganizerOnly" },
  { pattern: /^Ouvrez une session pour rejoindre l'équipe\.$/, key: "joinNeedsSession" },
  { pattern: /^Créez un compte Teranga Padel pour utiliser cette fonction\.$/, key: "accountRequired" },
  { pattern: /^Valeur invalide\.$/, key: "invalidValue" },
  // Logo et affiche
  { pattern: /^Image d'un autre tournoi\.$/, key: "mediaOtherTournament" },
  { pattern: /^Image introuvable : envoyez-la à nouveau\.$/, key: "mediaMissing" },
  { pattern: /^Seuls l'organisateur et les co-organisateurs modifient le logo et l'affiche\.$/, key: "mediaForbidden" },
  { pattern: /^Image inconnue\.$/, key: "mediaUnknown" },
  { pattern: /^Dimensions de l'affiche manquantes\.$/, key: "posterSize" },
  // Sponsors
  { pattern: /^Seuls l'organisateur et les co-organisateurs gèrent les sponsors\.$/, key: "sponsorsForbidden" },
  { pattern: /^Nom du sponsor : 1 à 60 caractères\.$/, key: "sponsorName" },
  { pattern: /^Douze sponsors au plus par tournoi\.$/, key: "sponsorsMax" },
  { pattern: /^Sponsor introuvable\.$/, key: "sponsorNotFound" },
  { pattern: /^Dimensions du logo manquantes\.$/, key: "sponsorLogoSize" },
  { pattern: /^Ordre des sponsors invalide : rechargez la page\.$/, key: "sponsorsOrder" },
  { pattern: /^Réglages des sponsors invalides\.$/, key: "sponsorDisplayInvalid" },
  // Appels et annonces
  { pattern: /^Seule l'équipe d'organisation peut appeler les équipes\.$/, key: "callForbidden" },
  { pattern: /^Les deux équipes du match ne sont pas encore connues\.$/, key: "callTeamsUnknown" },
  { pattern: /^Ce match est terminé : plus d'appel possible\.$/, key: "callFinished" },
  { pattern: /^Seuls l'organisateur et les co-organisateurs envoient des annonces\.$/, key: "announcementForbidden" },
  { pattern: /^L'annonce doit faire entre 1 et 280 caractères\.$/, key: "announcementLength" },
  // Galerie photos
  { pattern: /^Seuls l'organisateur et les co-organisateurs règlent la galerie photos\.$/, key: "galleryForbidden" },
  { pattern: /^Connectez-vous pour ajouter des photos\.$/, key: "signInToAddPhotos" },
  { pattern: /^La galerie photos n'est pas activée pour ce tournoi\.$/, key: "galleryOff" },
  { pattern: /^La galerie photos est fermée : les photos ont été supprimées\.$/, key: "galleryClosed" },
  { pattern: /^Seule l'équipe d'organisation ajoute des photos à ce tournoi\.$/, key: "galleryTeamOnly" },
  { pattern: /^Photo invalide : elle doit être réduite à 2000 px et 2 Mo au plus\.$/, key: "photoInvalid" },
  { pattern: /^La galerie est complète \((\d+) photos\)\.$/, key: "galleryFull", params: (m) => ({ count: Number(m[1]) }) },
  { pattern: /^Vous avez ajouté (\d+) photos en une heure : réessayez plus tard\.$/, key: "galleryHourly", params: (m) => ({ count: Number(m[1]) }) },
  { pattern: /^Photo introuvable\.$/, key: "photoNotFound" },
  { pattern: /^Photo introuvable : envoyez-la à nouveau\.$/, key: "photoMissing" },
  { pattern: /^Vous ne pouvez pas retirer cette photo\.$/, key: "photoCannotDelete" },
  { pattern: /^Connectez-vous pour signaler une photo\.$/, key: "signInToReport" },
  { pattern: /^Vous avez signalé beaucoup de photos : réessayez plus tard\.$/, key: "reportTooMany" },
  { pattern: /^Secret invalide\.$/, key: "cleanupSecret" },
  // Suppression du compte
  { pattern: /^Connectez-vous pour supprimer votre compte\.$/, key: "signInToDelete" },
  { pattern: /^Compte introuvable\.$/, key: "accountNotFound" },
  { pattern: /^Un accès par lien n'est pas un compte : utilisez « Quitter »\.$/, key: "linkNotAccount" },
  { pattern: /^Transfert impossible : choisissez un co-organisateur de ce tournoi\.$/, key: "transferImpossible" },
  // Paiements
  { pattern: /^Seuls l'organisateur et les co-organisateurs gèrent les paiements\.$/, key: "paymentsForbidden" },
  { pattern: /^Montant invalide\.$/, key: "amountInvalid" },
  { pattern: /^Montant invalide : cette monnaie n'a pas de décimales\.$/, key: "amountNoDecimals" },
  { pattern: /^La monnaie ne peut plus être changée : des paiements sont enregistrés\.$/, key: "currencyLocked" },
  { pattern: /^Moyen de paiement inconnu\.$/, key: "paymentMethodUnknown" },
  { pattern: /^Date de paiement invalide\.$/, key: "paymentDateInvalid" },
  { pattern: /^Note : 200 caractères au plus\.$/, key: "paymentNoteTooLong" },
  { pattern: /^Ce paiement est annulé\.$/, key: "paymentCancelled" },
  { pattern: /^Motif d'annulation inconnu\.$/, key: "cancelReasonUnknown" },
  { pattern: /^Monnaie inconnue\.$/, key: "currencyUnknown" },
  { pattern: /^Prix : par équipe ou par joueur\.$/, key: "feeUnitUnknown" },
  // Relances de paiement
  { pattern: /^Canal de relance inconnu\.$/, key: "reminderChannelUnknown" },
  { pattern: /^Message de relance : 1000 caractères au plus\.$/, key: "reminderMessageTooLong" },
  { pattern: /^Choisissez entre 1 et 200 équipes à relancer\.$/, key: "reminderTeamsCount" },
  { pattern: /^Comment payer : 500 caractères au plus\.$/, key: "paymentInstructionsTooLong" },
  { pattern: /^Date limite de paiement invalide\.$/, key: "paymentDeadlineInvalid" },
  { pattern: /^Relance automatique inconnue\.$/, key: "reminderStageUnknown" },
];

/** Clé traduisible d'un message levé par une fonction SQL du projet ; null s'il est inconnu. */
export function sqlMessageKey(message: string): string | null {
  const text = message.trim();
  for (const entry of SQL_MESSAGES) {
    const match = entry.pattern.exec(text);
    if (match) return msg(`errors.sql.${entry.key}`, entry.params?.(match));
  }
  return null;
}

type PostgrestLike = { code?: string; message?: string; details?: string | null; hint?: string | null };

/** Convertit n'importe quelle erreur (PostgREST, fetch, DataError) en DataError au message traduisible. */
export function toDataError(error: unknown): DataError {
  if (error instanceof DataError) return error;
  // fetch a échoué (réseau coupé, serveur injoignable)
  if (error instanceof TypeError) return new DataError("network", DATA_ERROR_MESSAGES.network);
  const e = (error ?? {}) as PostgrestLike;
  const message = e.message ?? "";
  if (/fetch|network|Failed to|Load failed/i.test(message) && !e.code) {
    return new DataError("network", DATA_ERROR_MESSAGES.network);
  }
  const constraint = CONSTRAINTS.find((name) => message.includes(name) || e.details?.includes(name));
  const constraintMessage = constraint ? `errors.constraint.${constraint}` : null;
  const own = sqlMessageKey(message);
  switch (e.code) {
    case "42501":
      return new DataError("forbidden", own ?? DATA_ERROR_MESSAGES.forbidden);
    case "PGRST116":
    case "P0002":
      return new DataError("not_found", own ?? DATA_ERROR_MESSAGES.not_found);
    case "23505":
      return new DataError("conflict", constraintMessage ?? own ?? DATA_ERROR_MESSAGES.conflict);
    case "23514":
    case "23502":
    case "22P02":
    case "22023":
    case "22007":
    case "22008":
    case "22023":
    case "P0001":
      return new DataError("invalid", constraintMessage ?? own ?? DATA_ERROR_MESSAGES.invalid);
  }
  if (e.code && e.code.startsWith("PGRST3")) return new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return new DataError("unknown", DATA_ERROR_MESSAGES.unknown);
}

/** Message (clé traduisible) d'une erreur quelconque. */
export function getDataErrorMessage(error: unknown): string {
  return toDataError(error).message;
}
