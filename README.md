# TournaONE

Gestion de tournois multisports — site web + app iOS/Android, mêmes comptes et mêmes données.

## Architecture

```
apps/
  web/        Next.js 16 (App Router, Tailwind 4)
  mobile/     Expo SDK 58 (Expo Router) — iOS / Android
packages/
  core/       Logique métier pure partagée : sports, validation (zod)
  supabase/   Types de la base + requêtes typées (le client est injecté)
  i18n/       Langues prises en charge + messages d'interface (un JSON par langue)
supabase/
  migrations/ Schéma SQL versionné (source de vérité des données)
```

- **Un seul backend Supabase** : Auth, Postgres et RLS servent le web et le mobile.
- **Les règles d'accès vivent dans la base (RLS)**, pas dans les apps : les deux clients sont protégés de la même façon.
- **Les requêtes sont partagées** : `packages/supabase` expose des fonctions `fn(supabase, ...)`.
  Chaque app crée son client (cookies via `@supabase/ssr` sur le web, AsyncStorage sur mobile) et le passe en paramètre.
- Les packages sont consommés en TypeScript source (pas d'étape de build).

## Démarrage

Prérequis : Node 22, pnpm 10, Docker (pour Supabase en local).

```bash
pnpm install
pnpm db:start          # lance Supabase en local, affiche l'URL et la clé publishable
```

Copier `apps/web/.env.example` → `apps/web/.env.local` et `apps/mobile/.env.example` → `apps/mobile/.env`, puis y coller les valeurs.

```bash
pnpm dev:web           # http://localhost:3000
pnpm dev:mobile        # Expo : scanner le QR code avec Expo Go
```

## Scripts

| Commande | Rôle |
| --- | --- |
| `pnpm dev` | web + mobile en parallèle |
| `pnpm typecheck` / `pnpm lint` | vérifications sur tout le monorepo |
| `pnpm db:reset` | recrée la base locale depuis les migrations |
| `pnpm db:types` | régénère `packages/supabase/src/database.types.ts` |
| `pnpm test` | tests (core, supabase, i18n : clés identiques dans les 6 langues + aucun texte en dur) |

Nouvelle table : `supabase migration new <nom>` → écrire le SQL (avec RLS) → `pnpm db:reset` → `pnpm db:types`.

Ajouter une dépendance mobile : `cd apps/mobile && npx expo install <paquet>` (versions compatibles avec le SDK) ; si la commande échoue, `pnpm add <paquet>@<version>` avec la version indiquée dans `node_modules/expo/bundledNativeModules.json`.

## Authentification

E-mail + mot de passe ou Google (voir « Continuer avec Google »), un seul compte pour le site et l'app. Le compte n'est utilisable qu'après le clic
sur le lien de confirmation (`enable_confirmations = true` dans `supabase/config.toml`).

- **Liens des e-mails** (`supabase/templates/`, dans la langue du compte, voir « Langues ») : `{{ .RedirectTo }}?token_hash=…&type=email|recovery`.
  `RedirectTo` vaut `https://<site>/auth/confirm` côté web (route qui appelle `verifyOtp` puis redirige)
  et `Linking.createURL('auth/confirm')` côté mobile (`tournois://auth/confirm`, `exp://…/--/auth/confirm` dans Expo Go).
  Les apps passent toujours une URL **sans paramètre** : le modèle ajoute `?token_hash=…` tel quel.
  En local, les e-mails arrivent dans Inbucket (`supabase status` affiche l'URL).
- **Web** : server actions (`src/lib/auth-actions.ts`) avec validation zod, `/mon-espace` protégé par le proxy
  et revérifié côté serveur. Les lectures de session sont sous `<Suspense>` (cacheComponents).
- **Mobile** : `AuthProvider` (`src/lib/auth.tsx`) et `Stack.Protected` : connecté → onglets, visiteur → accueil.
- Messages d'erreur partagés : `getAuthError` (`packages/supabase`).

### Continuer avec Google

Le fournisseur Google est activé dans le projet Supabase (identifiant client et secret saisis dans le tableau de bord, **jamais
dans le code**). Adresses de retour autorisées : `https://tournaone.com/**`, `https://www.tournaone.com/**`,
`http://localhost:3000/**`, `https://tournaone.vercel.app/**`, `tournois://**`, `exp://**`. Données demandées à Google :
`email profile` (nom, e-mail vérifié, photo). Code commun : `packages/supabase/src/oauth.ts` (classement des erreurs, nom Google,
`completeOAuthProfile`).

- **Site** : bouton « Continuer avec Google » (`components/auth/google.tsx`, logo officiel, variante claire des règles de marque de
  Google, séparateur « ou ») sur `/connexion`, `/inscription` (aussi « Créer mon compte » pré-rempli après une inscription sans
  compte) et l'écran « Demande envoyée ». Action serveur `signInWithGoogle` : `signInWithOAuth` (PKCE, vérificateur dans le cookie
  `sb-…-auth-token-code-verifier`, `prompt=select_account`), `?suivant=` gardé dans le cookie de retour `tournaone-suivant`, puis
  Google. Retour sur le callback existant `/auth/confirm?fournisseur=google&langue=<langue>` (`handleOAuthReturn`,
  `lib/auth-confirm.ts`) : `exchangeCodeForSession`, profil complété, page d'origine (`/de/t/<tournoi>`…) ou Mon espace. Échec :
  `/connexion?erreur=<cancelled|disabled|unverified|signup_disabled|failed>&suivant=…` avec le message traduit (`errors.oauth.*`).
  Supabase renvoie les erreurs dans l'adresse (`error`, `error_code`, `error_description`) : annulation sur l'écran Google =
  `access_denied` sans code (vérifié sur le projet) ; compte banni = `error_code=user_banned` (code de `supabase/auth`).
- **App (Expo Go)** : même bouton (`components/google-sign-in.tsx`) sur Connexion et Créer un compte. Flux par navigateur
  (`lib/oauth.ts`) : `signInWithOAuth` (`skipBrowserRedirect`, vérificateur PKCE dans AsyncStorage) → `WebBrowser.openAuthSessionAsync`
  → retour `Linking.createURL('auth/google')` (`tournois://auth/google` installée, `exp://…/--/auth/google` dans Expo Go) →
  `exchangeCodeForSession`. L'écran `auth/google` traite aussi le lien profond (Android) et le retour d'Expo web ; un même code
  n'est échangé qu'une fois. Aucune dépendance ajoutée (`expo-web-browser` et `expo-linking` étaient déjà là ; `Linking.createURL`
  fait ce que ferait `makeRedirectUri` d'`expo-auth-session`). **Bouton Google natif** (identifiants OAuth iOS / Android,
  `@react-native-google-signin/google-signin` + `signInWithIdToken`) : avec les builds pour les stores, il demande un build de
  développement (impossible dans Expo Go).
- **Profil** : la base crée le profil sans nom (début de l'e-mail) et en français ; après la connexion, la langue du profil devient
  celle du site / de l'app (comme une connexion par mot de passe) et le nom affiché prend le nom Google **seulement s'il était
  vide** (aucun nom saisi, pas d'identité e-mail, nom par défaut). Un nom choisi n'est jamais remplacé. La photo Google reste dans
  les métadonnées du compte (Supabase Auth) : elle n'est ni affichée ni copiée dans `profiles.avatar_url`.
- **Comptes existants** (liaison automatique de Supabase Auth, vérifiée dans le code de `supabase/auth` :
  `DetermineAccountLinking`, `createAccountFromExternalIdentity`) : une adresse **vérifiée par Google** égale à celle d'un compte
  existant relie l'identité Google à **ce compte** (même compte, mot de passe toujours valable, nom et langue gardés, métadonnées
  Google ajoutées). Si ce compte n'avait jamais confirmé son e-mail, Supabase le confirme, **retire l'identité e-mail et son mot
  de passe** et reprend les métadonnées de Google (protection contre la prise de compte préalable) : on se connecte ensuite avec
  Google (ou « Mot de passe oublié »). Une adresse Google non vérifiée ne relie rien (rare : comptes Gmail et Workspace sont vérifiés).
  Aucune sécurité désactivée.
- **Inscriptions sans compte** : le déclencheur `on_auth_user_link_guest_teams` (insert / `email_confirmed_at` / `last_sign_in_at`)
  rattache aussi les équipes d'un compte Google (adresse vérifiée par Google) ; `claim_guest_registrations` aussi. Test SQL :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/connexion_google.sql` (écritures de
  Supabase Auth reproduites dans l'ordre : nouveau compte, compte créé déjà vérifié, compte e-mail relié, adresse non vérifiée).
  Aucune migration.
- **Vérifié** (site `next start` 1440 / 390, app Expo web 390, sans compte Google réel) : la vraie requête `/authorize` du projet
  redirige vers `accounts.google.com/o/oauth2/v2/auth` avec `client_id`, `redirect_uri` = callback Supabase, `scope=email profile`,
  `state` et PKCE `s256` ; annulation par le vrai callback Supabase (`error=access_denied`) → message ; retour réussi simulé (code
  PKCE émis pour un compte de test `delivered+…@resend.dev` en complétant son `flow_state`, supprimé ensuite) → session, page
  d'origine `/de/t/<tournoi>`, nom « Test Google » et langue `de`, nom choisi gardé ensuite ; compte désactivé → message. Captures :
  `docs/captures/google/` (`site-1440-*`, `site-390-*`, `app-390-*`).
- **À tester avec un vrai compte Google** : connexion et création (site et app dans Expo Go, iOS et Android), retour sur un tournoi
  (`?suivant=`), compte e-mail existant à la même adresse, inscription sans compte rattachée. Écran de consentement Google : nom de
  l'app, logo, liens vers `/confidentialite` et `/conditions`, domaine autorisé, passage « En production » (sinon seuls les
  comptes de test de la console Google peuvent se connecter).

### Mode démo (développement uniquement)

Pour voir l'espace connecté sans backend Supabase, une session factice (Alex Martin) :

```bash
# mobile : jamais actif dans un build de production (__DEV__)
cd apps/mobile && EXPO_PUBLIC_DEMO_SESSION=1 npx expo start --clear
# web : seulement avec `next dev` (NODE_ENV=development)
cd apps/web && TERANGA_PADEL_DEMO_SESSION=1 npx next dev
```

Sur mobile, « Se déconnecter » quitte la session démo jusqu'au prochain rechargement.

## Langues (i18n)

Le site et l'app existent en **français** (langue d'origine), **anglais**, **espagnol**, **allemand**, **polonais**
et **néerlandais**. Messages partagés dans `packages/i18n/messages/<langue>.json`, regroupés par espaces de noms
(`common`, `vitrine`, `auth`, `tournament`, `core`, `errors`…), au format ICU (pluriels, `select`, balises).

- **Web** : `next-intl`. Préfixe d'URL « as-needed » : français sans préfixe (`/tarifs`), autres langues préfixées
  avec les mêmes segments (`/en/tarifs`, `/de/mon-espace`). Le proxy (`src/proxy.ts`) rafraîchit la session Supabase,
  protège `/mon-espace`, puis choisit la langue : cookie `NEXT_LOCALE`, sinon `Accept-Language`, langue non prise
  en charge → anglais. `<html lang>`, `canonical` et `hreflang` (+ `x-default`) sont générés par page.
  `/auth/confirm` reste sans préfixe et redirige vers la page de la langue du compte.
- **Mobile** : `use-intl` + `expo-localization` (langue de l'appareil par défaut, choix mémorisé dans AsyncStorage).
  `Intl.PluralRules` est complété au démarrage pour Hermes (`@tournois/i18n/plural-rules`, pluriels polonais compris).
- **Choix manuel** : sélecteur dans l'en-tête et le pied de page de la vitrine et dans « Apparence et langue »
  (site et app). Connecté, la langue est aussi enregistrée dans `profiles.locale`, recopiée par la base dans
  les métadonnées du compte : c'est elle qui choisit la langue des e-mails.
- **`packages/core` ne contient aucune phrase** : ses fonctions reçoivent `{ t, locale }` (`CoreI18n`) et lisent
  les messages `core.*` ; les erreurs de validation sont des clés `errors.*` traduites à l'affichage. Les données
  saisies (noms de tournois, d'équipes…) ne sont pas traduites ; les noms de poules (« Poule A » en base)
  sont affichés selon la langue via leur position.
- **Formats** : dates, nombres et prix via `Intl` (`fr-FR`, `en-GB`, `es-ES`, `de-DE`, `pl-PL`, `nl-NL`), prix en euros.

**Règle : tout nouveau texte d'interface passe par les messages, dans les 6 langues.** `pnpm test` échoue si
une clé manque, si les paramètres ICU diffèrent du français, si un pluriel n'a pas les formes de sa langue
(polonais : `one`, `few`, `many`, `other`) ou si un texte en dur est détecté dans les apps ou les packages
(`packages/i18n/scripts/check-hardcoded.mjs`).

**Ajouter une clé** : l'écrire dans `fr.json` puis dans les 5 autres fichiers (même chemin, mêmes paramètres),
l'utiliser avec `useTranslations("espace")` (web, composant client), `getTranslations` (web, serveur) ou
`useTranslations` de `use-intl` (mobile). Les types des clés sont dérivés de `fr.json`.

**Ajouter une langue** : ajouter son code dans `LOCALES`, `LOCALE_NAMES` et `INTL_LOCALES`
(`packages/i18n/src/index.ts`), créer `messages/<code>.json` (copie traduite de `fr.json`), l'importer dans
l'app mobile (`src/lib/i18n.tsx`) et les tests (`packages/core/src/test-i18n.ts`, le web la charge seul),
vérifier ses règles de pluriel dans `plural-rules.ts`, élargir la contrainte `profiles_locale_check` par une
migration et ajouter une branche aux modèles d'e-mails.

### E-mails dans la langue du compte

`supabase/templates/confirmation.html` et `recovery.html` (et leurs sujets dans `supabase/config.toml`)
choisissent la langue avec `{{ if eq (print .Data.locale) "en" }}…{{ else }}français{{ end }}`. `.Data` sont les
métadonnées du compte : `locale` est envoyée à l'inscription (`options.data.locale`, web et mobile) puis
synchronisée depuis `profiles.locale` par un déclencheur. Sans langue connue : français.

En local, `pnpm db:start` les applique. **Sur le projet hébergé** (une fois le SMTP configuré), pousser la
configuration Auth (modèles et sujets compris) :

```bash
npx supabase link --project-ref <ref-du-projet>
npx supabase config push
```

## Tournois, tableaux et équipes (lot 1)

- **Schéma** : `supabase/migrations/20261116000000_tournaments.sql` (tournois, jours, terrains, membres,
  tableaux, formats de score par phase en jsonb, équipes, joueurs) avec RLS par rôle
  (organisateur / co-organisateur : écriture ; arbitre : lecture ; public : tournois publiés et publics,
  équipes seulement si le tableau les montre).
- **Multisport** : la fiche de chaque sport (`packages/core/src/sports.ts`) fixe les participants
  (joueurs en simple/double ou équipe nommée), le score, le match nul, le barème et les formats proposés.
- **Logique partagée testée** : `pnpm test` (vitest, `packages/core`) — qualifiés, phases, formats,
  poids et têtes de série, formulaires.
- **Tests SQL sans Docker** : sur un Postgres 16 nu,
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot1_rls.sql`.
- **Écrans** : web `/mon-espace` et `/mon-espace/tournois/[id]/…` ; mobile bouton « + » puis `tournoi/[id]/…`.
  Captures : `docs/captures/lot1/`.

## Inscriptions par lien, poules et matchs (lot 2)

- **Schéma** : `supabase/migrations/20261117000000_generation.sql` — statut des équipes
  (`pending` / `confirmed` / `rejected`, `registered_by`, `contact_phone`), ouverture et date de clôture
  du lien, tables `pools`, `pool_teams` et `matches` (places de phase finale en jsonb typé, colonnes de
  planning et de score prévues pour les lots suivants, format de score = celui de la phase).
- **Inscriptions** : formulaire public `/t/<public_slug>/inscription/<draw_id>` (web ; l'app partage le lien,
  `EXPO_PUBLIC_SITE_URL`). Avec ou sans compte (voir « Inscription sans compte ») ; « Se connecter » ramène au
  formulaire (`?suivant=`, cookie gardé jusqu'à la confirmation de l'e-mail). La demande passe uniquement par
  `register_team` (security definer) : tournoi publié, lien ouvert et non clos, tableau non complet,
  pas de doublon pour ce compte, 3 demandes en attente au plus par compte et par tableau. Seules les équipes
  confirmées comptent (effectif, têtes de série, poules) et sont publiques.
- **Génération** : calcul en TypeScript (`packages/core/src/generation.ts`, testé) — serpentin ou tirage
  (graine injectable, têtes de série protégées), round-robin par la méthode du cercle, phase finale complète
  avec barrages et appariements (1er contre 2e d'une autre poule, meilleurs contre moins bons). L'aperçu est
  exactement ce qui est enregistré : `save_draw_generation` vérifie la cohérence et remplace poules et matchs en
  une transaction ; `swap_pool_teams` échange deux équipes ; tout est figé dès qu'un match a un score.
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot2_rls.sql`.
- **Écrans** : web `…/tableaux/[drawId]/poules` et `…/matchs`, demandes et lien dans `…/equipes` ;
  mobile `tournoi/[id]/tableau/[drawId]/poules` et `…/matchs`. Captures : `docs/captures/lot2/`.

## Planning (lot 3)

- **Schéma** : `supabase/migrations/20261119000000_planning_scores.sql`. Un match placé a un terrain (`court_id`),
  une heure de début (`starts_at`) et, s'il le faut, une durée personnalisée (`duration_minutes` ; vide = durée
  standard du tableau, `draws.match_minutes`). Plage horaire jour par jour : `tournament_days`. Toutes les heures
  s'entendent à l'heure du tournoi (Europe/Paris) : `isoFromLocal` / `localFromIso` (`packages/core/src/planning.ts`).
- **Logique partagée testée** (`planning.ts`) : conflits (terrain occupé, équipe déjà en jeu, hors de la plage du
  jour — avant le premier ou après le dernier début de match —, jour hors du tableau, match de phase finale placé
  avant la fin d'un match dont il dépend), placement automatique, retard en un clic (avec les conflits créés).
  Les conflits sont recalculés à chaque affichage : « placer malgré le conflit » laisse le match en rouge et dans
  « À traiter » jusqu'à ce que le conflit disparaisse.
- **Placement automatique (V1)** : tout le tournoi, un tableau ou une phase ; journées de poule en alternant les
  poules, puis tours de la phase finale après la fin prévue des tours dont ils dépendent ; au plus tôt, terrain par
  terrain, dans la plage de chaque jour et la période du tableau ; une équipe connue ne joue jamais deux matchs à la
  fois (pas de repos minimum) ; les matchs placés ne bougent pas (« tout replanifier » avec confirmation, jamais un
  match commencé) ; option « ne rien placer avant maintenant » pendant le tournoi ; aperçu avant validation.
- **Écriture** : `schedule_matches` (organisateur et co-organisateurs ; un arbitre est refusé), une transaction
  pour un placement, un placement automatique ou un retard. Durée standard : `draws.match_minutes` (planning et
  formulaire du tableau).
- **Écrans** : web `…/planning` (frise 30 min par terrain, glisser-déposer ou clic puis heure exacte au pas de
  5 min, liste « À placer » filtrable par tableau et phase) ; mobile onglet Planning (feuilles de placement).
  Les matchs en conflit sur un même terrain s'affichent côte à côte. Captures : `docs/captures/lot3-4/`.

## Scores, classements et phase finale (lot 4)

- **Score** (`packages/core/src/scores.ts`) : `{ kind: "sets", sets: [[6,4],[3,6],[10,8]], lastSetPoints }` ou
  `{ kind: "goals", a, b, extraTime, shootout }`, saisi selon le format de la **phase** du match (sets en jeux avec
  tie-break, super tie-break décisif, sets à N jeux, volley en points, buts/points avec prolongation et tirs au but,
  format personnalisé). `checkScore` refuse les scores impossibles (6-5, 10-9 en super tie-break, sets en trop…) ;
  nul permis seulement en poule d'un sport qui l'autorise ; en phase finale il faut un vainqueur (départage du
  format, ou équipe qualifiée désignée s'il n'y en a pas). Forfait (sans score) et abandon (score partiel).
  Le point en or (réglage du tableau) ne change pas le score final.
- **Base** : `save_match_result`, `clear_match_result`, `set_match_live` (organisateur, co-organisateurs,
  arbitres ; security definer). La base recalcule le vainqueur (`match_score_winner`), classe les poules
  (`pool_standings`) et **remplit la phase finale** (`refresh_draw_bracket`) après chaque score : qualifiés directs
  dès qu'une poule est terminée, meilleurs 2es/3es et non-qualifiés quand toutes les poules le sont, vainqueur
  (ou perdant, pour la consolante) au tour suivant. Une correction qui changerait une place d'un match déjà commencé
  est refusée avec un message clair (effacer d'abord son score).
- **Critères de classement** (identiques en TypeScript, `standings.ts`, et en SQL ; ordre réglable par tableau depuis les formats par sport, ci-dessous les règles d'origine) : 1. points (barème du tableau ;
  forfait = 0 point pour l'équipe forfait) ; 2. points des matchs entre équipes à égalité ; 3. différence de sets
  (tennis, padel, volley) ou de buts/points ; 4. différence de jeux (super tie-break compté 1-0), de points (volley)
  ou buts marqués ; 5. tête de série puis ordre de la poule. Entre poules (meilleurs 2es…) : moyennes par match des
  critères 1, 3 et 4, puis tête de série.
- **Consolante** (option du tableau, figée après la génération) : perdants du 1er tour complet de la phase finale,
  ou équipes non qualifiées des poules (classées comme les meilleurs 2es, barrages si besoin) ; formats propres par
  phase (`draw_phase_formats.bracket = 'consolation'`) ; planifiée et saisie comme les autres matchs.
- **Score saisi par les joueurs** (option du tournoi, désactivée par défaut) : le compte qui a inscrit une équipe
  (`teams.registered_by`) propose le score de son match (`report_match_score`), le compte de l'équipe adverse
  confirme ou conteste (`respond_match_score`) ; non confirmé ou contesté → « À traiter » ; l'organisateur peut
  toujours valider ou corriger. Écran joueur minimal : web `/mon-espace/mes-matchs`, mobile Profil → Mes matchs.
- **Droits** : organisateur et co-organisateurs = tout (l'équipe d'organisation reste à l'organisateur, lot 8) ; arbitres = scores uniquement ; joueurs = leur match via
  l'option ; public = lecture des matchs si le tournoi est publié et public (pas des propositions).
- **Écrans** : « Matchs & scores » (matchs du jour — aujourd'hui, sinon le prochain jour, sinon le dernier —, en
  cours en tête, filtres avec compteurs, recherche d'un joueur, non planifiés en bas), choix Score final / LIVE
  (LIVE : score point par point, voir lot 5), score final, matchs du tableau
  (classements, phase finale, consolante, vainqueur), tableau de bord (terrains, vainqueurs, « À traiter » :
  conflits, scores manquants des matchs passés, scores proposés ou contestés).
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot3_4.sql`.

## Formats et barèmes officiels par sport

- **Par défaut** (nouveaux tableaux) : le format et le barème **officiels** de chaque sport — fédération française quand
  elle existe (FFF, FFHB, FFT), sinon FIBA, FIVB — sauf au rugby, où le **rugby à 7** (2 × 7, 3 / 2 / 1) est proposé
  par défaut et le rugby à XV en option. Les formats courts de tournoi sont des **options** nommées en tête de la liste
  de chaque phase (« Officiel FFF (recommandé) » ou « Rugby à 7 (recommandé) », puis « Foot à 5 », « 3x3 FIBA »,
  « Beach-volley », « Format court FFT », « Rugby à XV »…), puis « Personnalisé… ». Tableau récapitulatif, sources et simplifications,
  sport par sport : [`docs/formats-par-sport.md`](docs/formats-par-sport.md).
- **Sources** : football — FFF (règlements généraux et règlements de ligues : 3 / 1 / 0, forfait 0, confrontation
  directe d'abord), IFAB (2 × 45, prolongation 2 × 15) ; basketball — FIBA (4 × 10, prolongations de 5 min, 2 / 1 / 0,
  3x3 : 10 min ou 21 points, prolongation « premier à 2 points ») ; handball — FFHB (3 / 2 / 1) et IHF (2 × 30, deux
  prolongations de 2 × 5 puis jets de 7 m, option 2 / 1 / 0) ; volleyball — FIVB (3 sets gagnants, 5e en 15, barème
  3 / 2 / 1 / 0, victoires puis points puis ratios ; beach 2 sets de 21) ; tennis et padel — FFT (format n°1, format n°2,
  formats courts à 4 jeux avec tie-break à 4-4 ; padel : point décisif et super tie-break) ; rugby — World Rugby
  (à 7 par défaut : 2 × 7, mort subite, 3 / 2 / 1 ; à XV : 2 × 40, 4 / 2 / 0, bonus à 4 essais, défensif à 7 points,
  proposé d'abord) et FFR / LNR (XV, au choix : 4 / 2 / 0, bonus offensif à 3 essais d'écart, défensif à 5 points).
- **Simplifications** principales : départages « particuliers » (différence entre ex aequo) remplacés par la
  confrontation directe en points puis les critères généraux ; jets de 7 m et coups de pied au but comptés comme des tirs
  au but ; bonus rugby seulement si les essais sont saisis ; pas de période de mort subite après la prolongation à XV ;
  3x3 sans limite de 22 points. Détails : `docs/formats-par-sport.md`.
- **Moteur** (`score-formats.ts`, `scores.ts`, `live.ts`) : prolongation en plusieurs périodes (`extraTimePeriods`) et
  plusieurs prolongations avant les tirs au but (`extraTimeRounds`), mort subite / premier à N points dans la
  prolongation (`extraTimeTarget`), match arrêté à N points (`targetPoints`, 3x3), tie-break et super tie-break en
  N points, point décisif réglé par le format (`decisivePoint` ; absent : réglage « Point en or » du tableau, comme
  avant). LIVE : boutons +1 / +2 / +3 au basket (+1 / +2 en 3x3), Essai +5 / Transfo +2 / Pénalité-drop +3 au rugby
  (essais comptés). Score final du rugby : essais facultatifs (un essai vaut au moins 5 points).
- **Classement** (`standing-rules.ts`, `standings.ts` et SQL `pool_standings`) : barème complet du tableau
  (`draws.standing_rules`, jsonb) — points de l'équipe forfait, barème au set décisif (FIVB : 3-2 = 2 pts, 2-3 = 1 pt),
  bonus offensif (écart d'essais ou nombre d'essais) et défensif (écart maximum), **ordre des critères** de départage
  choisi par l'organisateur (points, victoires, confrontation directe, différence et ratio de sets / buts, différence et
  ratio de jeux / points, marqués, essais), puis tête de série. Entre poules : mêmes critères sans confrontation
  directe, en moyenne par match. `standing_rules` vide (tableaux existants) = règles d'origine, inchangées.
- **Formulaire du tableau** (site et app) : liste des formats par phase, éditeur « Personnalisé » complet, section
  **Classement des poules** (barème nommé ou personnalisé, rappel du barème officiel, ordre de départage), durée standard
  proposée de nouveau à chaque changement de format des poules ; choisir « Rugby à 7 », « Rugby à XV », « 3x3 » ou
  « Beach-volley » pour les poules propose le barème associé.
- **Base** : migration additive `20261126000000_formats_sports.sql` (colonne, contrôle `is_standing_rules`,
  `pool_standings`, `save_draw`, page publique et écran). Test : `psql -f supabase/tests/stub_supabase.sql -f
  supabase/migrations/*.sql -f supabase/tests/formats_sports.sql` (FIVB, bonus FFR et World Rugby, forfait −1, départage
  personnalisé, phase finale, rétrocompatibilité). Sur la base réelle, classements et phases finales des tournois
  existants identiques avant et après la migration (instantané comparé).
- Captures : `docs/captures/formats/` (`site-*` : site 1440 ; `site-390-*` : site sur téléphone ; `app-*` : app, Expo web
  390 px ; `public-*`, `ecran-*` : page publique et écran TV).

## LIVE scoring (lot 5)

- **Qui** : organisateur, co-organisateurs et arbitres (jamais les joueurs, même avec « score saisi par les joueurs »). Entrée :
  feuille du match (Matchs & scores, site et app) → **LIVE scoring** (« Reprendre le score en direct » si le match est en cours).
  « Démarrer le match » reste séparé ; ouvrir le LIVE d'un match à venir le passe « en cours ».
- **Écrans de l'arbitre** : site `…/matchs/<id>/live` (maquette Live-Scoring-Web : boutons +1 de part et d'autre, tableau au centre,
  raccourcis **← / →** point de l'équipe de gauche / droite, **Z** annuler, derniers points ; sur téléphone, maquette Live-Scoring) ;
  app `tournoi/[id]/live/[matchId]` (Live-Scoring, Live-Foot-Mobile). Choix de l'équipe au service au début (tennis, padel, volley),
  gros boutons, « Annuler », info « Point en or : oui/non — réglé dans le tableau » (ou le format du match), chrono avec pause /
  reprise, fin / début de période, fil du match minute par minute, tirs au but (réussi / manqué). **TERMINER LE MATCH** (match pas
  fini au score : abandon, match arrêté) ouvre le score final pré-rempli ; une fois le match fini au score, **VALIDER LE RÉSULTAT**
  enregistre le score final par `save_match_result` (classements et phase finale à jour comme au lot 4). Égalité sans départage en
  phase finale : score final pré-rempli pour désigner l'équipe qualifiée. App : écran gardé allumé (`expo-keep-awake`) et léger retour
  haptique (`expo-haptics`) sur un appareil réel.
- **Moteur de comptage** (`packages/core/src/live.ts`, testé dans `live.test.ts`) : le match est un **journal d'événements** (point,
  but, service, chrono, fin de période, tir au but) ; le score est **dérivé** du journal (fonction pure `liveState`), annuler = retirer
  le dernier événement (hors départs / pauses du chrono). Selon le format de la phase : 0-15-30-40, avantage ou **point en or** (réglage
  du tableau), tie-break en 7 points à 2 d'écart à X-X (6-6 par défaut), super tie-break décisif en 10 points, tie-break décisif,
  sets à N jeux ; service alterné à chaque jeu, au 1er point puis tous les 2 points en tie-break, set suivant à l'équipe qui a reçu en
  premier ; volley : sets de 25 (set décisif selon le format), 2 points d'écart, l'équipe qui gagne l'échange sert ; sports
  chronométrés : périodes et durée du format, prolongation (durée du format, 10 min sinon ; répétée au basket) puis tirs au but
  (5 tirs puis mort subite) quand le départage l'exige (phase finale, ou poule d'un sport sans nul). Libellés partagés :
  `live-labels.ts` (situation « Set 2 · jeu 6 · avantage … », périodes, historique, fil du match).
- **Points des tie-breaks** : le score final garde `tiebreaks` (`{ kind: "sets", sets: [[7,6],[6,0]], tiebreaks: [[7,2], null] }`),
  affiché « 7-6 (7-2) · 6-0 » (listes, page publique, écran, visuels) ; facultatif, ignoré par les classements ; une correction au
  formulaire le garde tant que le set reste gagné au tie-break.
- **Base** (`supabase/migrations/20261124000000_live.sql`) : table `match_live` (un journal jsonb par match, `revision`, dernier
  appareil) lue comme le match (RLS `can_read_draw`), **aucune écriture directe** ; `live_push(match, appareil, opérations)`
  (security definer, organisation et arbitres) applique des opérations **idempotentes** : `add` (identifiant d'événement généré par
  l'appareil, ignoré s'il est déjà là ou déjà annulé) et `remove` (annulation mémorisée) ; `get_live_scores(tournoi, match?)` (journaux
  des matchs en cours et du match demandé, point en or, réactions, heure du serveur pour aligner les chronos ; visiteurs : tournoi
  publié, tableaux aux équipes publiques) ; déclencheur qui « touche » le direct quand le statut d'un match change.
- **Temps réel** : `match_live` et `match_reaction_counts` sont dans la publication `supabase_realtime` ; les apps s'abonnent aux
  changements filtrés par tournoi (`watchLiveScores`, `packages/supabase/src/queries/live.ts`) et appliquent directement le nouveau
  journal ; sinon (temps réel non connecté, tournoi **privé** ouvert par son lien que la RLS ne diffuse pas, navigateurs de TV) relecture
  toutes les **5 s**, et toutes les 30 s par sécurité. Le direct alimente Matchs & scores, le planning (badge « En cours » + score), la
  page publique (carte « En direct » et lien « ● En direct » du programme), la page du match, l'écran TV (cartes des terrains,
  `scoreColumns`, et bandeau). Mesuré : page publique mise à jour **≈ 1 s** après le point de l'arbitre (deux navigateurs).
- **Hors connexion (arbitre)** : `LiveScorer` met chaque action en file dans le stockage de l'appareil (localStorage sur le site,
  AsyncStorage dans l'app) ; le score continue de s'afficher (journal du serveur + file), indicateur « Hors ligne · N points en
  attente », envoi automatique **dans l'ordre** (nouvel essai toutes les 2 à 15 s, au retour du réseau `online` et au retour au premier
  plan). **Deux appareils sur le même match** : la base applique les opérations dans l'ordre d'arrivée — la **dernière opération reçue
  fait foi** (une annulation retire l'événement visé, même s'il vient de l'autre appareil) ; l'appareil qui voit la révision avancer
  sans lui affiche « Le score a été modifié sur un autre appareil : vérifiez-le avant de continuer » et adopte le journal du serveur.
  Refus définitif (droits, match déjà validé) : la file est abandonnée avec un message.
- **Pages publiques du match** : site `/t/<slug>/direct?match=<id>` (maquette Live-Public-Web : tableau vert foncé plein écran et
  sélecteur « Match affiché » parmi les matchs en direct ; « mis à jour il y a N s ») ; app `t/[slug]/direct` (maquette Live-Public :
  carte du score, **historique des points** sous la carte, « Voir tout », **Aussi en direct**). Ouvertes depuis la carte « En direct »
  et le badge « ● En direct » du programme, et le lien « Page publique » de l'arbitre.
- **Réactions** 👏 🔥 💪 😮 😂 ❤️ (page du match, site et app, **pas sur l'écran TV**) : compteurs visibles par tous et mis à jour en
  direct ; sans compte, identifiant anonyme de l'appareil (stocké sur l'appareil, haché en base) ; avec compte, la limite est par
  utilisateur. `react_to_match` : match en cours ou terminé d'un tableau aux équipes publiques, **1 réaction du même émoji par appareil
  (ou compte) et par match toutes les 10 s**, 500 par appareil et par match, 20 000 par match. Table `match_reaction_marks` illisible
  par les apps ; rien de personnel n'est affiché.
- **Tests** : `packages/core/src/live.test.ts` et `live-labels.test.ts` (deuce / avantage, point en or, tie-break, service en tie-break,
  super tie-break, volley, chrono, temps additionnel, prolongation, tirs au but, basket, idempotence) ; `packages/supabase/src/live.test.ts`
  (file hors connexion, conflit entre appareils) ; SQL : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f
  supabase/tests/lot5_live.sql` (droits, démarrage, idempotence, match terminé, lecture publique / privée, réactions et limites,
  publication Realtime).
- **Limites** : l'heure des événements vient de l'appareil de l'arbitre corrigée par l'heure du serveur (chrono identique à la seconde
  près) ; la prolongation est une seule période de la durée du format ; les tirs au but ne vérifient pas l'alternance des tireurs ; la
  page publique d'un tournoi privé se met à jour par relecture (5 s) ; la limite des réactions sans compte est par appareil (un
  identifiant effacé en donne un nouveau, d'où le plafond par match) ; la page du match du site garde les réactions sous le tableau
  (la maquette ne montre que le tableau).
- Captures : `docs/captures/lot5/` (`site-*` : site 1440 ; `site-390-*` : site sur téléphone ; `app-*` : app, Expo web 390 px ;
  `en-*` : anglais ; `ecran-tv-*` : écran TV 1920×1080).

## Page publique du tournoi (lot 6)

- **Adresse** : `/t/<public_slug>` sur le site (`/en/t/…`, `/de/t/…` pour imposer une langue) et écran `t/[slug]` dans l'app
  (ouvert depuis la recherche, les tournois suivis du tableau de bord, « Visiter » sans compte, ou le lien
  `tournois://t/<slug>`). C'est la page du QR code de l'écran TV et du lien des visuels partagés (`tournaone.com/t/<slug>`).
- **Visibilité** : publié et public → visible par tous, listé dans `/decouvrir` et la recherche de l'app ; publié et privé →
  visible par son lien seulement (jamais listé, `noindex`) ; brouillon → « Tournoi pas encore disponible » (les membres
  de l'équipe d'organisation voient un aperçu avec un bandeau). Comme l'écran TV, seuls les tableaux dont les équipes sont
  publiques montrent équipes, poules et matchs ; les autres n'apparaissent qu'en nombres (équipes, avancement).
  Jamais d'e-mail, de téléphone ni de compte d'inscription : seul un indicateur `mine` dit au visiteur connecté quelles
  équipes il a inscrites.
- **En-tête** (maquettes Public-Web / Public-Mobile) : initiales, nom, sport · lieu · dates · tableaux · équipes, badge
  « N MATCHS EN DIRECT » (statut `in_progress`), « Jour X sur N », **SUIVRE CE TOURNOI** (sans compte : connexion ou création
  de compte puis retour sur la page, `?suivant=` sur le site, page rouverte par le tableau de bord dans l'app), **Partager ·
  QR code** (adresse, copie, Web Share / partage du système, QR code calculé localement).
- **Onglets** : **Programme** (choix du jour — aujourd'hui, sinon le prochain jour, sinon le dernier —, « En direct » en tête
  avec les colonnes du score prévues pour le LIVE scoring du lot 5 (`scoreColumns`), puis le programme du jour : tableau
  heure / terrain / match / tableau / score sur grand écran, « À venir » et « Résultats du jour » sur téléphone),
  **Tableaux** (classements des poules — tennis/padel J V D Sets Jeux, sinon J Diff. Pts —, phase finale avec vainqueurs et
  places à venir, consolante, vainqueur du tableau mis en avant), **Équipes** (tableaux aux équipes publiques, TS, joueurs et
  poids), **Infos** (présentation, lieu avec lien « Itinéraire » Google Maps, dates et horaires, terrains, organisateur et
  contact : e-mail, téléphone ou site reconnus). Colonne « À propos » + « Tableaux » (avancement) sur grand écran.
- **Mes matchs** (visiteur connecté dont une équipe est inscrite par son compte, `teams.registered_by`) : match en cours,
  prochains matchs (heure, terrain, adversaire ou place à venir), parcours (`teamJourney`, comme les visuels), lien vers
  « Mes matchs à valider » si la saisie des scores par les joueurs est activée, et **Ajouter à mon agenda** : fichier `.ics`
  (`teamCalendar`, `packages/core/src/public-page.ts`) des matchs planifiés de ses équipes, relu à chaque téléchargement
  (UID = match, SEQUENCE croissante : un nouvel import met à jour les horaires déplacés). Site : téléchargement ; app :
  feuille de partage (`expo-file-system` + `expo-sharing`), téléchargement sur Expo web.
- **Visuels à partager** : icône sur les matchs terminés et bouton « Partager le palmarès » sur le vainqueur, avec les règles
  existantes (`canShareMatch`, `canSharePalmares` : équipe d'organisation, ou joueur de l'équipe ; tournois publics pour les
  joueurs) ; ils ouvrent `ShareStudio` (`/mon-espace/partager/…?retour=/t/<slug>`) ou l'écran `/partager` de l'app.
- **Mise à jour automatique** : relecture toutes les 30 s (`get_public_tournament`, sans rechargement de page, une minuterie
  arrêtée au démontage) tant qu'un match est en direct ou que des matchs sont prévus aujourd'hui ; en cas d'échec, la page
  garde ses données et l'indique.
- **Couleurs** : réglage « Couleurs de la page » = thème du visiteur (par défaut) ou l'un des 4 thèmes imposé, sur le site
  (`data-theme` sur la page) et dans l'app (`ThemeOverride`). L'écran TV garde son propre thème.
- **Réglages « Page publique »** (maquette Public-Parametres ; site : menu du tournoi et « Plus » ; app : Plus → Page publique ;
  organisateur et co-organisateurs, lecture seule pour les arbitres) : statut En ligne / Brouillon (Publier / Dépublier),
  adresse de la page modifiable (copier, QR code, aperçu ; 4 à 64 caractères, unique), **logo et affiche** (voir plus bas), description
  (1 000 caractères), couleurs, adresse du lieu et contact de l'organisateur (160 caractères), sections affichées
  (Programme, Résultats et direct, Tableaux, Équipes, Infos pratiques).
- **Suivi** : table `tournament_follows` (lecture et suppression de ses lignes par RLS ; ajout seulement par
  `follow_tournament`, tournoi publié). « Tournois suivis » du tableau de bord de l'app (carte « En direct » : phase, équipes,
  heure de la finale ; liste avec la prochaine échéance) et de `/mon-espace` ; recherche de l'app avec « Suivre ».
- **Découvrir** : `/decouvrir` (site) et la recherche de l'app : tournois publiés et publics, en cours et à venir d'abord,
  recherche sans casse ni accents sur le nom, le lieu, l'organisateur et la ville, filtre par sport.
- **SEO** : titre = nom du tournoi, description (présentation, sinon sport · lieu · dates), Open Graph (nom · ville, sport,
  lieu et dates ; image = l'affiche, sinon une image générée, voir « Logo et affiche »), canonique et `hreflang` dans les 6 langues.
- **Schéma** : `supabase/migrations/20261121000000_public_page.sql` — `tournaments.public_page` (jsonb, `{}` = valeurs par
  défaut complétées par `parsePublicPage`, forme vérifiée par `is_public_page`), `tournament_follows`,
  `get_public_tournament(slug)`, `search_public_tournaments(query, sport, limit)`, `follow_tournament(slug, follow)`,
  `my_followed_tournaments()` (security definer).
- **Tests** : `packages/core/src/public-page.test.ts` (réglages, onglets, contact, programme du jour, avancement, Mes matchs,
  fichier .ics) ; SQL : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot6_public.sql`
  (forme et droits des réglages, adresse unique, brouillon / privé / public, absence de données privées, recherche, suivi).
- **Limites** : « Près de chez
  vous » attend des tournois géolocalisés (liste par date à la place) ; « Mes matchs » ne couvre que les tableaux aux équipes
  publiques ; le lien `tournaone.com/t/<slug>` ouvre le site (liens universels iOS / Android à configurer avec le domaine),
  l'app s'ouvre par `tournois://t/<slug>`.
- Captures : `docs/captures/lot6/` (`site-*` : site 1440 et 390 px ; `app-*` : app, Expo web 390 px ; fichier `.ics` téléchargé).

## Affichage sur écran — TV (lot 7)

- **Écran public** : `/t/<public_slug>/ecran` (web), page sans interaction à ouvrir sur une télé (navigateur de la TV,
  ordinateur en HDMI, boîtier) puis en plein écran. Ouverte sans compte dès que le tournoi est publié (public, ou privé
  ouvert par son lien) ; sinon « Écran pas encore disponible », et l'écran démarre tout seul à la publication.
  Les membres du tournoi en voient l'aperçu avant publication. Seuls les tableaux dont les équipes sont publiques
  sont montrés.
- **Écrans en rotation** (ordre fixe, chacun activable ; un seul écran = pas de rotation) : **Terrains** (disposition B :
  bande des terrains — en direct d'abord, puis « Prochain à 18:00 » / « Plus de match aujourd'hui » — qui défile en
  continu au-delà de 4 terrains, grille fixe sinon ; prochains matchs et derniers résultats en dessous),
  **Classements** (un écran par tableau choisi, ses poules ; tennis/padel : J V D Sets Jeux, sinon J Diff. Pts),
  **Programme**, **Résultats**, **Affiche** (nom, dates, lieu, QR code). Bandeau en bas : scores en direct et derniers
  résultats (option) + annonce. La rotation suit l'horloge : toutes les télés d'un tournoi montrent le même écran.
- **En cours** = statut `in_progress` (« Démarrer le match »). Le score en direct a son emplacement sur les cartes des
  terrains (`scoreColumns`, `packages/core/src/display.ts`) : le LIVE scoring (lot 5) n'aura qu'à fournir le score.
- **Mise à jour** : relecture toutes les 20 s (`get_display_board`, une requête, sans Realtime : fonctionne aussi pour
  un tournoi privé et sur les navigateurs de TV) ; en cas d'échec, l'écran garde les dernières données et l'indique.
  Aucun rechargement de page ; une seule minuterie par usage (horloge, rotation, données), arrêtée au démontage.
- **Lisibilité** : 1 rem = 16 px en 1920×1080, et la taille suit l'écran (`min(0.8333vw, 1.4815vh)`) : rendu identique
  en 1280×720 et 3840×2160. Saira 900 pour les titres et scores, curseur masqué, pas de barre de défilement,
  `prefers-reduced-motion` respecté (les terrains passent à la ligne). Thème de l'écran choisi dans les réglages
  (Vert stade par défaut), indépendant du thème du visiteur. Heure du tournoi (Europe/Paris).
- **Langue** : celle de l'adresse, comme tout le site — sans préfixe, la langue du navigateur de la télé (proxy :
  cookie puis `Accept-Language`) ; pour l'imposer, `/en/t/<slug>/ecran`, `/de/…`.
- **QR code** (en-tête, affiche, réglages) : généré en SVG dans le code (`qrCode`, qrcode-generator 2.0.4, version
  figée), sans service externe ; il mène à la page publique `/t/<slug>` (lot 6).
- **Paramètres de test** (lecture seule) : `?maintenant=2026-11-17T12:45` (heure simulée du tournoi, l'horloge avance
  ensuite), `?duree=5` (secondes par écran), `?ecran=2` (écran figé).
- **Réglages** : web « Affichage écran » dans le menu du tournoi (`…/ecran`, et dans « Plus » sur téléphone) ; app
  Plus → Affichage écran. Lien (copier, QR code, ouvrir), aperçu réduit (web), écrans, tableaux des classements,
  durée de chaque écran (5 à 120 s), vitesse de défilement, annonce (280 caractères) et option du bandeau, couleurs.
  Réservés à l'organisateur et aux co-organisateurs.
- **Schéma** : `supabase/migrations/20261120000000_display.sql` — `tournaments.display_settings` (jsonb, `{}` = valeurs
  par défaut complétées par `parseDisplaySettings`, forme vérifiée par `is_display_settings` ; écriture par la RLS de
  mise à jour des tournois) et `get_display_board(slug)` (security definer). Le jsonb décrit UN affichage : plusieurs
  affichages par tournoi (entrée, buvette…) pourront passer dans une table dédiée avec la même forme.
- **Tests** : `packages/core/src/display.test.ts` (ordre des terrains, défilement, prochains matchs, derniers résultats,
  rotation, réglages, QR code) ; SQL : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot7_ecran.sql`.
  Captures : `docs/captures/lot7/`.

## Visuels à partager (lot 10)

- **Trois visuels**, chacun en **story 9:16 (1080×1920)** et **carré 1:1 (1080×1080)** : **Résultat** d'un match
  terminé (logo — ou initiales — et nom du tournoi, date · terrain, badge VICTOIRE ou MATCH NUL, tableau · phase, score en cases
  vu du vainqueur, détail « 6-3 · 7-6 » + durée si connue, « LEUR PARCOURS » : poule avec rang et bilan, tours
  joués, prochain match avec heure et terrain s'il est planifié ; pied : logo + `tournaone.com/t/<slug>`),
  **Palmarès** d'un tableau dont la finale est jouée (vainqueurs, score de la finale et adversaire, vainqueur de la
  consolante s'il y en a une, dates · ville), **Avec ma photo** (photo de l'utilisateur en plein fond, dégradé,
  vainqueurs, adversaire + score ; depuis un palmarès : finale). Couleurs : les 4 thèmes, par défaut celui choisi
  pour le tournoi (thème de l'affichage écran, Vert stade sinon). Textes dans la langue de l'interface.
- **Logique partagée testée** (`packages/core`) : `share.ts` (contenu, droits, parcours, prochain match, forfait,
  abandon, tirs au but, durée) et `share-layout.ts` : une **scène** (formes et textes positionnés en px de l'image)
  dessinée à l'identique par le site et l'app. Les textes sont mesurés avec la largeur réelle des caractères des
  polices (`share-fonts.ts`, mesurée dans Chromium) : nom trop long → taille réduite, puis retour à la ligne entre
  les mots, puis « … » en dernier recours ; jamais de débordement (`share.test.ts` vérifie toutes les combinaisons).
  Aucune donnée nouvelle en base : tout vient du tournoi chargé (`getShareSource`, `scored_at` lu en plus).
- **Durée** : de « Démarrer le match » à l'enregistrement du score, seulement si elle est plausible (≥ 10 min et
  ≤ 2× la durée prévue) ; sans démarrage (LIVE), pas de durée.
- **Accès** : organisation (organisateur, co-organisateurs, arbitres) pour tout match terminé et tout palmarès ;
  joueur dont l'équipe est rattachée à son compte (`teams.registered_by`) pour ses matchs et son tableau. Les données
  passent par la RLS : un joueur ne voit que les tournois publiés et publics.
- **Site** : `/mon-espace/partager/<tournoi>?match=…` ou `?tableau=…`. Composant client réutilisable `ShareStudio`
  (`components/share/`), ouvert aussi depuis la page publique (lot 6). Rendu Canvas 2D en 1080 px après chargement
  des polices (`document.fonts.load`, Saira / Space Grotesk de next/font) ; **Télécharger** (PNG) et **Partager**
  (Web Share API, affiché seulement si `navigator.canShare({ files })`). Photo : `<input type="file" accept="image/*">`
  (et `capture="environment"` pour « Prendre une photo » sur écran tactile), réduite dans un canvas.
- **App** : écran `/partager` (mêmes paramètres : `tournoi`, `match`, `tableau`). Aperçu = scène en vues React Native ;
  l'image est une copie hors écran à 1080 px physiques capturée par `react-native-view-shot` 6.1.1 (inclus dans Expo
  Go), puis **PARTAGER** (`expo-sharing`) ou **Enregistrer l'image** (`expo-media-library`, permission en écriture au
  premier usage). Photo : `expo-image-picker` (appareil photo + galerie, `allowsEditing` + `aspect` du format ;
  permission caméra au premier usage, message clair si refus), réduite à la taille utile par `expo-image-manipulator`.
  Textes de permission iOS dans `app.json` (plugins, français) et traduits dans `apps/mobile/locales/`.
- **La photo ne quitte jamais l'appareil** : aucun envoi, ni sur le site ni dans l'app.
- **Points d'entrée** : feuille du match (Matchs & scores), page du score, matchs du tableau (icône sur chaque match
  terminé, site), bandeau vainqueur (« Partager le palmarès »), Mes matchs (joueurs).
- **Limites connues** : les points du tie-break n'apparaissent que pour un score saisi en LIVE (« 7-6 (7-4) ») ; dans l'app web
  (Expo web), seul l'aperçu fonctionne (la capture est native : télécharger depuis le site) ; sur iOS, le recadrage
  de l'image picker est toujours carré (`aspect` n'est pris en compte que sur Android), la photo est ensuite recadrée
  au format choisi.
- Captures et PNG générés : `docs/captures/visuels/` (`en-*` : PNG téléchargés depuis le site en anglais ;
  `site-*` : page et points d'entrée ; `app-*` : écran de l'app, Expo web 390 px).

## Logo et affiche du tournoi

- **Maquette Logo-Affiche** (décision « équipe-decisions ») : réglages dans **« Page publique »** (site : menu du tournoi et
  « Plus » ; app : Plus → Page publique), section « Logo et affiche » enregistrée aussitôt (hors du bouton Enregistrer) :
  **Changer / Ajouter** et **Retirer** pour chacun (confirmation), aperçu de l'en-tête de la page publique et de l'écran TV
  « Affiche » (aux couleurs de l'écran). Organisateur et co-organisateurs (y compris le co-organisateur entré par lien) ;
  lecture seule pour les arbitres.
- **Logo** : image carrée (PNG, JPG ou WebP), **recadrée au carré (centre) et réduite à 512 px sur l'appareil** avant l'envoi,
  enregistrée en PNG (transparence gardée ; l'image d'aperçu générée ne lit pas le WebP), 2 Mo au plus. Il **remplace les
  initiales partout** : en-tête de la page publique (site et app), en-têtes et écran « Affiche » de la TV, rond du visuel
  « Résultat » à partager (rond blanc cerclé de la couleur du thème, comme la maquette), page d'arrivée par lien
  (`/rejoindre/<code>`, site et app), image d'aperçu générée. Les cartes Découvrir / recherche / tournois suivis n'affichent
  pas d'initiales (rien à remplacer). Composants : `TournamentLogo` (web `components/tournament-logo.tsx`, app idem).
- **Affiche** : portrait (A4) ou paysage (16:9), **réduite à 2000 px au plus** (JPEG) sur l'appareil, 5 Mo au plus ; dimensions
  enregistrées (orientation). Utilisée pour : l'**écran TV « Affiche »** (affiche à gauche, logo, « Tout le tournoi sur votre
  téléphone », QR code et adresse à droite ; sans affiche, l'écran actuel reste — l'écran « Affiche » s'active dans « Affichage
  écran »), l'**onglet Infos** de la page publique (site et app, ouvre l'image en grand) et l'**image Open Graph** du lien partagé.
- **Préparation sur l'appareil** : site — `createImageBitmap` + canvas (`lib/media-image.ts`) ; app — `expo-image-picker`
  (galerie, recadrage carré `allowsEditing` + `aspect [1, 1]` pour le logo) puis `expo-image-manipulator` (recadrage centré de
  sûreté, réduction, PNG / JPEG). Fichier illisible, type non pris en charge (ou plus de 25 Mo au départ), trop lourd après
  réduction : message traduit (`tournamentMedia.errors.*`). Règles partagées : `packages/core/src/tournament-media.ts`
  (chemins, versions, recadrage, réduction, erreurs ; testées dans `tournament-media.test.ts`).
- **Stockage** : bucket Supabase Storage **public en lecture** `tournament-media` (5 Mo, PNG / JPEG / WebP, limites du bucket),
  créé par la migration. Fichiers `<tournoi>/logo-<version>.png` et `<tournoi>/poster-<version>.jpg` : **version aléatoire à
  chaque envoi** (nouvelle adresse, cache d'un an sans risque d'image périmée). Règles sur `storage.objects` par le chemin
  (`can_manage_tournament_media`) : dépôt, liste et suppression réservés à l'**organisation du tournoi** (organisateur,
  co-organisateurs, co-organisateur par lien tant que son accès est ouvert) ; pas de règle de modification (on dépose un nouveau
  fichier). Un visiteur, un arbitre, un autre compte ou une session anonyme sans accès ne peut ni déposer, ni lister, ni
  supprimer (tests SQL et vérification par l'API Storage sur le projet).
- **Références** : colonne `tournaments.media` (jsonb `{ logo, poster: { path, width, height } }`, forme vérifiée par
  `is_tournament_media`), et non `public_page` : le formulaire de la page réécrit tout `public_page` et ne doit pas effacer une
  image envoyée entre-temps. Un déclencheur vérifie que chaque chemin appartient au tournoi et que le fichier existe ; un nouveau
  tournoi (création, duplication) part toujours sans image. `set_tournament_media(tournoi, kind, chemin, largeur, hauteur)`
  enregistre ou retire et renvoie l'ancien chemin. Ordre d'un envoi (`uploadTournamentMedia`, `packages/supabase/src/queries/media.ts`) :
  dépôt du nouveau fichier → enregistrement → **suppression de l'ancien** ; s'il n'a pas pu être enregistré, le fichier déposé
  est retiré. Retrait (`removeTournamentMedia`) : référence puis fichier. Lectures publiques : `get_public_tournament`,
  `get_display_board` et `get_team_link_info` renvoient `media` ; adresses publiques par `tournamentMedia`.
- **Tournoi non publié** : ses images ne sont référencées nulle part publiquement (page, écran, recherche), mais restent
  lisibles par qui connaît leur adresse (nom aléatoire, dossier non listable sans être de l'organisation) : acceptable pour un
  logo et une affiche.
- **Duplication** : les fichiers sont **recopiés** dans le dossier de la copie (API Storage `copy`, puis `set_tournament_media`)
  par `duplicateTournament` (site et app) : la copie ne dépend jamais des fichiers d'un autre tournoi (le supprimer ne casse
  rien). En cas d'échec, la copie reste sans image.
- **Suppression d'un tournoi** : Supabase interdit de supprimer un fichier en SQL (`storage.protect_delete` : le fichier
  resterait dans le stockage), donc ni fonction ni déclencheur SQL. `deleteTournament` (`packages/supabase`) **retire les
  fichiers du dossier `<tournoi>/` par l'API Storage avant de supprimer le tournoi** (après, plus personne n'a le droit de les
  retirer). Un tournoi supprimé directement en SQL laisse ses fichiers ; pour les retrouver :
  `select o.name from storage.objects o where o.bucket_id = 'tournament-media' and not exists (select 1 from public.tournaments t where t.id::text = split_part(o.name, '/', 1));`
  puis les supprimer depuis le tableau de bord Supabase (Storage) ou l'API.
- **Open Graph** : `og:image` = l'affiche (avec ses dimensions), sinon l'image générée `/api/apercu/<slug>?langue=<code>`
  (1200×630, `next/og` : logo ou initiales, sport, nom, ville · dates, TournaONE, adresse de la page ; couleurs de la page, Vert
  stade si chacun garde les siennes ; polices Saira 900 et Space Grotesk 600 dans `apps/web/assets/og/`, licence OFL jointe ;
  tournoi publié seulement, lu sans session). Twitter : `summary_large_image`.
- **Visuels à partager** : nœud de scène `image` (`share-layout.ts`) dessiné par le site (canvas, image chargée en CORS : le PNG
  reste exportable) et l'app (`Image` dans la vue capturée).
- **Base** : `supabase/migrations/20261127000000_tournament_media.sql`. **Tests SQL** :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/logo_affiche.sql` (bucket, dépôt /
  liste / suppression par rôle — organisateur, co-organisateur, co-organisateur par lien, arbitre, autre compte, anonyme, visiteur —,
  chemins refusés, références vérifiées, remplacement et retrait, brouillon, lectures publiques, duplication et création sans
  image).
- Captures : `docs/captures/logo-affiche/` (`site-1440-*`, `site-390-*` : site ; `site-tv-*` : écran TV 1920×1080 ;
  `app-*` : Expo web 390 px ; `og-genere-*` : images d'aperçu générées ; `visuel-resultat-logo.png` : PNG téléchargé).

## Sponsors du tournoi (offre Compétition)

Maquettes Sponsors-Reglages, Ecran-Sponsors, Ecran-Partenaires, Public-Sponsors, Visuel-Sponsors-Story / -Carre (logos des
maquettes fictifs). Les offres ne sont pas encore appliquées : aucune fonctionnalité n'est bloquée ; point d'accroche le jour
venu : `SPONSORS_FEATURE` (`packages/core/src/sponsors.ts`) et la fonctionnalité « sponsors » de l'offre Compétition dans `PLANS`.

- **Réglages « Sponsors »** (site : menu du tournoi et « Plus » ; app : Plus → Sponsors ; organisateur et co-organisateurs, y
  compris par lien ; lecture seule pour les arbitres). Chaque action est enregistrée aussitôt :
  - liste ordonnable (site : glisser ⠿ ou flèches ↑ ↓ ; app : flèches), **12 sponsors au plus** (bouton désactivé et message) ;
  - **ajout / modification** : logo facultatif (sans logo, le nom est écrit à sa place), nom obligatoire (60 caractères), lien
    facultatif : « teranga.sn » devient « https://teranga.sn », `http://` est refusé (« Le lien doit commencer par https:// »),
    même règle en base (`tournament_sponsors_url_check`) ;
  - **retrait** avec confirmation (le logo est supprimé, ses terrains redeviennent sans sponsor) ; **★ sponsor principal** (un
    seul : index unique en base ; ★ à nouveau le retire) ;
  - **Où les afficher** : bandeau de l'écran TV, écran « Partenaires » dans la rotation, sponsor principal en en-tête
    (« Présenté par »), bloc « Nos partenaires » de la page publique, logos sur les visuels, ligne dans les e-mails ;
  - **terrains sponsorisés** : un sponsor par terrain (facultatif), avec le nom affiché.
- **Logo** : réduit **sur l'appareil**, proportions gardées (pas de recadrage : un logo est souvent large), plus grand côté
  **800 px**, **PNG** (transparence gardée ; WebP si le PNG dépasse 2 Mo), 2 Mo au plus. **SVG accepté sur le site** : dessiné par
  le navigateur (image isolée, sans script) puis converti en PNG (`prepareSponsorLogo`, `apps/web/src/lib/media-image.ts`) —
  aucun SVG n'est stocké (risque de script dans un SVG servi depuis le bucket, et ni l'app, ni les visuels Canvas, ni les
  e-mails ne le liraient proprement). App : galerie (`expo-image-picker`, sans recadrage) puis `expo-image-manipulator`.
- **Terrains sponsorisés** : `courts.sponsor_id` (clé étrangère composée `(tournament_id, sponsor_id)` : le sponsor est
  forcément du même tournoi ; `on delete set null`). Nom affiché, **même règle en SQL (`court_label`) et en TypeScript
  (`courtLabel`)** : « Court 1 » (un mot + un numéro) → **« Court Teranga Sport »** (format de la maquette) ; un autre nom
  (« Central ») ou un sponsor sur plusieurs terrains → « Central · Teranga Sport » (les noms restent distincts). Le mot
  (« Court », « Pista », « Terrain »…) vient du nom donné par l'organisateur : rien à traduire, et le nom est identique dans le
  texte des notifications écrit par la base. Les tournois existants ne changent pas (colonne vide). Le nom affiché est calculé
  au chargement du tournoi (`boardFromRows` → `labelCourts`) : planning, Matchs & scores (le nom complet est ajouté sous la
  pastille abrégée), page du match, page publique, écran TV, visuels ; **appels** (`private.create_call` →
  `court_display_name`) donc notifications et e-mails de secours. Le formulaire des paramètres garde le nom d'origine.
- **Écran TV** : « Présenté par » + logo du principal dans l'en-tête (sauf sur l'écran Partenaires) ; **bas de l'écran** : le
  bandeau existant (scores en direct, résultats, annonces) et le bandeau **« NOS PARTENAIRES »** (fond clair, logos qui défilent
  s'ils dépassent la largeur, principal en tête) **alternent à la même place : 30 s / 15 s, en fondu**, selon l'horloge (même
  phase sur toutes les télés). Choix retenu plutôt que deux bandeaux superposés (11 rem de moins pour les terrains) ; sans
  scores ni annonce, « Nos partenaires » reste affiché ; option coupée ou aucun sponsor : bandeau d'origine inchangé. Pendant
  l'alternance le bas passe à 6,5 rem (hauteur de la maquette) pour ne pas faire sauter la mise en page. **Écran
  « Partenaires »** (avant « Affiche » dans la rotation, `display_settings.screens.partners`, activé par défaut mais seulement
  s'il y a des sponsors ; réglable dans « Affichage écran » et dans les réglages Sponsors — même valeur) : « Merci à nos
  partenaires », principal en grand, grille de 1 à 4 colonnes. **`prefers-reduced-motion`** : ni défilement ni fondu, les logos
  se réduisent pour tenir dans la largeur.
- **Page publique** (site et app) : « Présenté par » sous le nom ; bloc **« Nos partenaires »** en bas de l'onglet Infos
  (principal mis en avant + grille), logos cliquables vers le site : `target="_blank" rel="noopener sponsored"` sur le site,
  `Linking.openURL` (navigateur du téléphone) dans l'app.
- **Visuels à partager** (story, carré, photo ; fonds et mises en page validés inchangés) : « Présenté par » + principal sous
  l'en-tête, encart **« AVEC LE SOUTIEN DE »** au-dessus du pied (filet, vignettes blanches, logo contenu ou nom) ; les vignettes
  passent à la ligne et rapetissent jusqu'à tenir (1 à 12 sponsors ; le parcours cède sa place en premier). Option « en-tête »
  coupée : le principal rejoint l'encart. Tests : toutes les combinaisons (1, 2, 4, 7, 12 sponsors, avec ou sans principal,
  3 visuels, 2 formats, thèmes clair et sombre) sans débordement ni chevauchement (`share.test.ts`). Nœud de scène `image` :
  rectangle `w × h` (logo du tournoi et des sponsors), même rendu Canvas (site) et `Image` (app).
- **E-mails** (secours des appels et annonces `lib/calls-mail.ts`, rappels de la galerie `lib/gallery-mail.ts`) : si l'option est
  active, ligne **« Avec le soutien de Teranga Sport, Café Baobab et Garage du Lac. »** en bas (texte et HTML), précédée des logos
  (28 px, adresse publique https du bucket, texte de remplacement = nom) : un client qui bloque les images garde la ligne des
  noms. Données lues par `take_notification_emails` / `take_gallery_reminders` (`private.email_sponsors`). Aperçu local :
  `docs/captures/sponsors/email-*.png` (aucun e-mail envoyé).
- **Stockage et sécurité** : bucket public `tournament-media`, fichiers `<tournoi>/sponsor-<version>.png`, mêmes règles que le
  logo et l'affiche (`can_manage_tournament_media` accepte `sponsor-…` : dépôt, liste et suppression par l'organisation du
  tournoi seulement). Table `tournament_sponsors` : lecture comme les terrains (tournoi publié et public, ou membre — les
  visuels des joueurs en ont besoin), **aucune écriture directe** : `save_sponsor`, `set_sponsor_logo` (chemin du tournoi,
  fichier existant), `delete_sponsor`, `reorder_sponsors`, `set_main_sponsor`, `set_court_sponsor`, `set_sponsor_display`
  (security definer, organisateur et co-organisateurs). Vérifié sur le projet avec le compte joueur et sans compte : écriture,
  dépôt et liste refusés.
- **Suppression des fichiers** : avec le sponsor (l'app retire l'ancien chemin renvoyé), avec le tournoi (`deleteTournament`
  vide tout le dossier), à la suppression du compte (dossiers des tournois supprimés, comme avant). **Tâche de nuit** :
  `gallery_cleanup_files` renvoie désormais aussi les fichiers de `tournament-media` qu'**aucune ligne ne référence depuis plus
  d'un jour** (logo de sponsor dont le retrait a échoué, envoi abandonné, ancien logo / affiche non retiré) en plus de ceux d'un
  tournoi supprimé ; l'Edge Function `gallery-cleanup` est inchangée (même liste `media`).
- **Duplication** : sponsors recopiés par `duplicate_tournament` (nom, lien, ordre, principal, terrains remappés vers les
  sponsors de la copie), puis logos **recopiés** dans le dossier de la copie par l'API Storage et enregistrés
  (`copyTournamentSponsors`), comme le logo et l'affiche. Options « Où les afficher » recopiées avec le tournoi.
- **Base** : `supabase/migrations/20261204000000_sponsors.sql` ; **tests SQL** :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/sponsors.sql` (droits par rôle, nom,
  lien, limite de 12, logo, principal, ordre, libellés, terrains d'un autre tournoi refusés, options, lectures publiques, texte
  de la notification d'appel en anglais « 📣 You're up! Court Teranga Sport », sponsors des e-mails, duplication, tâche de nuit,
  suppression du tournoi). Code : `packages/core/src/sponsors.ts` (testé dans `sponsors.test.ts`),
  `packages/supabase/src/queries/sponsors.ts`, `apps/web/src/components/sponsors/`, `apps/mobile/src/components/sponsors/`,
  `apps/mobile/src/app/tournoi/[id]/sponsors.tsx`.
- **Limites** : un seul « Présenté par » ; pas de glisser-déposer dans l'app (flèches) ; le SVG n'est accepté que sur le site
  (la galerie du téléphone n'en propose pas) ; image d'aperçu des liens (Open Graph) sans sponsors.
- Captures : `docs/captures/sponsors/` (`site-1440-*`, `site-390-*` : site ; `site-tv-*` : écran TV 1920×1080 — bandeau des
  scores, bandeau des partenaires, écran Partenaires, animations réduites ; `visuel-*-{1,4,12}.png` : PNG téléchargés depuis le
  site avec 1, 4 et 12 sponsors ; `app-390-*` : Expo web 390 px ; `email-*` : aperçus HTML locaux).

## Pronostics

- **Principe** : les visiteurs **connectés** prédisent la phase finale d'un tableau (vainqueur de chaque match du premier tour, puis
  des tours suivants à partir de leurs propres choix) et gagnent des points. Sans compte : connexion ou création de compte puis retour
  sur l'onglet (`/t/<slug>?onglet=pronostics`, même mécanisme `?suivant=` que « Suivre » ; dans l'app, page rouverte par le tableau
  de bord). Le **classement** est public (visible sans compte) : prénom + initiale du nom affiché du profil, jamais d'e-mail.
- **Réglages** (maquette Prono-Reglages ; site : menu du tournoi « Pronostics », app : Plus → Pronostics ; organisateur et
  co-organisateurs) : interrupteur (désactivé par défaut), tableaux concernés (seulement ceux aux **équipes publiques** : leurs noms
  doivent être lisibles par les visiteurs), lot facultatif (160 caractères), barème affiché. Activés, un onglet **Pronostics** apparaît
  sur la page publique (site et app) et l'écran TV peut afficher le **Top 5 des pronostiqueurs** (« Affichage écran », écran
  optionnel désactivé par défaut, un écran par tableau qui a des participants, avec le lot et un QR code vers l'onglet).
- **Ouverture / clôture** (automatiques, vérifiées en base) : ouverts quand toutes les places réelles du premier tour sont connues
  (équipes, pas de libellés « 1er poule A ») ; clos dès qu'un match du tableau principal de la phase finale démarre (`in_progress`),
  a un score, ou que son heure prévue est passée. Les **barrages** sont le premier tour (une demie peut opposer une équipe réelle et
  le vainqueur choisi d'un barrage) ; la consolante n'est pas pronostiquée. Modifiable jusqu'à la clôture ; validation seulement
  quand tout le tableau est rempli ; changer un choix vide les choix qui en dépendaient.
- **Barème** : barrage, 32e, 16e, 8e, quart 1 pt ; demi 2 pts ; finale 4 pts (même si la phase finale commence plus loin). Un point
  n'est gagné que si le choix est le vainqueur réel de CE match. **Égalité** : bon vainqueur final d'abord, puis pronostic validé le
  plus tôt (date du dernier enregistrement).
- **Écrans** : onglet (maquettes Prono-Choix / Prono-Classement) — état (clôture « au début du 1er quart · ven. 20 à 10:00 »,
  attente, clos), barème, lot, choix tour par tour avec « Mon vainqueur » et « Valider mes pronostics · n / N choix », puis « Ma
  place » (rang, points, bons choix, vainqueur encore en lice), « Mes choix » (✓ +points / ✗ raté / en cours / à venir — un choix dont
  l'équipe est déjà éliminée est raté), classement (7 premiers + sa ligne mise en avant, « Voir les N »).
- **Logique partagée testée** : `packages/core/src/predictions.ts` (réglages, structure, ouverture/clôture, choix dépendants,
  cohérence, statut des choix, points, classement, nom public) — `predictions.test.ts`.
- **Base** : `supabase/migrations/20261122000000_predictions.sql` — `tournaments.predictions` (jsonb `{ enabled, drawIds, prize }`,
  forme vérifiée par `is_predictions_settings`), table `predictions` (un pronostic par compte et par tableau : `picks` = id du
  match → id de l'équipe, `submitted_at`). **Aucune écriture directe** (RLS) : `save_prediction` (security definer) vérifie tournoi
  publié, option et tableau activés, état `open` (verrou sur le tableau), cohérence complète (`check_prediction_picks`). Lecture :
  ses propres choix à tout moment, ceux des autres **seulement après la clôture** ; `get_predictions(slug)` (sans compte) donne l'état,
  le nombre de pronostiqueurs, son propre pronostic et le classement calculé en SQL (`prediction_leaderboard`, mêmes règles qu'en
  TypeScript).
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/pronostics.sql`
  (option, forme des réglages, attente/ouverture/clôture au démarrage, au score et à l'heure prévue, choix incomplets ou incohérents,
  écritures directes refusées, confidentialité avant/après clôture, points 1/2/4, égalité, barrages, brouillon).
- Captures : `docs/captures/pronostics/` (`site-*` : site 1440 et 390 px ; `app-*` : Expo web 390 px ; `ecran-tv-top5.png`).

## Galerie photos (temporaire)

- **Principe** (maquettes Galerie-Public et Galerie-Reglages, décision « équipe-decisions ») : une galerie de photos du tournoi,
  **conservée seulement quelques jours après la fin**, puis supprimée définitivement (photos et fichiers). Désactivée par défaut.
- **Réglages** (site : menu du tournoi « Galerie photos » et « Plus » ; app : Plus → Galerie photos ; organisateur et
  co-organisateurs, lecture seule pour les arbitres) : **activer** ; **qui ajoute** — « Équipe d'organisation » (organisateur,
  co-organisateurs, arbitres, y compris entrés par lien) ou « Tous les comptes » (tout compte TournaONE connecté ; les sessions
  anonymes sont exclues, sauf l'équipe d'organisation entrée par lien) ; **valider les photos avant publication** (activé par
  défaut ; l'équipe d'organisation publie toujours directement) ; **conservation après la fin du tournoi** : 3, **7** (par défaut)
  ou 14 jours, avec la date de suppression affichée. **Désactiver** une galerie qui a des photos demande confirmation (« Supprimer
  les N photos ») : lignes supprimées en base (déclencheur), fichiers retirés aussitôt par l'app (sinon par la tâche de nuit).
- **Onglet Photos** de la page publique (site `/t/<slug>?onglet=photos`, app) : bandeau « Photos disponibles jusqu'au … puis
  supprimées définitivement », remplacé **2 jours avant** par « Suppression dans 2 jours » (rouge) ; **Ajouter** (plusieurs photos,
  25 par envoi) ; **Tout télécharger (ZIP)** ; filtres **Toutes / par jour / Mes photos** (+ **À valider** et **Signalées** pour
  l'organisation) ; grille ; **visionneuse** (agrandir, précédente / suivante — flèches du clavier sur le site —, **Enregistrer**,
  **Signaler**, **Retirer** pour l'auteur et l'organisation, **Publier** pour l'organisation, auteur affiché à l'organisation).
  Sans compte : la galerie est visible, « Ajouter » et « Signaler » proposent de se connecter (retour sur l'onglet).
- **Préparation sur l'appareil** (rien n'est envoyé avant) : plus grand côté **réduit à 2000 px**, **JPEG ~80 %** (qualité abaissée
  jusqu'à 50 % si la photo dépasse ~700 Ko), vignette 480 px ; le nouvel encodage **ne garde aucune métadonnée (EXIF, GPS,
  appareil)**. Site : `createImageBitmap` (orientation appliquée) + canvas (`apps/web/src/lib/gallery-photo.ts`) ; app :
  `expo-image-picker` (sélection multiple, sans EXIF) + `expo-image-manipulator` (`apps/mobile/src/lib/gallery.ts`). Vérifié : un
  JPEG 3200×2400 avec coordonnées GPS ressort en 2000×1500, ~70 Ko, sans aucun bloc EXIF.
- **Tout télécharger** : sur le **site**, le ZIP est **généré dans le navigateur** (`fflate`, sans recompression) **par lots de
  100 photos** (≈ 50 Mo au plus par fichier : `<adresse>-photos-1-3.zip`…), photos lues une à une par adresses signées ; avec un
  filtre de jour, « Télécharger samedi 21 (ZIP) » ne prend que ce jour. Photos nommées `2026-11-21_14-05_ab12cd34.jpg` (heure de
  Paris). Dans l'**app**, « Enregistrer » ajoute la photo aux photos du téléphone (`expo-media-library`, écriture seule ; sur le web,
  téléchargement du navigateur) et **« Tout télécharger » ouvre l'onglet Photos du site** : un ZIP de 300 photos (~150 Mo) construit
  en mémoire dans l'app serait trop lourd pour un téléphone (et Expo Go n'a pas de module ZIP natif).
- **Limites (en base)** : **300 photos par tournoi**, **25 par personne et par heure** (vérifiées sous verrou à la réservation),
  2 Mo et 2000 px par photo (bucket et fonctions), 30 signalements par heure et par compte. **3 signalements** remettent une photo
  publiée en attente.
- **Visibilité** : photos **publiées** visibles comme la page publique (tournoi publié ; membres de l'organisation en brouillon) ;
  **en attente** visibles seulement de leur auteur et de l'organisation ; **plus rien** après l'expiration (même avant la tâche
  de nuit). Bucket Storage **privé** `tournament-photos` (JPEG, 2 Mo) : fichiers `<tournoi>/<photo>.jpg` et `<photo>-t.jpg`
  (vignette), lus par **adresses signées de courte durée** (1 h pour les vignettes, renouvelées avant expiration ; 10 min pour
  la visionneuse et le ZIP). Storage ne signe une adresse que si la règle de lecture (`can_read_tournament_photo`) l'autorise pour
  ce visiteur (anonyme compris) ; dépôt seulement dans une **place réservée** par soi-même il y a moins d'une heure
  (`can_upload_tournament_photo`) ; suppression par l'auteur ou l'organisation. Les tables n'ont aucun accès direct : tout passe
  par des fonctions `security definer`.
- **Envoi en deux temps** (`uploadGalleryPhoto`, `packages/supabase/src/queries/gallery.ts`) : `reserve_tournament_photo` (droits,
  galerie ouverte, limites) → dépôt de la photo et de la vignette → `confirm_tournament_photo` (vérifie le fichier, publie ou met
  en attente). Un échec retire les fichiers et la place ; une place jamais confirmée disparaît après une heure (tâche de nuit).
- **Duplication** : la copie reprend les réglages, **jamais les photos**. **Suppression du tournoi** : `deleteTournament` retire
  les fichiers du dossier par l'API Storage avant de supprimer le tournoi ; un fichier resté (échec, suppression en SQL) est
  retiré par la tâche de nuit (fichier sans ligne).

### Suppression automatique (tâche planifiée)

- **Quand** : les photos restent visibles jusqu'au **dernier jour = fin du tournoi + N jours, inclus (heure de Paris)**, puis
  sont supprimées **la nuit suivante**. Ex. : fin le 22 novembre, 7 jours → visibles jusqu'au dimanche 29 inclus, supprimées dans
  la nuit du 29 au 30.
- **Comment** : `pg_cron` lance chaque nuit à **01:17 UTC** (02:17 ou 03:17 à Paris) `select public.gallery_nightly()`
  (job `galerie-suppression`). Cette fonction supprime les **lignes** à supprimer (`gallery_purge` : galeries expirées ou
  désactivées, places jamais confirmées, photos dont le fichier a disparu ; rappels des galeries fermées) puis appelle par
  `pg_net` l'**Edge Function `gallery-cleanup`** (`supabase/functions/gallery-cleanup/index.ts`) avec l'en-tête
  `x-cleanup-secret`. La fonction transmet ce secret à `gallery_cleanup_files` (réservée au rôle `service_role`), qui le vérifie,
  refait la purge et renvoie les **fichiers sans ligne** (par pages de 500) ; la fonction les retire par l'API
  Storage. Le SQL ne peut pas supprimer un fichier (`storage.protect_delete`), d'où l'Edge Function. Depuis la suppression du
  compte, trois buckets : `tournament-photos` (photos sans ligne), `tournament-media` (logo / affiche d'un tournoi qui n'existe
  plus, ou fichier sans référence depuis plus d'un jour — logos de sponsors compris, voir « Sponsors du tournoi ») et `feedback-screenshots` (capture qu'aucune suggestion ne référence, compte supprimé ou capture de plus d'un jour).
- **Sécurité** : le **secret** (64 caractères) est **généré en base** à la migration dans `private.gallery_cleanup` (schéma
  sans aucun droit pour `anon` / `authenticated`), jamais écrit dans le code ni lisible par les apps. La fonction est déployée
  **sans vérification de JWT** (`verify_jwt = false`, `supabase/config.toml`) : sans le bon secret elle répond 401 ; et même un
  appel abusif ne pourrait supprimer que des fichiers déjà sans ligne. La **clé service role** est fournie automatiquement à
  l'Edge Function par la plateforme (`SUPABASE_SERVICE_ROLE_KEY`) : elle n'est copiée nulle part, ni journalisée.
- **Installation** (faite sur le projet) :
  1. migrations `20261128000000_gallery.sql` (crée aussi `pg_net`, `pg_cron` et le job s'ils sont disponibles) et
     `20261128000100_gallery_reminders_cleanup.sql` ;
  2. déployer la fonction : `supabase functions deploy gallery-cleanup --no-verify-jwt` (ou l'API d'administration
     `POST /v1/projects/<ref>/functions/deploy?slug=gallery-cleanup`, métadonnées `{"entrypoint_path":"index.ts","name":"gallery-cleanup","verify_jwt":false}`) ;
  3. renseigner son adresse, une fois :
     `update private.gallery_cleanup set function_url = 'https://<ref>.supabase.co/functions/v1/gallery-cleanup';`
     Sans adresse, la nuit supprime les lignes et journalise « fichiers non traités » (les fichiers sont illisibles car sans ligne).
- **Vérifier / déclencher à la main** (éditeur SQL) : `select * from cron.job;` ; `select public.gallery_nightly();` puis
  `select status_code, content from net._http_response order by id desc limit 1;` → `{"purged":…,"removed":…}`.
  Fichiers restants : `select count(*) from storage.objects where bucket_id = 'tournament-photos';`.
- **Vérifié sur le projet** (tournoi de test dédié, supprimé ensuite) : appel avec un mauvais secret → 401 ; date de fin forcée
  dans le passé → onglet fermé et adresses signées refusées aussitôt ; `gallery_nightly()` → `{"purged": 8}` en base et
  `{"removed": 16}` fichiers par l'Edge Function, bucket vide.

### Rappel « suppression dans 2 jours »

- **Bandeau** dans l'onglet Photos (site et app) dès 2 jours avant la suppression.
- **E-mail aux contributeurs** (comptes non anonymes ayant ajouté une photo ; 6 langues, `emails.gallery.*`, modèle
  `galleryReminderEmail` de `packages/core/src/gallery.ts`) : la tâche de nuit remplit la file `gallery_reminders` (une fois par
  personne et par tournoi) ; le site l'envoie par sa tâche planifiée **Vercel Cron** `GET /api/galerie/rappels`
  (`apps/web/vercel.json`, chaque matin à 06:23 UTC ; `lib/gallery-mail.ts`), protégée par `CRON_SECRET` (sans ce secret configuré,
  la route refuse tout). Lecture de la file par `take_gallery_reminders` (rôle `service_role` seulement, donc
  `SUPABASE_SERVICE_ROLE_KEY` côté site). **Désactivé tant que l'envoi d'e-mails n'est pas configuré** (`RESEND_API_KEY`,
  `EMAIL_FROM`, voir « E-mails (à configurer) ») : la file n'est alors pas lue. Pour l'activer : ces variables + `CRON_SECRET`
  sur Vercel (projet dont la racine est `apps/web`).

### Base et tests

- **Migrations** : `supabase/migrations/20261128000000_gallery.sql` (réglages `tournaments.gallery`, `tournament_photos`,
  `tournament_photo_reports`, `gallery_reminders`, bucket et règles Storage, fonctions, purge, tâche de nuit) et
  `20261128000100_gallery_reminders_cleanup.sql`. Code partagé : `packages/core/src/gallery.ts` (testé dans `gallery.test.ts`),
  `packages/supabase/src/queries/gallery.ts`.
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/galerie.sql`
  (réglages et droits, qui ajoute — équipe, comptes, anonyme, membre par lien —, limites 300 / 25 par heure, dépôt réservé,
  validation, signalements, visibilité publiée / en attente / brouillon / expirée, retrait, désactivation, purge et fichiers sans
  ligne, secret, rappels, duplication sans photos, suppression du tournoi).
- Captures : `docs/captures/galerie/` (`web-1440-*`, `web-390-*` : site ; `app-390-*` : Expo web 390 px).

## Suggestions et problèmes

- **Réservé aux personnes connectées.** Points d'entrée : Profil de l'app (« 💬 Suggestions et problèmes »), menu de Mon espace,
  pied de page du site (sans session : connexion puis retour — le proxy ajoute `?suivant=` à toute page `/mon-espace/…` protégée),
  lien discret en bas du menu du back-office et de « Plus » (avec l'écran et le tournoi d'origine : `?depuis=…&tournoi=…`).
- **Formulaire** (maquette Retours-App) : 💡 Suggestion / 🐞 Problème / ❓ Question, message (5 à 2 000 caractères), capture d'écran
  facultative pour un problème (PNG, JPEG ou WebP, 5 Mo ; l'app réduit une image trop lourde), « Me répondre par e-mail » (oui par
  défaut, adresse du compte affichée), contexte ajouté automatiquement (écran/route, tournoi concerné, plateforme web/iOS/Android,
  version de l'app, langue, appareil ou navigateur — rien d'autre). Remerciement, puis **Mes demandes** (statut et réponse).
- **Boîte de réception** (maquette Retours-Admin) : `/mon-espace/admin/retours` (site), **administrateurs seulement** (404 pour les
  autres, lien affiché dans Mon espace pour eux seuls) : filtres par type (compteurs) et statut, détail avec contexte et capture (lien
  signé de 10 min), statut Nouveau / En cours / Prévu / Fait / Refusé, réponse visible par l'auteur dans « Mes demandes ».
- **Administrateurs** : table `app_admins` (aucune règle d'écriture : modifiable seulement en SQL). La migration rend administrateur
  le compte de l'adresse prévue s'il existe, et la table `app_admin_emails` (illisible par les apps) le fait à la création du compte
  ou au changement d'adresse (déclencheurs sur `auth.users`). Ajouter un administrateur :
  `insert into public.app_admins (user_id) select id from auth.users where lower(email) = lower('<adresse>');`
  (ou `insert into public.app_admin_emails (email) values (lower('<adresse>'));` si le compte n'existe pas encore).
- **Base** : `supabase/migrations/20261123000000_feedback.sql` — table `feedback` (RLS : chacun lit ses demandes, l'administrateur
  toutes ; aucune écriture directe), `submit_feedback` (compte connecté, 10 demandes par 24 h, capture seulement pour un problème et
  dans son propre dossier), `admin_list_feedback` / `admin_update_feedback` (administrateur ; nom, e-mail et langue de l'auteur),
  `feedback_notification` (rôle `service_role` seulement). **Storage** : bucket **privé** `feedback-screenshots` (5 Mo, PNG/JPEG/WebP)
  créé par la migration ; règles sur `storage.objects` : dépôt et suppression dans le dossier `<id du compte>/`, lecture par l'auteur
  et l'administrateur.
- **Conservation** : une demande faite ou refusée (ou anonyme, compte supprimé) est supprimée 2 ans après sa dernière mise à
  jour, capture comprise (voir « Nettoyage automatique »).
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/retours.sql`
  (le stub simule `storage.buckets`, `storage.objects` et `service_role`).

### E-mails (à configurer)

L'envoi est **prêt mais désactivé** : sans configuration, rien n'est envoyé, le serveur écrit une ligne `[e-mail] …` dans son
journal et l'utilisateur ne voit aucune erreur (l'administrateur voit « E-mail non envoyé : l'envoi d'e-mails n'est pas encore
configuré »). Deux e-mails, dans la langue du destinataire (6 langues, messages `emails.feedback.*`, modèles `feedbackAdminEmail` /
`feedbackReplyEmail` de `packages/core/src/feedback.ts`) : **notification à l'administrateur** à chaque nouvelle demande (une seule
fois) et **réponse à l'auteur** quand l'administrateur répond, si l'auteur l'a accepté.

À faire pour l'activer, sur l'hébergement du **site** (variables serveur, jamais `NEXT_PUBLIC_`) :

1. Créer un compte [Resend](https://resend.com), **vérifier le domaine d'envoi** (enregistrements DNS SPF/DKIM fournis par Resend)
   et créer une clé d'API (droit « Sending access »).
2. `RESEND_API_KEY=<clé Resend>` et `EMAIL_FROM="TournaONE <bonjour@votre-domaine>"` (adresse du domaine vérifié).
3. `SUPABASE_SERVICE_ROLE_KEY=<clé secrète du projet>` (Supabase → Project Settings → API) : seule la clé « service » lit les
   adresses des administrateurs (`feedback_notification`). Sans elle, la notification à l'administrateur reste désactivée (la réponse
   à l'auteur, envoyée par l'administrateur connecté, n'en a pas besoin).
4. `NEXT_PUBLIC_SITE_URL` (déjà utilisée) : adresse des liens des e-mails. Côté app, `EXPO_PUBLIC_SITE_URL` doit pointer vers le site :
   l'app y appelle `POST /api/retours/notifier` (jeton de l'utilisateur ; le site vérifie que la demande est la sienne).
5. Redéployer, envoyer une demande de test et vérifier la réception (journal Resend).

Les **e-mails de secours des appels et des annonces** utilisent le même envoi (`RESEND_API_KEY`, `EMAIL_FROM`), sans clé
« service » : voir « Appel des équipes et annonces ». Tant qu'ils ne sont pas configurés, le détail des appels l'indique.

Code : `apps/web/src/lib/email.ts` (envoi Resend), `lib/feedback-mail.ts` (contenu et destinataires), `lib/feedback-actions.ts`
(server actions), `app/api/retours/notifier/route.ts` (notification des demandes envoyées depuis l'app).

- Captures : `docs/captures/retours/` (`site-*` : site 1440 et 390 px ; `app-*` : Expo web 390 px ; `demo-*` : boîte de réception et
  réponse vues par l'auteur, rendues avec la session de démonstration et une base simulée — aucun compte de test n'a reçu de droits
  d'administrateur sur la vraie base).

## Inscription sans compte

Maquettes Inscription-SansCompte, Inscription-Envoyee, Inscription-Email et Inscription-Orga. Le lien d'inscription d'un
tableau (`/t/<slug>/inscription/<draw>`) fonctionne **avec ou sans compte**.

- **Sans session** (site) : « Pas besoin de compte », équipe (joueurs selon le tableau, **nom facultatif d'une paire**, seeds
  facultatifs), **e-mail de contact obligatoire**, téléphone facultatif, case « J'accepte les conditions d'utilisation et la
  politique de confidentialité » (liens), prix d'inscription et places restantes (« Inscription : 10 000 F CFA par joueur ·
  6 places restantes »), « Déjà un compte ? Se connecter » (retour sur le formulaire, demande rattachée au compte). Tableau
  complet : même formulaire pour « Rejoindre la liste d'attente » (même comportement qu'avec un compte). **Avec une session** :
  formulaire inchangé (rattaché au compte, sans e-mail à saisir, « Mes demandes »).
- **Après l'envoi** : écran « Demande envoyée » (ou « Vous êtes sur la liste d'attente »), encart « Suivez votre inscription avec
  un compte gratuit » (validation et appels, Mes matchs, proposer ses scores, pronostics / photos) et **« Créer mon compte »**
  pré-rempli avec l'e-mail (`/inscription?email=…&suivant=/t/<slug>` : retour sur le tournoi après la confirmation).
- **E-mails** (Resend du site, `lib/email.ts`, langue de la page, gabarit commun) : **confirmation** (récapitulatif, prix dû
  dans la monnaie du tournoi, « Créer mon compte », **lien d'annulation**), **validation / refus** par l'organisateur — envoyés
  aussi aux équipes **avec compte** (ils n'existaient pas : seule la promotion depuis la liste d'attente avait un e-mail) —,
  promotion depuis la liste d'attente (au contact d'une équipe sans compte). Modèles : `guestRegistrationEmail`,
  `registrationDecisionEmail` (`packages/core/src/guest-registration.ts`), envoi : `apps/web/src/lib/registration-mail.ts`.
  Aperçus : `docs/captures/inscription-sans-compte/emails/` (français, anglais, polonais).
- **Annulation sans compte** : `/annuler-inscription/<jeton>` (noindex). Ouvrir la page n'annule rien (les messageries ouvrent
  parfois les liens) : « Annuler ma demande » confirme. Jeton à **usage unique** (l'équipe est supprimée, une place libérée fait
  monter la liste d'attente) ; refusé si l'équipe est placée dans une poule ou déjà refusée.
- **Rattachement automatique** : quand un compte au **même e-mail vérifié** est confirmé, change d'adresse (nouvelle adresse
  confirmée) ou se connecte — déclencheur `on_auth_user_link_guest_teams` sur `auth.users` (insert / `email`,
  `email_confirmed_at`, `last_sign_in_at`) —, ou ouvre « Mes demandes d'inscription » (`claim_guest_registrations`, appelée par
  `listMyRegistrations`, site et app), les équipes sans compte de cette adresse prennent `teams.registered_by` = ce compte :
  validation et appels, Mes matchs, proposition de score, paiements fonctionnent alors comme pour une inscription avec compte.
  **Jamais** sur un e-mail non vérifié ni pour une session anonyme ; une équipe déjà rattachée ne change pas de compte ; le
  déclencheur n'empêche jamais une opération d'authentification (erreur → avertissement).
- **Organisation** (site et app ; demandes, liste d'attente, équipes) : étiquette **« Sans compte »**, **« Compte »** ou
  **« Sans compte → compte créé »**, « ✉ e-mail · ☎ téléphone » (« via son compte » pour un compte), rappel « Équipe sans
  compte : pas de notification ni de suivi dans l'app… à prévenir au micro ou par téléphone », « E-mail et téléphone visibles
  uniquement par l'organisateur et les co-organisateurs ». **Appels** : inchangés (équipe sans compte = « Sans compte · Rien »,
  pas d'e-mail d'appel). Les e-mails de décision partent après la décision (site), à l'ouverture de l'écran Équipes et, depuis
  l'app, par `POST /api/attente/notifier` (qui envoie maintenant aussi les décisions).
- **App** : elle **garde le formulaire du site** (lien partagé, « Voir le formulaire » de Mes demandes) plutôt qu'un formulaire
  natif : la demande doit partir du navigateur pour que la limite par adresse IP porte sur la vraie adresse, et l'e-mail de
  confirmation est envoyé par le site ; un deuxième formulaire n'apporterait rien de plus.

### Sécurité, anti-abus et données

- **`team_contacts`** (e-mail en minuscules, téléphone, langue, date d'acceptation des conditions, rattachement, jeton d'e-mail,
  **empreinte** SHA-256 du jeton d'annulation) : RLS sans règle, droits retirés ; lu uniquement par `get_team_contacts`
  (`can_edit_draw` : organisateur et co-organisateurs, y compris par lien tant que l'accès vaut ; liste vide pour un arbitre ou
  un joueur, refus pour un visiteur). Jamais dans les lectures publiques ni l'écran TV. Le **téléphone d'une inscription avec
  compte** y est aussi enregistré désormais (`teams.contact_phone`, lisible par les membres et les pages publiques, n'est plus
  écrit ; les 3 anciennes valeurs de « Tournoi des Jeunes du Lac » n'ont pas été déplacées sans accord : elles restent lues en
  secours).
- **`register_team_guest`** (anon) : mêmes règles que `register_team` (tournoi publié, lien ouvert et non clos, verrou sur le
  tableau, liste d'attente), e-mail valide (forme et 254 caractères ; zod côté client), conditions acceptées, identifiant
  d'appareil aléatoire (localStorage), **champ piège** rempli → réponse « envoyée » sans rien créer (compté dans les limites),
  doublon refusé (mêmes joueurs, même e-mail), **3 demandes en attente / liste d'attente par e-mail et par tableau**, **10 demandes
  par heure et par appareil**, **20 par heure et par adresse IP**, **5 par jour et par e-mail**. Traces dans
  `guest_registration_attempts` : **empreintes** `sha256(clé secrète ‖ valeur)` (clé de `private.link_secret`), jamais d'IP,
  d'e-mail ni d'identifiant en clair, effacées au bout d'un jour. Pas de CAPTCHA.
- **Adresse IP** : `request_ip()` lit d'abord `cf-connecting-ip` (posé par Cloudflare devant l'API Supabase, vérifié sur le
  projet : le premier élément de `x-forwarded-for` peut être choisi par le client), sinon `x-forwarded-for` (tests). Cela corrige
  aussi la limite d'essais de code des liens d'équipe (lot 8).
- **E-mail de confirmation** : `register_team_guest` renvoie un **jeton à usage unique valable une heure** ; le site l'échange
  (`take_guest_registration_email`) contre l'adresse et crée alors le lien d'annulation (seule son empreinte est gardée). Aucune
  clé « service ». Sans `RESEND_API_KEY` / `EMAIL_FROM` : rien n'est envoyé et l'écran dit « L'organisateur vous contactera à … ».
  Les décisions (`registration_notifications`, une seule en attente par équipe, abandonnées après 7 jours) sont lues par
  `take_registration_notifications` (organisation du tableau). `RESEND_API_URL` (facultatif) sert seulement aux essais locaux.
- **Données** : politique de confidentialité mise à jour (6 langues : inscription sans compte, e-mail / téléphone de contact
  réservés à l'organisation, empreintes anti-abus, suppression avec le tournoi ou à l'annulation, rattachement). E-mail,
  téléphone et jetons **effacés 1 an après la fin du tournoi** (l'équipe reste, toujours « Sans compte ») : voir « Nettoyage
  automatique ». Suppression de compte inchangée. **Duplication** : les contacts ne sont jamais recopiés (table à
  part ; `duplicate_tournament` ne recopie ni compte ni téléphone).

### Base, tests et vérifications

- Migrations `supabase/migrations/20261206000000_inscription_sans_compte.sql` (+ `20261206000100_…_annulation.sql`) ; le stub
  des tests ajoute `auth.users.email_confirmed_at`. Tests SQL :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/inscription_sans_compte.sql`
  (validations, champ piège, doublon, limites par e-mail / appareil / IP et empreintes, liste d'attente, jeton d'e-mail unique et
  expiré, annulation unique et refusée en poule, confidentialité des contacts pour anon / arbitre / joueur / co-organisateur,
  e-mails de décision et de promotion, rattachement par confirmation, connexion, changement d'adresse et claim — jamais sans
  vérification ni pour un compte anonyme —, duplication, suppression) ; TypeScript `packages/core/src/guest-registration.test.ts`.
- Vérifié sur le projet avec un tournoi de test (supprimé ensuite) et des adresses `delivered+…@resend.dev` : demandes sans
  compte (site 1440 / 390), champ piège, limites, liste d'attente, validation / refus (site et app), annulation par lien,
  compte jetable créé avec l'e-mail pré-rempli puis confirmé → équipe rattachée par le déclencheur et visible dans « Mes demandes
  d'inscription » (site et app), puis supprimé. E-mails reçus par un faux serveur Resend local (`RESEND_API_URL`).
- Captures : `docs/captures/inscription-sans-compte/` (`site-1440-*`, `site-390-*`, `app-390-*`, `emails/`).

## Liste d'attente automatique

- **Principe** : quand un tableau est **complet** (équipes confirmées + places réservées = effectif prévu), le formulaire public
  d'inscription propose **« Rejoindre la liste d'attente »** au lieu de refuser. Le joueur voit sa **position** (« Vous êtes 2e sur
  la liste d'attente ») dans « Mes demandes » du formulaire et dans **« Mes demandes d'inscription »** (site : `/mon-espace/inscriptions`,
  lien dans Mon espace ; app : Profil → Mes demandes d'inscription), et peut **se retirer** (demande en attente, liste d'attente, ou
  équipe confirmée tant qu'elle n'est pas placée dans une poule).
- **Statut `waitlisted`** (`teams.waitlist_position` = ordre d'arrivée). Une équipe en liste d'attente ne compte nulle part : effectif,
  têtes de série, poules, pages publiques, écran TV (toutes ces lectures ne prennent que les équipes confirmées). Seul un compteur
  « N équipes en liste d'attente » apparaît dans l'onglet Équipes de la page publique (site et app) si les équipes du tableau sont
  publiques (`get_public_waitlist`, jamais les noms).
- **Organisateur** (écran Équipes, site et app) : section « Liste d'attente » (rang, joueurs, demandeur, téléphone), **monter / descendre**
  (`reorder_waitlist`), **retirer** (suppression de l'équipe), **ajout manuel** : tableau complet, la saisie d'équipe devient « Ajouter en
  liste d'attente » (`add_waitlist_team`). Option du tableau **« Accepter automatiquement depuis la liste d'attente »** (activée par défaut,
  `draws.waitlist_auto_accept`).
- **Promotion automatique, en SQL et sous verrou** (`promote_waitlist`, verrou sur la ligne du tableau, comme `register_team`) : dès qu'une
  place se libère — équipe confirmée supprimée, retirée par le joueur (`withdraw_registration`), refusée, ou effectif du tableau augmenté
  (déclencheurs `teams_free_place` et `draws_more_places`) — la première équipe passe **confirmée** (option activée) ou **« en attente de
  validation »** avec `promoted_at` (option désactivée : elle garde la place, apparaît dans les demandes avec « Place réservée (liste
  d'attente) » ; si elle est refusée, la suivante monte). Deux places libérées en même temps font monter deux équipes différentes.
- **Seulement avant la génération des poules** : ensuite la liste reste visible, sans promotion, avec un message (remplacer une équipe se
  fera à la main plus tard). **« À traiter »** du tableau de bord (site et app) : nombre d'équipes en liste d'attente quand des places sont
  libres et qu'aucune promotion automatique ne les fera monter (option désactivée ou poules générées).
- **E-mail au joueur promu** (6 langues, `emails.waitlist.*`, modèle `waitlistPromotedEmail` de `packages/core/src/waitlist.ts`) : la
  promotion écrit une ligne dans `waitlist_notifications` (boîte d'envoi sans accès direct) ; le site l'envoie avec la **session de
  l'organisateur** après une action qui libère une place (server actions ; `POST /api/attente/notifier` pour l'app, avec le jeton) et à
  l'ouverture de l'écran Équipes. `take_waitlist_notifications` ne renvoie les adresses qu'à l'équipe d'organisation du tableau : **jamais
  la clé « service »**. **Désactivé tant que Resend n'est pas configuré** (voir « E-mails (à configurer) ») : rien n'est lu ni envoyé, les
  e-mails restent en attente en base. L'information est de toute façon visible dans « Mes demandes d'inscription ».
- **Limites** : un retrait par le joueur n'envoie l'e-mail du promu qu'à la prochaine action ou visite de l'écran Équipes par
  l'organisation. Les paiements ignorent les équipes `waitlisted` (voir « Suivi des paiements »).

## Dupliquer un tournoi

- **« Dupliquer ce tournoi »** dans les paramètres du tournoi (site et app ; organisateur et co-organisateurs). Fenêtre : **nouveau nom**
  (proposé : l'année suivante si le nom contient une année — « Open 2026 » → « Open 2027 » —, sinon « (copie) » dans la langue de
  l'interface), **date de début** (proposée : 52 semaines plus tard s'il y a une année, même jour de la semaine ; sinon la même date) — jours,
  plages horaires par jour et tableaux sont décalés d'autant —, **« Reprendre les équipes »** (désactivé par défaut : équipes confirmées
  avec joueurs et seeds, sans compte rattaché ni téléphone). La copie s'ouvre aussitôt, en **brouillon**, avec une nouvelle adresse publique.
- **Copié** : informations du tournoi et options (score saisi par les joueurs…), sport, lieu, terrains, jours et plages horaires, tableaux
  avec **toutes leurs colonnes** (formats de score par phase et de consolante, qualifiés, consolante, durée standard, visibilité des
  équipes, lien d'inscription, liste d'attente automatique, prix d'inscription) et la monnaie du tournoi, réglages de la page publique et de
  l'écran (tableaux des classements remappés), pronostics **désactivés** (tableaux remappés), thème, **logo et affiche** (fichiers recopiés
  dans le dossier de la copie par l'API Storage, voir « Logo et affiche »). **Non copié** : matchs, poules,
  scores, planning, demandes d'inscription, liste d'attente, suivis, pronostics, membres invités (seul l'auteur devient organisateur).
- **`duplicate_tournament(source, nom, date, reprendre_équipes)`** : security definer, une transaction, droits vérifiés (organisateur ou
  co-organisateur du tournoi source ; arbitre et autres comptes refusés).

### Base et tests (liste d'attente et duplication)

- **Migrations** : `20261124500000_waitlist_status.sql` (valeur `waitlisted`, seule dans son fichier : une valeur d'énumération n'est
  utilisable qu'après la validation de sa transaction) et `20261124500100_waitlist_duplicate.sql` (colonnes, `register_team(...,
  p_waitlist)`, `withdraw_registration`, `my_registrations`, `add_waitlist_team`, `reorder_waitlist`, `promote_waitlist`,
  `take_waitlist_notifications`, `get_public_waitlist`, `duplicate_tournament`).
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/attente_duplication.sql`
  (ordre d'arrivée, limite de 3, confidentialité, ajout manuel, réordonner, promotion à la suppression / au retrait / au refus / à
  l'effectif augmenté, plusieurs places d'un coup, option désactivée et place réservée, e-mails lus une seule fois, rien après la
  génération ; duplication complète, ce qui n'est pas copié, droits) et **concurrence réelle** à deux sessions :
  `PGDATABASE=<base préparée> bash supabase/tests/attente_concurrence.sh`.
- **Tests TypeScript** : `packages/core/src/waitlist.test.ts` (places libres, « À traiter », ordre, état vu par le joueur, e-mail en
  6 langues, nom et dates proposés).
- Captures : `docs/captures/attente-duplication/` (`site-*` : site 1440 et 390 px ; `app-*` : Expo web 390 px).

## Équipe d'organisation par lien (lot 8)

- **Deux liens par tournoi** (maquette Equipe-Liens ; site : menu du tournoi « Équipe d'organisation », app : Plus → Équipe
  d'organisation ; **organisateur seulement**) : **arbitre** (démarrer les matchs, LIVE scoring, saisir et corriger les scores ;
  ni planning, ni tableaux, ni réglages) et **co-organisateur** (tout gérer sauf supprimer le tournoi et gérer l'équipe
  d'organisation : un co-organisateur ne voit ni ne coupe les liens). Chaque lien : copier, partager (Web Share / feuille de
  partage), QR code (calculé localement), interrupteur actif / coupé (coupé : plus personne n'entre, les personnes déjà entrées
  gardent leur accès), **Régénérer** (l'ancien lien ne fonctionne plus, les personnes déjà entrées gardent leur accès). Valable
  jusqu'au **lendemain de la fin du tournoi** (heure de Paris), sur plusieurs appareils. Avertissement visible : toute personne
  qui a le lien obtient l'accès, sans compte.
- **Code à 4 chiffres** (lien co-organisateur, activé par défaut, affiché dans les réglages, régénérable) : demandé à l'arrivée.
  **5 essais manqués par lien et par appareil** (compte anonyme) **ou par adresse IP** en 15 minutes, **20 par lien** tous
  appareils confondus, puis blocage jusqu'à ce que les essais sortent de la fenêtre (« réessayez dans N minutes »). Régénérer le
  code efface les essais.
- **Arrivée** (maquette Equipe-Arrivee) : `tournaone.com/rejoindre/<code>` (site, `noindex`) et `tournois://rejoindre/<code>`
  (app ; le site propose « Ouvrir dans l'application » sur écran tactile). « Vous êtes invité comme arbitre », nom du tournoi,
  **Prénom** (obligatoire, 40 caractères), code si co-organisateur, **Commencer**. Sans session, l'appareil ouvre une **session
  anonyme Supabase** (`signInAnonymously`) puis appelle `join_tournament_by_link`. « J'ai un compte TournaONE : me connecter » :
  connexion puis retour sur la page (`?suivant=` sur le site, page en attente dans l'app) ; le rôle est alors rattaché au compte.
  Un membre existant ne perd jamais de rôle (un arbitre qui ouvre le lien co-organisateur le devient).
- **Personne entrée par lien** : bannière « Accès arbitre par lien · sur cet appareil » + **Quitter** (retire son accès ; une
  session anonyme sans autre accès est fermée). Arbitre : seulement **Matchs & scores** et **Planning** (lecture seule), le
  tableau de bord renvoie vers les matchs. Session anonyme : pas de « Mon espace » (le proxy renvoie vers `/mon-acces` : ses
  tournois, créer un compte / se connecter, « Quitter cet appareil ») ; dans l'app, l'accueil visiteur liste ses tournois.
- **Personnes entrées par lien** (réglages) : prénom, rôle, date et heure d'arrivée, nombre d'appareils (même prénom et même rôle =
  une personne ; un compte TournaONE reste à part), **Retirer** (tous ses appareils perdent l'accès à la requête suivante), puis
  « Comptes de l'équipe ».
- **« Saisi par »** : la feuille du match (Matchs & scores, site et app) affiche « Score saisi par Marc » (match terminé) ou
  « Dernier point saisi par Marc » (LIVE) à l'équipe d'organisation ; le prénom est gardé après le retrait de la personne.

### Sécurité des liens

- **Jetons jamais stockés en clair** : `tournament_links` garde l'**empreinte SHA-256** du code (recherche à l'arrivée) et un
  **nonce**. Le code (8 caractères sans 0/O/1/I, 40 bits) et le code à 4 chiffres affichés à l'organisateur sont **recalculés**
  à partir d'une clé secrète (`private.link_secret`, schéma non exposé aux API, lue seulement par des fonctions security definer).
  Une copie de la table des liens ne donne ni les liens ni les codes ; régénérer = nouveau nonce.
- **Aucun accès direct** à `tournament_links` et `team_link_attempts` (RLS sans règle, droits retirés). Tout passe par
  `get_team_links`, `set_team_link`, `regenerate_team_link`, `remove_link_members` (organisateur, jamais une session anonyme),
  `get_team_link_info` (page d'arrivée, sans écriture), `join_tournament_by_link` (session obligatoire, anonyme ou non ; un
  mauvais code est enregistré puis renvoyé comme statut, sans erreur, pour que l'essai compte), `my_link_access`,
  `leave_team_link`.
- **Expiration** : `is_tournament_member` ignore une adhésion par lien une fois passé le lendemain de la fin du tournoi (toutes
  les règles RLS et fonctions en dépendent) ; sa propre ligne n'est plus lisible non plus.
- **Un compte anonyme n'a aucun autre droit** : déclencheurs `block_anonymous_write` sur la création / duplication de tournoi,
  le suivi, les pronostics, les suggestions, les propositions de score et les inscriptions par compte ; règle restrictive sur le
  dépôt des captures. Côté interface : la page publique le traite comme un visiteur (Suivre, Pronostics, Mes matchs → connexion),
  pas de visuels à partager ni de suggestions, formulaire d'inscription → connexion.
- **Configuration Auth** : connexion anonyme activée sur le projet (`external_anonymous_users_enabled`, seul réglage modifié ;
  limite Supabase de 30 connexions anonymes par heure et par IP). Pas de captcha (à ajouter si les liens sont abusés).
- **Nettoyage** : chaque nuit par la tâche `nettoyage-donnees` (voir « Nettoyage automatique ») :
  `cleanup_anonymous_users(30)` (rôle `postgres`, jamais depuis les apps) supprime les comptes **anonymes** (`is_anonymous`)
  sans accès créés il y a plus d'un jour et ceux dont tous les accès ont expiré depuis plus de 30 jours.
- **Schéma** : `supabase/migrations/20261125000000_team_links.sql` (colonnes `display_name`, `joined_via_link`, `joined_at`,
  `link_id`, `device` de `tournament_members` ; tables `tournament_links`, `team_link_attempts`, `match_authors` ; fonctions
  ci-dessus). Requêtes partagées : `packages/supabase/src/queries/team-links.ts` ; logique : `packages/core/src/team-links.ts`.
- **Tests** : SQL `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/lot8_equipe.sql`
  (réglages réservés à l'organisateur, code non stocké, arrivée anonyme, droits arbitre / co-organisateur, refus des comptes
  anonymes ailleurs, code et limites d'essais, lien coupé / régénéré / expiré, retrait, Quitter, compte existant, auteurs,
  nettoyage ; le stub simule `auth.jwt()` et `auth.users.is_anonymous`) ; TypeScript `packages/core/src/team-links.test.ts`.
  Le test SQL est déterministe : il compte les jours à l'heure de Paris (`set timezone`, comme `link_access_open`) et
  régénère le code à 4 chiffres s'il retombe par hasard sur l'ancien.
- **Limites** : le regroupement « N appareils » se fait par prénom (deux arbitres de même prénom apparaissent ensemble et sont
  retirés ensemble) ; une IP partagée (Wi-Fi du club) partage aussi la limite d'essais ; `tournaone.com/rejoindre/…` ouvre le site (liens universels à configurer avec le domaine),
  l'app s'ouvre par `tournois://`.
- Captures : `docs/captures/lot8/` (`site-1440-*`, `site-390-*` : site ; `app-*` : Expo web 390 px).

## Appel des équipes et annonces (lot 9 · Jour J)

- **« 📣 Appeler les équipes »** (maquette Appel-Organisateur) dans la fenêtre de chaque match : Matchs & scores et planning,
  site et app, pour l'organisateur, les co-organisateurs et les arbitres (y compris les personnes entrées par lien). Avant le
  premier appel : ce que recevra chaque équipe (« 1 équipe recevra une notification, 1 équipe sans l'app recevra un e-mail »).
  Ensuite **« Rappeler les équipes »** (appel n° 2, 3…) et le **détail par équipe** : 🔔 Notification · Reçu, ✉️ E-mail (pas l'app
  / notifications coupées / notification non reçue) · Envoyé, Sans compte · Rien (« À appeler au micro »), Non envoyé avec la
  raison (« L'envoi d'e-mails n'est pas encore configuré », « Le service d'e-mail n'a pas répondu »…). Le détail se relit toutes
  les 3 s tant que des envois sont en cours ; les appels précédents restent dépliables ; « 📣 13:42 » marque les matchs appelés
  dans la liste. **Un appel par match et par minute** (le bouton affiche le délai restant), 300 par heure et par tournoi.
- **Destinataires** : le compte qui a inscrit chaque équipe du match (`teams.registered_by`). Une équipe saisie à la main par
  l'organisation n'a pas de compte : « Sans compte », à appeler au micro. « Reçu » = notification acceptée par le service push
  d'Expo (transmise à Apple / Google), pas un accusé de lecture.
- **Rappel automatique** (réglage du tournoi, **désactivé par défaut**) : 5 / 10 / 15 / 30 min avant l'heure du planning, une fois
  par heure prévue (un match décalé est rappelé de nouveau), jamais dans les 10 minutes qui suivent un appel, seulement pour un
  match « à venir » dont les deux équipes sont connues. Tâche **pg_cron** `appels-rappels` chaque minute (`run_call_reminders`).
- **E-mail de secours** (réglage du tournoi, activé par défaut ; préférence du joueur) pour un joueur sans téléphone enregistré,
  qui a coupé les notifications, ou dont la notification a été refusée par Expo (appareil désinscrit : son jeton est retiré).
- **Annonces** (réglages « Appels et annonces », organisateur et co-organisateurs) : à tous les participants ou à un tableau
  (280 caractères ; une par minute, 30 par jour), un envoi par compte (ses équipes regroupées), même détail que les appels,
  résumé « Envoyée à N destinataires (x notifications, y e-mails, z sans compte ni e-mail) », **« Retirer de l'écran »**.
  Visibles 2 jours sur la **page publique** (bloc « 📣 Annonces », site et app) et dans le **bandeau de l'écran TV** (après
  l'annonce des réglages de l'écran, annonces des 12 dernières heures, nom du tableau en tête).
- **Réglages « Appels et annonces »** (maquette Appel-Reglages ; site : menu du tournoi, app : Plus) : équipes joignables
  (« 2 / 4 · 0 par notification · 2 par e-mail · 2 à appeler au micro »), rappel automatique, e-mail de secours, annonce,
  annonces envoyées avec leur détail.
- **Préférences du joueur** : site « Mon espace → 🔔 Notifications », app « Profil → Notifications » : notifications de l'app,
  e-mail de secours, nombre de téléphones qui reçoivent les notifications. Couper les notifications dans l'app retire le jeton
  de ce téléphone ; la déconnexion aussi.
- **Toucher la notification** ouvre le match (`/t/<slug>/direct?match=<id>`, page du match en direct) ou, pour une annonce,
  la page du tournoi (`notificationTarget`, données `{ type, slug, matchId }`). L'e-mail contient le même lien sur le site.

### Envoi et sécurité

- **Les notifications partent de la base** (`pg_net`) vers `https://exp.host/--/api/v2/push/send`, après la validation de la
  transaction. Choix retenu plutôt qu'une Edge Function : le service push d'Expo ne demande **aucune clé**, donc **aucun secret**
  nulle part, **aucune clé « service »** utilisée, et les jetons des appareils (qui suffisent à envoyer une notification à un
  téléphone) **ne quittent la base que vers Expo** : ni les apps, ni le site, ni l'équipe d'organisation ne les lisent. Les
  réponses d'Expo (`net._http_response`) sont lues chaque minute et à chaque lecture du détail (`process_notifications`) :
  ticket « ok » → Reçu ; `DeviceNotRegistered` → jeton supprimé puis e-mail de secours ; pas de réponse en 2 min → échec.
- **E-mail de secours par le mécanisme existant du site** (Resend, `lib/email.ts`) : la base envoie à
  `POST <site>/api/appels/emails` (`pg_net`) des **jetons à usage unique** (uuid aléatoires, valables une heure) ; le site les
  échange contre l'adresse et le texte (`take_notification_emails`, clé publique, le jeton est l'autorisation), envoie, puis rend
  compte (`finish_notification_emails`). Aucune adresse ne circule dans la requête ; un jeton inconnu, déjà utilisé ou expiré
  ne donne rien. **Tant que `RESEND_API_KEY` / `EMAIL_FROM` manquent**, le site ne lit aucune adresse et marque les envois
  « Non envoyé — l'envoi d'e-mails n'est pas encore configuré » (visible dans le détail). Site en erreur (404 tant que la
  branche n'est pas déployée, panne) → « Le service d'e-mail n'a pas répondu ». Adresse du site :
  `private.app_config` (`site_url`, `https://tournaone.com` par défaut ; `update private.app_config set value = '…' where key =
  'site_url';`).
- **Textes des notifications** : écrits par la base dans la langue du joueur (`profiles.locale`) à partir de
  `private.notification_texts`, copie de `notifications.push` des messages (6 langues) ; `packages/i18n/src/push-texts.test.ts`
  vérifie que la dernière copie des migrations est identique. Modifier un texte : messages **et** nouvelle migration.
- **Droits** : tables `push_tokens`, `match_calls`, `announcements`, `notification_deliveries` sans aucun accès direct (RLS sans
  règle, droits retirés) ; tout passe par `call_match`, `get_match_calls`, `get_call_marks` (équipe d'organisation),
  `send_announcement`, `hide_announcement`, `get_call_overview` (organisateur, co-organisateurs), `get_public_announcements`
  (public, tournoi publié), `register_push_token` / `unregister_push_token` / `my_push_devices` (compte connecté, jamais une
  session anonyme ; 10 appareils au plus par compte). `process_notifications`, `run_call_reminders`, `purge_notifications` :
  rôle `postgres` seulement (pg_cron).
- **Nettoyage** : tâche `appels-nettoyage` chaque nuit (`purge_notifications`) : appels et annonces des tournois finis depuis
  30 jours, téléphones inactifs depuis 6 mois, jetons et textes des envois de plus d'un jour.
- **Schéma** : `supabase/migrations/20261130000000_appels.sql` (+ `20261130000100_appels_reponses.sql`) — colonnes
  `profiles.notify_push`, `notify_email`, `tournaments.call_reminder_minutes`, `call_email_fallback`. Requêtes :
  `packages/supabase/src/queries/calls.ts` ; logique et libellés : `packages/core/src/calls.ts` ; app :
  `apps/mobile/src/lib/push-token.ts`, `lib/notifications.tsx`.
- **Tests** : SQL `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/appels.sql` (pg_net
  simulé : droits, canaux et préférences, langue, limite par minute, rappel, réponses d'Expo, jetons d'e-mail à usage unique,
  e-mails non configurés, site en erreur, annonces, appareils, rappel automatique, nettoyage) ; TypeScript
  `packages/core/src/calls.test.ts`, `packages/i18n/src/push-texts.test.ts`. Vérifié aussi sur la vraie base avec un tournoi de
  test et les comptes de test : réponse réelle d'Expo pour un faux jeton (`DeviceNotRegistered` → jeton retiré → e-mail de
  secours), rappel automatique créé par pg_cron, nettoyage lancé à la main (dans une transaction annulée).
- Captures : `docs/captures/appel/` (`site-1440-*`, `site-390-*` : site ; `site-ecran-tv-bandeau` : écran TV ; `app-*` :
  Expo web 390 px).

### Activer les notifications : étapes restantes (compte Expo)

Tout est codé ; tant que l'app n'a pas d'identifiant de projet EAS, elle **n'enregistre aucun jeton**, n'affiche aucune erreur
bloquante (Profil → Notifications indique « pas encore disponibles dans cette version ») et le joueur reçoit l'e-mail de secours.

1. **Créer un compte Expo** (<https://expo.dev/signup>) et, si besoin, une organisation.
2. Dans `apps/mobile` : `npm i -g eas-cli` (ou `npx eas-cli@latest`), `eas login`, puis **`eas init`** : il crée le projet EAS et
   écrit son identifiant dans `app.json` → **`expo.extra.eas.projectId`** (et `expo.owner`). C'est là que l'app le lit
   (`Constants.expoConfig.extra.eas.projectId`, ou `Constants.easConfig.projectId` dans un build EAS). Commiter `app.json`.
3. **iOS** : un compte Apple Developer est nécessaire ; `eas credentials` (ou le premier `eas build -p ios`) crée la clé APNs et
   la confie à Expo. Les notifications fonctionnent dans Expo Go sur iOS (projet EAS requis) et dans un build.
4. **Android** : **Expo Go ne reçoit plus les notifications à distance depuis le SDK 53** — il faut un **build de développement**
   (`npx expo install expo-dev-client` — ou `pnpm add` avec la version de `node_modules/expo/bundledNativeModules.json` —, puis
   `eas build --profile development --platform android`, installer l'APK, `npx expo start --dev-client`). FCM : créer un projet
   Firebase, ajouter l'app Android (`com.…`, identifiant `android.package` à définir dans `app.json`), télécharger
   `google-services.json` (chemin dans `android.googleServicesFile`) et téléverser la clé de compte de service FCM v1 dans
   Expo (`eas credentials` → Android → Push Notifications). Dans Expo Go Android, l'app détecte ce cas et n'essaie pas.
5. Facultatif : **« Enhanced push security »** d'Expo (jeton d'accès exigé pour envoyer) — demanderait de stocker ce jeton côté
   base (en-tête `Authorization` des requêtes `pg_net`), dans un schéma privé ; non activé.
6. Tester : se connecter dans l'app sur un vrai téléphone (autorisation demandée), vérifier « 1 téléphone reçoit les
   notifications », puis « Appeler les équipes » sur un match de cette équipe : le détail passe à « Reçu ».

Le canal Android `appels` (son, priorité haute) est créé par l'app ; le plugin `expo-notifications` (couleur `#0F6B3A`) est
déclaré dans `app.json` pour les builds. `expo-notifications` a été ajouté avec `pnpm add` (version du SDK 58 lue dans
`bundledNativeModules.json`, `npx expo install` échouant dans ce dépôt).

### Limites

- Destinataire = le compte qui a inscrit l'équipe (pas chaque joueur de l'équipe) ; « Reçu » ne garantit pas la lecture.
- La duplication d'un tournoi ne recopie pas encore les deux réglages d'appel (rappel automatique, e-mail de secours).
- Le rappel automatique dépend de pg_cron (minute près) ; sans pg_cron (Postgres local), seuls les appels manuels partent.
- La route `/api/appels/emails` doit être déployée sur l'adresse de `private.app_config.site_url` pour que les e-mails partent.

## Supprimer mon compte

Exigé par l'App Store et le Play Store. **Site** : Mon espace → « 👤 Compte » (`/mon-espace/compte` : identité, Notifications,
Apparence, encadré rouge « Supprimer mon compte ») → `/mon-espace/compte/supprimer`. **App** : Profil → « 🗑️ Supprimer mon compte »
(`/supprimer-compte`).

- **Écran d'explication** : « Ce qui sera supprimé » (compte et profil, appareils, pronostics, suivis, photos ajoutées, rôles dans
  d'autres équipes d'organisation — lignes à zéro masquées —, réactions et rappels), « Ce qui reste » (équipes inscrites, suggestions
  anonymisées, scores / appels / annonces, tournois transférés), délai des fichiers.
- **Tournois dont la personne est propriétaire** : pour chacun, « Le transférer à <co-organisateur> » (un choix par co-organisateur
  **ayant un compte TournaONE** ; les co-organisateurs entrés par lien sans compte et les arbitres ne sont pas proposés ; choix par
  défaut : le premier co-organisateur) ou « Le supprimer ». Sans co-organisateur avec compte : supprimé avec ses tableaux, équipes,
  matchs et fichiers (logo, affiche, photos). Le nouveau propriétaire devient organisateur, avec un accès permanent (même s'il était
  entré par lien).
- **Confirmation** : taper le mot de la langue (`SUPPRIMER`, `DELETE`, `ELIMINAR`, `LÖSCHEN`, `USUŃ`, `VERWIJDEREN` ; casse
  ignorée, revérifié par l'action serveur), puis le bouton rouge « Supprimer définitivement mon compte ».
- **Après** : déconnexion (site : cookies retirés ; app : session oubliée sur l'appareil, sans appel au serveur), retour à
  l'accueil avec le message « Compte supprimé » (site : `/?compte=supprime`). **E-mail de confirmation** (6 langues,
  `emails.accountDeleted.*`, modèle `accountDeletedEmail` de `packages/core/src/account.ts`) envoyé par le Resend du site
  (`lib/email.ts`) ; sans `RESEND_API_KEY` / `EMAIL_FROM`, rien n'est envoyé (journal du serveur).
- **Comptes anonymes** (équipe d'organisation entrée par lien) : refusés en base (« Un accès par lien n'est pas un compte ») et
  l'écran l'explique : il n'y a pas de compte, la personne utilise « Quitter » (sessions nettoyées par `cleanup_anonymous_users`).

### Ce qui est supprimé / conservé (base)

`delete_my_account(p_transfers jsonb)` (`security definer`, uniquement sur `auth.uid()`, une transaction, verrou sur le compte) :
transferts `{ "<tournoi>": "<co-organisateur>" }` vérifiés (tournoi possédé, co-organisateur non anonyme, sinon « Transfert
impossible », rien n'est modifié) ; suppression des autres tournois possédés ; des photos de galerie ajoutées (tous tournois) ; des
réactions du compte (`match_reaction_marks`, les compteurs anonymes restent) ; suggestions **anonymisées** (`user_id`,
`screenshot_path` à null, plus de réponse par e-mail) ; jetons d'appareil et secret d'e-mail retirés du détail des appels ; puis
**suppression de la ligne `auth.users`**. Le reste suit les clés étrangères, vérifiées sur la base réelle :

| Table | Règle | Effet |
|---|---|---|
| `profiles` (nom, langue, préférences de notification), `push_tokens`, `predictions`, `tournament_follows`, `gallery_reminders`, `tournament_photo_reports`, `tournament_members` (rôles), `waitlist_notifications`, `app_admins`, `auth.*` (sessions, identités…) | cascade | supprimés |
| `tournaments.owner_id` | cascade | tournois non transférés supprimés (déjà faits par la fonction) |
| `teams.registered_by` | set null | équipe gardée dans son tournoi, sans lien vers le compte |
| `matches.scored_by`, `match_score_reports.reported_by` / `responded_by`, `match_calls.created_by`, `announcements.created_by`, `notification_deliveries.user_id`, `payments.created_by`, `team_payment_waivers.waived_by` | set null | historique gardé sans lien (prénom affiché gardé : `match_authors`, `created_by_name`) |
| `tournament_photos.author_id` | set null | sans effet : photos supprimées avant |
| `feedback.user_id` | cascade → **set null** (migration) | suggestion gardée, anonyme ; « Compte supprimé » dans la boîte de réception |

Aucune clé en `restrict` : rien ne bloque la suppression. Le propriétaire d'un tournoi reste non modifiable par les API : le
déclencheur `protect_tournament_columns` ne l'accepte que pendant un transfert de la fonction (réglage local à la transaction et
rôle de la fonction, jamais `anon` / `authenticated`). `account_deletion_summary()` donne l'écran d'explication (tournois et
candidats, compteurs, chemins des photos ajoutées).

### Fichiers et délai

La clé service role n'est jamais utilisée par les apps ni par le site pour cette fonctionnalité. **Avant** l'appel SQL, le client
de la personne retire ce que les règles Storage lui permettent (`deleteMyAccount`, `packages/supabase/src/queries/account.ts`) :
dossiers `tournament-media` et `tournament-photos` des tournois supprimés, photos ajoutées ailleurs (photo + vignette), dossier
`<compte>/` de `feedback-screenshots`. Les transferts sont vérifiés avant de retirer le moindre fichier. Un fichier qui n'a pas pu
être retiré (réseau, appel direct de la fonction SQL) devient « sans ligne » et est effacé par la **tâche de nuit** (Edge Function
`gallery-cleanup`, étendue aux buckets `tournament-media` et `feedback-screenshots`) : **au plus tard la nuit suivante**
(01:17 UTC). Les tournois transférés gardent leurs fichiers.

### Site, app et e-mail

- Site : action serveur `deleteAccount` (`apps/web/src/lib/account-actions.ts`) → `deleteAccountAndNotify`
  (`lib/account-deletion.ts`, client Supabase de la session) → e-mail → déconnexion → accueil.
- App : `POST <site>/api/compte/supprimer` (jeton de la session, même traitement que le site, e-mail compris) ; si le site ne
  répond pas, l'app supprime directement le compte avec `deleteMyAccount` (sans e-mail) ; un refus de la base (transfert invalide)
  est affiché sans rien supprimer (`apps/mobile/src/lib/account.ts`).

### Base, tests et vérifications

- Migration `supabase/migrations/20261203000000_suppression_compte.sql` ; test SQL `supabase/tests/suppression_compte.sql`
  (refus sans session / session anonyme / transferts invalides avec annulation complète, propriétaire non modifiable même avec le
  réglage posé à la main, transfert, tournois et données supprimés, équipes et suggestions gardées, autres comptes intacts,
  fichiers renvoyés à la tâche de nuit dans les trois buckets) ; tests `packages/core/src/account.test.ts`.
- Vérifié sur le projet avec des comptes jetables (`delivered+suppr-…@resend.dev`, supprimés ensuite) : joueur supprimé par le
  site (équipe gardée sans lien, suggestion anonymisée, photo, capture, jeton et suivi effacés, fichiers retirés aussitôt) ;
  organisateur supprimé par l'app avec un tournoi transféré à la co-organisatrice (devenue propriétaire et organisatrice, logo
  gardé) et l'autre supprimé (logo, affiche, photos retirés aussitôt), par la route du site puis, site bloqué, par la suppression
  directe ; compte supprimé par appel direct de la fonction SQL → logo et capture laissés, effacés par `gallery_nightly()`
  (`{"removedMedia":1,"removedScreenshots":1}`).
- Captures : `docs/captures/suppression-compte/` (`web-1440-*`, `web-390-*` : site ; `app-390-*` : Expo web 390 px).

## Nettoyage automatique

Les données personnelles qui étaient gardées sans limite ont désormais une durée bornée, appliquée **chaque nuit** par la base :
tâche pg_cron **`nettoyage-donnees`** à **00:47 UTC** → `select public.retention_nightly()` (rôle `postgres` seulement), juste
avant `galerie-suppression` (01:17 UTC) qui retire ensuite les **fichiers devenus « sans ligne »** (Edge Function
`gallery-cleanup`, inchangée). Migration `supabase/migrations/20261208000000_nettoyage_donnees.sql`.

| Donnée | Durée | Détail |
|---|---|---|
| **Compte inactif** (aucune connexion ni session rafraîchie) | **3 ans** | avertissement par e-mail **30 jours avant**, puis suppression (ci-dessous) |
| **Suggestions et problèmes** (`feedback`) faits ou refusés | **2 ans** après la dernière mise à jour | capture comprise ; une suggestion d'un compte supprimé (anonyme) suit le même délai, quel que soit son statut |
| **Sessions anonymes** de l'équipe par lien (`auth.users.is_anonymous`) | **30 jours** après l'expiration de tous leurs accès | sans aucun accès (retiré, « Quitter ») : dès le lendemain de la création, comme avant |
| **Essais de code manqués** (`team_link_attempts` : IP, appareil) | **24 h** | fenêtre de limite : 15 min ; avant, effacés seulement à la régénération du code |
| **Limites d'inscription sans compte** (`guest_registration_attempts`) | **24 h** | fenêtre la plus longue : 1 jour (5 demandes par e-mail) ; avant, effacées seulement à la demande suivante |
| **Marques des réactions** (`match_reaction_marks` : appareil ou compte haché) | **24 h** | compteurs (`match_reaction_counts`) gardés avec le match |
| **Contacts d'inscription** (`team_contacts` : e-mail, téléphone, jetons ; ancien `teams.contact_phone`) | **1 an après la fin du tournoi** | l'équipe reste ; `erased_at` garde l'étiquette « Sans compte » |
| Jeton d'e-mail de confirmation expiré (`team_contacts.mail_token`) | 1 jour après expiration | |
| **Relances de paiement** (`payment_reminders`, `payment_reminder_optouts`) | 1 an après la fin du tournoi | seulement si la table existe (branche des relances ; SQL dynamique) |
| **Reçus de paiement envoyés** (`payment_receipts`, sans adresse) | 1 an après la fin du tournoi | le numéro reste avec le paiement |
| Files d'e-mails d'inscription (`waitlist_notifications`, `registration_notifications`) | **30 jours** | envoyés ou abandonnés |
| Journal des nuits (`private.retention_runs`, compteurs seulement) | 1 an | |

Déjà bornés avant (inchangés) : photos de galerie (3 / 7 / 14 jours), rappels de galerie (avec la galerie), appels et annonces
(30 jours après le tournoi), jetons et textes des envois (1 jour), téléphones inactifs (6 mois), captures sans suggestion
(1 jour), réservations de photos (1 h). Tout ce qui est rattaché à un compte (profil, pronostics, suivis, rôles, préférences…)
est maintenant borné par la règle des comptes inactifs. Les **tournois ne sont jamais supprimés** par le nettoyage (ils
appartiennent aux organisateurs) : seuls les contacts des équipes sont effacés 1 an après la fin.

### Comptes inactifs

- **Activité** = la plus récente de : création, `last_sign_in_at`, session créée ou **rafraîchie** (`auth.sessions` : l'app garde
  sa session et la rafraîchit à chaque ouverture, donc ouvrir l'app compte comme une connexion).
- **3 ans moins 30 jours** sans activité → avertissement en file (`private.inactive_account_notices`, illisible par les apps).
  Jamais pour un **administrateur** (`app_admins`), un compte anonyme ou un compte sans adresse (il ne peut pas être averti :
  il n'est donc jamais supprimé).
- **Envoi** par le site, comme les rappels de la galerie : tâche **Vercel Cron** `GET /api/comptes/inactifs` (`apps/web/vercel.json`,
  chaque matin à 06:37 UTC, protégée par `CRON_SECRET`) → `take_inactive_account_notices` (rôle `service_role` seulement) →
  e-mail (6 langues, langue du compte, `emails.inactiveAccount.*`, modèle `inactiveAccountEmail` de
  `packages/core/src/account.ts`, envoi `lib/inactive-account-mail.ts`) → `finish_inactive_account_notice` (envoyé, ou raison
  de l'échec). Une tentative par jour, **3 au plus**. La **date de suppression** est fixée à la première tentative : au plus tôt
  3 ans après la dernière activité, et **jamais moins de 30 jours** après ; c'est la date écrite dans l'e-mail (« Votre compte
  sera supprimé le … ; connectez-vous pour le garder »). Aperçus : `docs/captures/nettoyage/` (6 langues).
- **Suppression** la nuit de cette date, seulement si l'avertissement a été **envoyé** (ou tenté 3 fois, échecs journalisés),
  si le compte n'a eu **aucune activité depuis** (sinon l'avertissement est annulé, et rien n'est supprimé) et s'il n'est pas
  devenu administrateur. **Même logique que « Supprimer mon compte »** : le corps de `delete_my_account` est désormais
  `private.delete_account(compte, transferts)`, appelé par les deux. Sans choix possible, chaque tournoi possédé est
  **transféré au premier co-organisateur avec compte** (ordre de l'écran de suppression) ou **supprimé** s'il n'en a pas ;
  fichiers retirés par la tâche de la galerie la même nuit. 100 comptes par nuit au plus ; une erreur sur un compte n'arrête
  pas les autres.
- **Tant que l'envoi d'e-mails n'est pas configuré** (`RESEND_API_KEY`, `EMAIL_FROM`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`),
  la file n'est pas lue : **aucun compte n'est averti, donc aucun n'est supprimé** (`waiting_email` dans le journal).

### Vérifier, base et tests

- **Journal** : `select ran_at, result from private.retention_runs order by id desc limit 5;` (compteurs par étape,
  `*_error` si une étape a échoué — les autres continuent). Avertissements : `select count(*), count(sent_at) from
  private.inactive_account_notices;`. Lancer à la main : `select public.retention_nightly();`.
- **Simulation sur la vraie base avant l'installation** (migration + `retention_nightly()` dans une transaction annulée) :
  3 comptes (dernière activité le 21 novembre 2026, 1 administrateur), 0 averti, 0 supprimé ; 0 suggestion, 0 session anonyme,
  0 trace de plus de 24 h (38 limites d'inscription toutes récentes), 0 contact à effacer (aucun tournoi fini depuis un an),
  2 tournois et 35 équipes intacts. Tâche installée ensuite (`nettoyage-donnees`, `47 0 * * *`).
- **Tests SQL** : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/nettoyage.sql`
  (dates simulées : mise en file à 3 ans moins 30 jours et pas avant, administrateur / anonyme / sans adresse jamais avertis,
  lecture réservée au rôle service, une tentative par jour et 3 au plus, rien avant la date, suppression à la date avec
  transfert au co-organisateur et suppression du tournoi sans candidat, reconnexion et session rafraîchie → annulation, jamais
  sans avertissement envoyé ; suggestions et capture ; sessions anonymes ; traces ; contacts et étiquette « Sans compte » ;
  relances ; files d'e-mails ; journal ; droits ; « Supprimer mon compte » inchangé). Le stub ajoute `auth.sessions`.
  TypeScript : `packages/core/src/account.test.ts` (e-mail d'avertissement, 6 langues).

## Suivi des paiements (sans paiement en ligne)

Maquettes Paiements-Web et Paiements-Mobile. **Site** : menu du tournoi → « Paiements » (`/mon-espace/tournois/[id]/paiements`) ;
**app** : Plus → Paiements (`tournoi/[id]/paiements`, tarifs : `tournoi/[id]/tarifs`). Pas de paiement en ligne pour l'instant,
pas de blocage par offre.

- **Prix par tableau** (« Tarifs des tableaux ») : facultatif (vide = tableau gratuit, pas de suivi), **par équipe** ou **par joueur**
  (dû d'une équipe = nombre de joueurs × prix ; simple = 1, double = 2, équipe = joueurs saisis — sans joueurs, le dû est « inconnu »).
  Affiché aussi sur la page publique (onglet Infos, site et app : « Prix d'inscription ») et le formulaire d'inscription en ligne
  (« Inscription : 20 € par joueur »), lus par `get_entry_fees(slug)` (tournoi publié).
- **Monnaie du tournoi** : € par défaut, **franc CFA (XOF, sans décimales)**, £, CHF, PLN, $ ; montants formatés par `Intl.NumberFormat`
  dans la langue (« 15 000 F CFA », « £20 », « 20,50 € ») partout (totaux, feuille, export). La monnaie est **figée dès qu'un paiement
  actif existe** ; un prix ou un montant à décimales est refusé en franc CFA (fonctions et déclencheurs).
- **Statuts** calculés (`packages/core/src/payments.ts`) : **Payé** (encaissé ≥ dû), **Partiel**, **Pas payé**, **Offert** (exonéré).
  **Moyens** : Espèces, Carte, Virement, Chèque, **Mobile money** (Wave, Orange Money…), Autre (`online` réservé au paiement en ligne,
  jamais saisi). Plusieurs paiements par équipe (acomptes).
- **Écran Paiements** : encaissé (barre de progression), reste à percevoir, équipes à jour, totaux par tableau et par moyen, filtres
  par statut (avec compteurs) et par tableau, recherche sans accents, liste des équipes (« Encaisser » / « Détail »). **Feuille
  « Enregistrer un paiement »** : montant proposé (le reste, la moitié, autre montant), moyen, date, note, historique (« saisi par »,
  « corrigé par »), **Modifier** et **Annuler** un paiement, case **Offert / exonéré**, **Remettre à « pas payé »**. Pas de « Tout
  marquer payé » (absent de la maquette).
- **Annulation plutôt que suppression** : un paiement annulé (erreur) ou remboursé reste dans l'historique (`cancelled_at`,
  `cancel_reason`, nom de la personne) et ne compte plus.
- **Temps réel** entre co-organisateurs : Supabase Realtime sur `payments` et `team_payment_waivers` (filtré par la RLS ; le jeton de
  la session est transmis au temps réel avant l'abonnement), relecture toutes les 30 s et au retour sur l'onglet en secours
  (`watchPayments`).
- **Export CSV** (site) : une ligne par équipe (dû, payé, reste, monnaie, moyens, dernier paiement, détail des paiements) puis les
  paiements à rembourser ; séparateur `;` et virgule décimale (`,` en anglais), BOM UTF-8 pour Excel.
- **Liste d'attente / équipe retirée** : seules les équipes **confirmées** sont dues. Un paiement d'une équipe en liste d'attente, en
  attente de validation, refusée, **supprimée** (retirée par le joueur ou par l'organisation) ou d'un tableau devenu gratuit apparaît
  dans **« À rembourser »** (« Marquer remboursé »). La suppression d'une équipe qui a payé le signale (« Ses paiements (40 €)
  resteront dans Paiements, à rembourser. »).
- **Indicateur** discret (Payé / Partiel / Pas payé / Offert) sur la liste des équipes d'un tableau, côté organisation seulement
  (site et app) ; rien côté public.

### Base, sécurité et tests

- Migration `supabase/migrations/20261205000000_paiements.sql` : `tournaments.currency`, `draws.entry_fee` / `entry_fee_per`,
  tables `payments` (équipe et tableau en `set null` avec noms gardés, auteur `created_by` en `set null`, prénom affiché gardé) et
  `team_payment_waivers` ; fonctions `security definer` `record_payment`, `update_payment`, `cancel_payment`, `reset_team_payments`,
  `set_team_payment_waived`, `set_payment_settings`, `get_entry_fees` ; déclencheurs (décimales, monnaie figée, noms gardés avant la
  suppression d'une équipe).
- **Droits** : lecture des paiements et exonérations par RLS **organisateur et co-organisateurs uniquement** (y compris
  co-organisateurs entrés par lien, tant que leur accès est valable) ; **aucune écriture directe** (droits retirés) : tout passe par
  les fonctions, qui vérifient le rôle. Arbitres (avec ou sans compte), joueurs, visiteurs et autres organisateurs ne lisent rien
  et sont refusés (« Seuls l'organisateur et les co-organisateurs gèrent les paiements. »). Les prix et la monnaie sont publics.
- **Duplication** : prix et monnaie recopiés avec les colonnes du tournoi et des tableaux (`duplicate_tournament` inchangée),
  **jamais** les paiements ni les exonérations. **Suppression de compte** : les paiements saisis restent dans le tournoi
  (`created_by` à null, nom gardé) ; suppression du tournoi : paiements supprimés avec lui.
- Tests SQL : `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/paiements.sql` (tarifs et
  monnaie, validations, acompte, correction, annulation, remettre à pas payé, offert, lecture et écriture refusées à l'arbitre,
  l'arbitre par lien, le joueur, le visiteur, l'autre organisateur, l'accès par lien expiré, prix publics, équipe et tableau
  supprimés, monnaie figée, duplication, suppression du compte de l'auteur, clés étrangères, temps réel) ; TypeScript
  `packages/core/src/payments.test.ts` (formats des 6 monnaies, saisie des montants, dû, statuts, totaux, à rembourser, filtres, CSV).
- Requêtes : `packages/supabase/src/queries/payments.ts`. Captures : `docs/captures/paiements/` (`site-1440-*`, `site-390-*` :
  site ; `app-390-*` : Expo web 390 px).
- **Plus tard** : paiement en ligne (moyen `online`). Relances : voir « Relance de paiement » ; reçus : « Reçu de paiement par e-mail ».

## Relance de paiement

Maquettes Relance-Web, Relance-Mobile, Relance-Reglages et Relance-Email. Réservé à l'organisateur et aux co-organisateurs (y
compris par lien) ; arbitres, joueurs, visiteurs et autres organisateurs sont refusés (« Seuls l'organisateur et les
co-organisateurs gèrent les paiements. »).

- **Site · écran Paiements** : filtre rapide **« Pas payé · Partiel (N) »**, case à cocher sur chaque équipe qui doit encore
  payer (dû connu, ni payée ni offerte), **« Tout sélectionner »** (équipes joignables, pas désinscrites, pas relancées depuis
  24 h), colonnes **Contact** (« Compte · 🔔 + ✉ », « Compte · ✉ », « Sans compte · ✉ », « Sans compte · ☎ seulement ») et
  **Relance** (« Jamais relancée », « Relancée il y a 3 j », « Relances coupées », « Pas d'e-mail » en rouge). Barre
  **« N équipes sélectionnées · X à percevoir — 📣 Relancer (N) »**, puis note « « Les Almadies » n'a ni compte ni e-mail : à
  relancer par téléphone (+221 …) » (téléphone visible par l'organisation seulement) et la règle des 24 h.
- **Panneau « Relancer N équipes »** (à droite à 1440 px, en bas à 390 px) : **canal** « Notification + e-mail » (comptes :
  notification si l'app la reçoit, et e-mail ; sans compte : e-mail de contact) ou « E-mail seulement » ; **message
  modifiable** (texte par défaut traduit dans la langue de l'organisateur, date limite comprise) avec les **jetons**
  `[montant restant]` et `[nom de l'équipe]` surlignés dans la zone de saisie (boutons « + montant restant », « + nom de
  l'équipe », « Texte par défaut », compteur 1000) ; **« Comment payer (ajouté au message) »** et lien vers les réglages ;
  **aperçu** pour la première équipe ; liste des équipes qui ne recevront rien (sans contact → téléphone, relances coupées,
  déjà relancée avec « prochaine relance possible demain à 10:42 ») ; **« Envoyer la relance »**, puis le résumé (« 3 relances
  envoyées · 1 déjà relancée il y a moins de 24 h · 1 sans e-mail (à relancer par téléphone) »). Texte par défaut laissé tel
  quel → chaque équipe le reçoit **dans sa langue** ; texte modifié → envoyé tel quel (jetons enregistrés `{amount}` / `{team}`,
  remplis pour chacune).
- **Fiche équipe** (site : volet « Enregistrer un paiement » ; app : Paiements → équipe) : contact (« Sans compte · ✉
  fatou@… »), **« Reste à payer »**, **« Encaisser »** et **« 📣 Relancer »** côte à côte (app ; texte par défaut, notification
  + e-mail, confirmation), **Historique** (relances avec leur état — reçue par notification / envoyée / en cours / non envoyée —,
  acomptes et paiements, « Inscription validée · dû 20 000 F CFA »), « Prochaine relance possible demain à 10:42. », « Cette
  équipe a coupé les relances », « Pas d'e-mail : à relancer par téléphone (…) ». La liste des paiements enregistrés (modifier,
  annuler) reste dessous. L'état « ouvert » d'un e-mail n'est pas suivi (il faudrait un pixel ou les webhooks de Resend) :
  « envoyée » = accepté par Resend.
- **« Tarifs et relances »** (site : bouton de l'écran Paiements ; app : Paiements → Tarifs) : prix des tableaux (inchangé),
  **Comment payer** (500 caractères ; repris sur la **page d'inscription**, dans l'**e-mail de confirmation** d'une inscription
  sans compte, dans l'e-mail de **validation** et dans chaque relance), **date limite de paiement** facultative (rappelée dans
  les relances, la notification, la page d'inscription), **relances automatiques** (désactivées par défaut ; activées :
  J-7 et J-2 cochés) : « 3 j après validation », « 7 j avant le tournoi », « 2 j avant », « Le matin du tournoi ».
- **Relances automatiques** : tâche **pg_cron `relances-paiement`** toutes les 15 minutes (`run_payment_reminders`) ; à partir de
  **10:00 heure du tournoi** (Europe/Paris, comme le planning et les appels), le jour de chaque étape choisie, une relance par
  étape et par équipe **confirmée** d'un tableau payant qui doit encore payer (ni offerte, ni dû inconnu), tournoi **publié** et
  pas terminé ; texte par défaut, notification + e-mail. Une étape qui tombe moins de 24 h après une autre relance est sautée.
  La date de validation est `teams.confirmed_at`, posée par la base (déclencheur, non modifiable par les apps ; vide pour les
  équipes validées avant cette version, qui n'ont donc pas l'étape « 3 j après validation »).

### Envoi

Le mécanisme des appels et annonces (`notification_deliveries`, pg_net), sans rien de nouveau côté secrets :

- **Comptes** : notification Expo écrite par la base **dans la langue du joueur** (`private.notification_texts`, clés
  `paymentTitle`, `paymentBody`, `paymentBodyDeadline`, avec les montants formatés par `private.format_money` — mêmes
  formats que `formatMoney`, vérifiés par `payment-reminders.test.ts` — et la date par `months` / `dayMonth`) :
  « 💳 Inscription à régler · Open de padel du Lac — Il reste 20 000 F CFA pour Les Lions du Lac, avant le 14 novembre. » ;
  toucher la notification ouvre le tournoi (`{ type: "payment_reminder", slug }`). Plus l'**e-mail** du compte. Une notification
  refusée par Expo passe en échec **sans** e-mail de secours (l'e-mail part déjà).
- **Sans compte** : e-mail de contact (`team_contacts`). Sans compte ni e-mail : rien (« à relancer par téléphone »).
- **E-mails** : la base envoie des **jetons à usage unique** (1 h) à **`POST <site>/api/relances/emails`** (nouvelle route,
  distincte de `/api/appels/emails` qui refuse ces jetons) ; le site les échange (`take_payment_reminder_emails`, clé publique)
  contre l'adresse, la langue (compte, sinon langue de la page d'inscription) et le contenu figé au moment de la relance, crée
  un **lien de désinscription tout neuf** (seule son empreinte SHA-256 est gardée), envoie par Resend (`lib/email.ts`) et rend
  compte (`finish_notification_emails`). E-mail (`paymentReminderEmail`, `packages/core/src/payment-reminders.ts`) : « Votre
  inscription est à régler », message (montant et équipe en gras), récapitulatif **Dû / Déjà réglé / Reste** (monnaie du
  tournoi) et date limite, **Comment payer**, « Déjà réglé ? Ignorez ce message… », « Voir le tournoi », ligne **« Avec le
  soutien de … »** si l'option sponsors est active, « Envoyé par l'organisation du tournoi … via TournaONE · **Ne plus recevoir
  les relances** ». Aperçus : `docs/captures/relances/email-*.png`.
- **⚠ Déploiement** : tant que le site n'est pas redéployé avec la route `/api/relances/emails`, `tournaone.com` répond 404 et
  la base marque les e-mails **« Non envoyé — le service d'e-mail n'a pas répondu »** (`process_notifications`, vérifié sur le
  projet) ; rien d'autre n'est touché. Sans `RESEND_API_KEY` / `EMAIL_FROM` : « l'envoi d'e-mails n'est pas encore configuré ».
- **« Ne plus recevoir les relances »** : `/relances/desinscription/<jeton>` (noindex, sans compte). Ouvrir la page ne change
  rien, le bouton confirme ; plus aucune relance (manuelle ni automatique) pour **cette équipe dans ce tournoi**
  (`payment_reminder_optouts`), l'organisation voit « Relances coupées ».

### Garde-fous, données et tests

- **En base** : une relance par équipe et par **24 h** (manuelles et automatiques confondues, verrou sur le tournoi), **200
  relances par heure et par tournoi** (au-delà : « limite atteinte »), 200 équipes par envoi, message de 1000 caractères ; seules
  les équipes dues, joignables et non désinscrites reçoivent quelque chose. Tables `payment_reminders` (historique : montants
  au moment de la relance, message, canal, auteur, empreinte du lien) et `payment_reminder_optouts` **sans aucun accès direct** ;
  tout passe par `send_payment_reminders`, `get_payment_reminders`, `set_payment_reminder_settings` (security definer,
  `require_payment_manager`), `take_payment_reminder_emails`, `get_payment_reminder_optout`, `optout_payment_reminders`
  (jeton = autorisation) ; `run_payment_reminders` : rôle `postgres` seulement (pg_cron).
- **Conservation** : historique gardé avec le tournoi et **supprimé avec lui** (équipe supprimée : nom gardé ; compte de l'auteur
  supprimé : nom gardé) ; textes et jetons des envois effacés au bout d'un jour (`purge_notifications`). **Duplication** :
  comment payer et relances automatiques recopiés, **date limite décalée** comme le tournoi (oubliée si elle serait déjà
  passée), jamais l'historique ni les désinscriptions. Politique de confidentialité mise à jour (6 langues : données,
  finalité, durée).
- **Migration** `supabase/migrations/20261207000000_relances_paiement.sql` (appliquée sur le projet). Tests SQL :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/relances.sql` (formats des montants et
  dates en 6 langues, réglages et droits, date de validation non modifiable, droits de relance pour chaque rôle, canaux et
  destinataires, équipes non dues, 24 h, limite par heure, route des e-mails distincte, jetons à usage unique, réponse
  d'Expo sans e-mail en double, route absente → échec propre, désinscription, relances automatiques — 10:00, étapes, une fois,
  brouillon, désactivées —, duplication, suppressions) ; TypeScript `packages/core/src/payment-reminders.test.ts`.
- **Vérifié sur le projet** (tournoi de test supprimé ensuite, comptes de test et adresses `delivered+…@resend.dev`, faux
  serveur Resend local `RESEND_API_URL`) : relance de 4 équipes depuis le site (e-mails vers `tournaone.com` → 404 → « non
  envoyé », comme prévu avant déploiement), limite de 24 h, équipe sans e-mail signalée avec son téléphone, relance depuis la
  fiche équipe de l'app, relance automatique J-7 déclenchée à la main (`run_payment_reminders(<J-7 10:05>)`, requête vers la
  production retirée de la file pg_net et jetons remis au site local → 4 e-mails reçus par le faux serveur, en français et en
  anglais), désinscription par le lien, refus pour l'arbitre. Aucune notification réelle (les comptes de test n'ont pas de
  téléphone enregistré).
- Captures : `docs/captures/relances/` (`site-1440-*`, `site-390-*` : site ; `app-390-*` : Expo web 390 px ; `email-*` : e-mails
  reçus par le faux serveur Resend). Les dates de l'historique des captures de l'app sont décalées : les relances de test ont
  été vieillies à la main pour repasser la limite de 24 h.

## Reçu de paiement par e-mail

Maquettes Recu-Encaisser et Recu-Email. Réservé à l'organisateur et aux co-organisateurs (y compris par lien) ; arbitres,
joueurs, visiteurs et autres organisateurs sont refusés (« Seuls l'organisateur et les co-organisateurs gèrent les paiements. »).
Pas de notification pour un reçu : e-mail seulement.

- **Encaisser** (site : volet « Enregistrer un paiement » ; app : Paiements → équipe) : case **« Envoyer un reçu par e-mail »**
  au-dessus du bouton d'enregistrement, **cochée par défaut** (réglage du tournoi), avec le destinataire : « À awa@… (contact de
  l'équipe) » ou « (compte de l'équipe) ». Destinataire = **e-mail du compte qui a inscrit l'équipe**, sinon **e-mail de contact**
  d'une équipe sans compte (`team_contacts`) ; sans adresse : case désactivée **« Pas d'e-mail pour cette équipe »**. Après
  l'enregistrement : « Paiement de 10 000 F CFA enregistré · reçu envoyé à awa@… ». La correction d'un paiement n'envoie rien.
- **« Tarifs et relances »** (site et app) : interrupteur **« Reçus de paiement par e-mail »** = case cochée ou non par défaut
  dans Encaisser (`tournaments.payment_receipts_default`, oui par défaut, recopié par la duplication).
- **Numéro de reçu** (`payments.receipt_number`, ex. **`OPL-0007`**) : attribué **par la base** à l'enregistrement du paiement
  (déclencheur, verrou sur le compteur du tournoi), **unique et séquentiel par tournoi**, jamais modifié (écriture refusée aux
  apps ; correction, annulation et changement de nom du tournoi le gardent ; un paiement annulé garde le sien, la suite reste sans
  trou). Préfixe de 3 lettres tiré du nom du tournoi à son premier paiement (« Open de padel du Lac » → OPL, mots courants
  ignorés, complété par les lettres suivantes : « Masters » → MAS ; sans lettre : REC), gardé ensuite
  (`private.receipt_counters`, jamais recopié par la duplication : la copie a sa propre suite). Affiché dans « Paiements
  enregistrés » (« Reçu OPL-0007 · Wave · saisi par … »). Les paiements existants ont été numérotés dans l'ordre de saisie par la
  migration (aucun sur le projet).
- **« Renvoyer le reçu »** sous chaque paiement actif de « Paiements enregistrés » (site et app) : « Reçu OPL-0007 envoyé à
  awa@… ». **3 reçus par paiement et par 24 h** (envoi à l'encaissement compris ; au-delà : « Reçu OPL-0007 : 3 envois
  aujourd'hui »), 200 par heure et par tournoi. **Paiement annulé ou remboursé : pas de reçu ni de renvoi** (bouton absent, refus
  en base, et un reçu en file pour un paiement annulé entre-temps n'est pas envoyé : « non envoyé (paiement annulé) »).
- **Historique de l'équipe** : « Reçu OPL-0007 envoyé », « Reçu OPL-0007 renvoyé · par Camille », « … en cours d'envoi »,
  « … non envoyé » (affiché aussi pour une équipe non relançable dès qu'un reçu a été envoyé).
- **E-mail** (`paymentReceiptEmail`, `packages/core/src/payment-receipts.ts` ; gabarit des autres e-mails ; **langue du
  destinataire** comme les relances : compte, sinon langue de la page d'inscription) : sujet « Reçu de paiement OPL-0007 ·
  <tournoi> », bandeau « Reçu n° OPL-0007 », « Paiement reçu, merci ! », montant reçu, date, moyen, **encaissé par** (nom affiché
  de la personne qui a saisi le paiement, « (organisation) »), **Inscription due / Total réglé / Reste à payer** (total réglé
  **jusqu'à ce paiement compris** : un reçu renvoyé plus tard dit la même chose) ou **« Inscription entièrement réglée ✓ »**
  (équipe offerte : « Offerte »), joueurs, tournoi (dates, lieu), « Ce reçu confirme un paiement enregistré par l'organisateur du
  tournoi ; il ne constitue pas une facture », « Voir le tournoi », ligne **« Avec le soutien de … »** si l'option sponsors est
  active. **Pas de Reply-To** : le tournoi n'a pas d'adresse de contact de l'organisation et l'adresse personnelle de
  l'organisateur n'est jamais transmise (la réponse irait à `EMAIL_FROM`) ; l'e-mail dit « Contactez l'organisateur du
  tournoi ». Aperçus : `docs/captures/recus/email-*.png` (français et anglais en franc CFA, français et allemand en euros).

### Envoi, données et tests

- **Envoi** : le mécanisme des relances. `record_payment(…, p_send_receipt => true)` (ou `resend_payment_receipt`) prépare
  l'envoi (`payment_receipts` + `notification_deliveries.payment_receipt_id`, canal e-mail) et la base envoie par pg_net des
  **jetons à usage unique** (1 h) à **`POST <site>/api/recus/emails`** (route à part ; celles des appels et des relances refusent
  ces jetons). Le site les échange (`take_payment_receipt_emails`, clé publique) contre l'adresse, la langue et le contenu, envoie
  par Resend (`lib/payment-receipts-mail.ts`) et rend compte (`finish_notification_emails`). Les anciennes versions de l'app
  appellent `record_payment` sans `p_send_receipt` : rien ne change pour elles.
- **⚠ Déploiement** : tant que le site n'est pas redéployé avec la route `/api/recus/emails`, `tournaone.com` répond 404 et la
  base marque les reçus **« non envoyé »** (`process_notifications`, vérifié sur le projet) ; **le paiement est bien enregistré**
  et rien d'autre n'est touché. Sans `RESEND_API_KEY` / `EMAIL_FROM` : « non envoyé » aussi (envoi non configuré).
- **Données** : `payment_receipts` (paiement, numéro, envoi ou renvoi, auteur, date ; **aucune adresse**) sans accès direct ;
  lecture par `get_payment_reminders(…).receipts` (réglage, destinataires, reçus de chaque paiement avec l'état de l'envoi),
  écriture par `record_payment`, `resend_payment_receipt`, `set_payment_receipt_settings` (`require_payment_manager`).
  **Conservation** : texte et jeton de chaque envoi effacés au bout d'un jour (`purge_notifications`), historique des reçus
  supprimé avec le tournoi ou **1 an après sa fin** (`retention_nightly`, étape « 5 ter », comme les relances) ; le numéro reste
  avec le paiement. Compte de l'auteur supprimé : nom gardé. Politique de confidentialité mise à jour (6 langues : données,
  base, conservation).
- **Migration** `supabase/migrations/20261209000000_recus_paiement.sql` (appliquée sur le projet). Tests SQL :
  `psql -f supabase/tests/stub_supabase.sql -f supabase/migrations/*.sql -f supabase/tests/recus.sql` (préfixes, numéros
  séquentiels et stables, écriture refusée, annulé et remboursé, nom changé, case cochée ou non, anciennes apps, destinataires
  compte / contact / aucun et langue, route des reçus distincte, jetons à usage unique, contenu — total réglé jusqu'au paiement,
  joueurs, sponsors —, droits pour chaque rôle, 3 par 24 h, paiement annulé entre l'envoi et l'échange, route absente → échec
  propre, historique, réglage, duplication, conservation, suppression) ; TypeScript `packages/core/src/payment-receipts.test.ts`
  (e-mail en 6 langues, franc CFA et euros, réglé en totalité, offerte, dû inconnu, échappement, historique, renvoi).
- **Vérifié sur le projet** (tournois de test supprimés ensuite, compte test-orga, adresses `delivered+…@resend.dev` et compte
  test-joueur, faux serveur Resend local `RESEND_API_URL`) : encaissement avec reçu (site et app), case désactivée sans e-mail,
  renvoi, paiement annulé sans renvoi, numéros OTR-0001 à OTR-0006 et CTE-0001 à CTE-0003, réglé en totalité, réglage ; reçus envoyés depuis le site → `tournaone.com` 404 → « non envoyé » comme prévu ; 5 reçus envoyés par la base dont les
  requêtes vers la production ont été retirées de la file pg_net et les jetons remis au site local (français, anglais,
  allemand ; franc CFA et euros), refus pour le joueur et le visiteur. Captures : `docs/captures/recus/` (`site-1440-*`,
  `site-390-*`, `app-390-*` : Expo web 390 px ; `email-*`).

## Pages légales

> **Avertissement interne (ne figure pas sur les pages)** : ces textes ont été rédigés à partir du fonctionnement réel du
> service, mais **ils doivent être relus et validés par un professionnel du droit** (droit sénégalais, RGPD, droit de la
> consommation de l'UE) avant l'ouverture au public et avant l'activation du paiement en ligne.

Quatre pages, **accessibles sans compte**, avec la même adresse sur le site (`/en/…`, `/de/…` pour les autres langues) et
dans l'app (écrans Expo Router du groupe public) :

| Page | Adresse | Contenu |
|---|---|---|
| Mentions légales | `/mentions-legales` | éditeur (statut, RCCM, NINEA, adresse, contact), directeur de la publication, hébergeur (Vercel Inc.) et base de données (Supabase, UE / Irlande), propriété intellectuelle, signalement de contenu (loi n° 2008-08) |
| Conditions d'utilisation | `/conditions` | objet, compte (16 ans), rôles (organisateur, co-organisateurs, arbitres, équipe par lien sans compte, joueurs, visiteurs), responsabilité de l'organisateur, contenus publiés, galerie (droits, consentement, mineurs, signalement, suppression automatique), modération, pronostics (jeu gratuit), réactions, suggestions, notifications et e-mails, écran TV, règles d'usage, disponibilité, responsabilité, suspension, suppression du compte, modifications, droit applicable |
| Conditions de vente | `/conditions-de-vente` | vendeur, offres **lues dans `pricing.ts`** (prix, contenu), Fédération sur devis, prix et mention de TVA, commande et confirmation (loi n° 2008-08), paiement par « un prestataire de paiement sécurisé », accès, durée (Saison = 1 an, renouvellement), rétractation (exception de l'exécution immédiate avec accord exprès), remboursement, garanties, réclamations, archivage |
| Politique de confidentialité | `/confidentialite` | responsable, données réellement traitées, finalités et bases légales, ce qui est public, durées (celles du code et des tâches planifiées), suppression du compte, sous-traitants et pays, transferts, sécurité, droits, CDP et autorités de l'UE, mineurs, cookies et stockage local |

- **Liens** : pied de page du site (les quatre pages), écran d'inscription (case « J'accepte les conditions d'utilisation et la
  politique de confidentialité », liens ouverts dans un nouvel onglet sur le site), accueil visiteur de l'app (liens discrets
  sous les boutons), Profil → **À propos** (app), onglets entre les quatre pages, liens internes dans les textes. Le lien
  « Contact » du pied de page ouvre un e-mail vers l'adresse de contact.
- **Mise en page** : onglets des documents, « Dernière mise à jour », mention « en cas de différence, la version française fait
  foi », sommaire avec ancres (colonne fixe à 1440 px, bloc repliable à 390 px ; dans l'app, le sommaire fait défiler jusqu'à la
  section), sections numérotées, offres en cartes.
- **Textes** : messages `legal.*` des 6 langues (`packages/i18n/messages/<langue>.json`), **le français fait foi**. Structure :
  `legal.docs.<notice|terms|sales|privacy>.{title, description, intro, sections}` ; chaque section est un objet dont l'ordre des
  clés est l'ordre d'affichage : `title`, `p1`, `p2`… (paragraphes), `l1`, `l2`… (liste), `plans` (paragraphe suivi des offres de
  `pricing.ts`). Balises : `<b>`, `<mail>` (adresse de contact) et liens `<notice>`, `<terms>`, `<sales>`, `<privacy>`,
  `<pricing>`, `<account>` (suppression du compte), `<cnil>`, `<cdp>`, `<edpb>` (`LEGAL_LINK_TAGS`). Ajouter un paragraphe =
  ajouter la même clé dans les 6 langues ; le site (`components/legal/legal-page.tsx`, rendu serveur, espace de noms non envoyé au
  navigateur) et l'app (`components/legal-screen.tsx`) l'affichent sans autre changement. Tests : clés, paramètres et balises
  identiques dans les 6 langues (`messages.test.ts`) et chaque bloc formaté dans chaque langue, avec les trois régimes de TVA
  (`packages/core/src/legal.test.ts`).
- **Cookies** : le site et l'app ne déposent **aucun traceur publicitaire ni de mesure d'audience** — seulement les cookies de
  session Supabase (dont `sb-…-auth-token-code-verifier`, le temps d'une connexion avec Google), `NEXT_LOCALE`, `tournaone-suivant` et le stockage local (thème, identifiant anonyme des réactions, file
  hors connexion de l'arbitre ; dans l'app : session, langue, thème, jeton de notification). **Pas de bandeau cookies** tant que
  cela reste vrai : ajouter un outil de mesure d'audience ou un service tiers intégré (vidéo, carte, police distante) impose de
  mettre à jour la politique et, le plus souvent, d'ajouter un recueil du consentement.

### Informations de l'éditeur à compléter

Un seul fichier : **`packages/core/src/legal.ts` → `LEGAL_INFO`**. Une valeur vide s'affiche **« [à compléter] »** (traduit)
partout où elle est utilisée ; rien n'a été inventé.

| Champ | À renseigner | Pages |
|---|---|---|
| `publisherName` | nom et prénom de l'entrepreneur (ou nom commercial suivi du nom), comme au RCCM | toutes |
| `legalForm` | statut exact, ex. « Entreprenant (OHADA) » ou « Entreprise individuelle » | mentions, CGV |
| `address` | adresse professionnelle complète, pays compris (Sénégal) | mentions, CGV, confidentialité |
| `rccm` | numéro RCCM | mentions, CGV |
| `ninea` | NINEA | mentions, CGV |
| `phone` | téléphone de contact (format international) | mentions, CGV |
| `director` | directeur de la publication (en principe l'entrepreneur) | mentions |
| `cdpReceipt` | référence du récépissé de déclaration du traitement à la CDP | confidentialité |
| `vatRegime` | `"franchise"` → « TVA non applicable… » ; `"applicable"` → « prix TTC » ; vide → mention à compléter | CGV |
| `email` | déjà rempli : `contact@tournaone.com` | toutes |
| `updatedAt` | date de la dernière modification des textes (`AAAA-MM-JJ`) : **à changer à chaque modification** | toutes |

`missingLegalFields()` liste les champs encore vides (à vérifier avant l'ouverture). La page « Tarifs » affiche toujours « Prix
TTC » (`pricing.footnote`) : à aligner sur `vatRegime` une fois le statut fiscal connu.

### Points à faire valider (juriste)

- **Représentant dans l'UE** (article 27 du RGPD) : un responsable établi hors de l'UE qui vise des utilisateurs européens doit
  en principe désigner un représentant dans l'UE ; non prévu dans les textes.
- **Déclaration à la CDP** (loi n° 2008-12) avant l'ouverture, et formalités des transferts hors du Sénégal.
- **Médiateur de la consommation** (consommateurs français notamment) à désigner avant la vente en ligne ; les CGV n'en nomment
  aucun.
- **Rétractation** : rédaction retenue = service numérique exécuté immédiatement avec accord exprès et reconnaissance de la perte du
  droit une fois le service entièrement exécuté (remboursement proportionnel avant). La **case à cocher** est à ajouter au parcours
  de paiement, ainsi que l'e-mail de confirmation de commande et le rappel de renouvellement de l'offre Saison.
- **Offre annoncée non disponible** : « Mise en avant des sponsors » (Compétition) n'est pas encore développée (« Plusieurs écrans TV »
  a été retiré de l'offre Élite) ; les CGV prévoient que seules les fonctionnalités indiquées comme disponibles à la commande sont dues.
- **Âge minimal** (16 ans, ou accord parental) et règles de la galerie (droit à l'image, mineurs).
- **Durées** à confirmer : celles du « Nettoyage automatique » (comptes inactifs 3 ans, suggestions 2 ans, contacts 1 an après
  le tournoi…) ; reste à outiller : journaux des hébergeurs (durées fixées par Vercel et Supabase).

- Captures : `docs/captures/pages-legales/` (`site-1440-*`, `site-390-*` : site, dont `en-`, `de-`, `pl-` ; `app-390-*` : Expo web
  390 px, dont l'accueil visiteur et Profil → À propos).

## Icônes et écran de démarrage

Les PNG de `apps/mobile/assets/images/` (icône, adaptative Android, monochrome, splash, favicon) sont générés
depuis le logo de `@tournois/core` (`logoMark`, versions Craie et Vert stade), tout comme le favicon et l’icône Apple du site : `cd apps/mobile && node scripts/generate-icons.mjs` (Node 22.18+ et Playwright requis).
