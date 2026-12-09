# Formats et barèmes par sport

Ce qui est pré-rempli à la création d'un **nouveau** tableau (le format marqué « (recommandé) » : l'officiel, sauf au
rugby où c'est le rugby à 7), les options proposées en tête de la liste des formats de chaque phase, et le barème du
classement des poules. Tout est modifiable :
« Personnalisé… » pour le format d'une phase, « Personnalisé… » pour le barème et l'ordre de départage.
Les tableaux créés avant ces réglages gardent exactement leurs formats, leur barème et leur classement.

Source de vérité : `packages/core/src/sports.ts` (formats, barèmes) et `standing-rules.ts` (critères).

## Récapitulatif

| Sport | Format par défaut (poules) | Phase finale (si égalité) | Barème par défaut | Départage | Durée standard* | Source |
|---|---|---|---|---|---|---|
| ⚽ Football | 2 × 45 min, nul possible | prolongation 2 × 15 min puis tirs au but | V 3 · N 1 · D 0 · forfait 0 | points › confrontation directe › différence de buts › buts marqués | 115 min | FFF (Règlements généraux, championnats), IFAB (Lois du jeu) |
| 🏀 Basketball | 4 × 10 min, jamais de nul | prolongations de 5 min jusqu'à un vainqueur | V 2 · D 1 · forfait 0 | points › confrontation directe › différence de points › points marqués | 90 min | FIBA (Règles officielles, règlement des compétitions) |
| 🤾 Handball | 2 × 30 min, nul possible | jusqu'à 2 prolongations de 2 × 5 min puis jets de 7 m | V 3 · N 2 · D 1 · forfait 0 | points › confrontation directe › différence de buts › buts marqués | 80 min | FFHB (règlements généraux), IHF (règles de jeu) |
| 🏐 Volleyball | 3 sets gagnants de 25, 5e set en 15, 2 points d'écart | — | 3-0 / 3-1 : 3 · 3-2 : 2 · 2-3 : 1 · défaite nette : 0 · forfait 0 | victoires › points › ratio de sets › ratio de points › confrontation directe | 105 min | FIVB (règles officielles, règlement des compétitions) |
| 🎾 Tennis | 2 sets gagnants à 6 jeux, tie-break à 6-6, 3e set complet (format FFT n°1), avantage | — | par victoires (3 / 0, points non affichés) | victoires › confrontation directe › différence de sets › différence de jeux | 90 min | FFT (règlements sportifs, formats de jeu) |
| 🎾 Padel | 2 sets à 6 jeux, tie-break à 6-6, point décisif, 3e set en super tie-break à 10 | — | par victoires (3 / 0) | victoires › confrontation directe › différence de sets › différence de jeux | 80 min | FFT (règlement du padel) |
| 🏉 Rugby | **rugby à 7**, 2 × 7 min, nul possible | prolongation en mort subite par périodes de 5 min | Rugby à 7 : V 3 · N 2 · D 1 · forfait 0 | points › confrontation directe › différence de points › essais marqués | 25 min | World Rugby (Lois du jeu, variante à 7 ; barème des tournois Sevens) |

\* Durée standard du planning (temps de jeu, pauses et 10 min de marge entre deux matchs), proposée de nouveau à chaque
changement de format des poules et toujours modifiable. Football 2 × 45 : 90 min + 15 min de mi-temps = 105 min de jeu,
115 min avec la marge. Rugby à 7 : 2 × 7 min + mi-temps, 25 min avec la marge ; rugby à XV : 105 min.

## Options (raccourcis en tête de liste)

| Sport | Options de format | Barèmes proposés |
|---|---|---|
| Football | Foot à 5 (1 × 10, tirs au but directs) · Format tournoi (1 × 15) · 2 × 10 · 2 × 15 · Foot à 7 (2 × 20) | FFF · FIFA (différence de buts avant la confrontation directe, forfait 0) |
| Basketball | **3x3 FIBA** (1 × 10 min ou premier à 21 points ; prolongation : premier à 2 points marqués) · 2 × 10 · 1 × 10 · Jeunes (4 × 8) | FIBA · 3x3 FIBA (victoires › confrontation directe › points marqués), proposé avec l'option 3x3 |
| Handball | 2 × 20 et 2 × 15 (prolongation 2 × 5 puis jets de 7 m) · 2 × 10 et 1 × 15 (jets de 7 m directs) | FFHB 3 / 2 / 1 · International IHF 2 / 1 / 0 |
| Volleyball | 2 sets gagnants de 25 (3e en 15) · 1 set de 25 · **Beach-volley** (2 sets de 21, 3e en 15) · 2 sets de 15 | FIVB · Simple 3 / 0 · Beach-volley FIVB 2 / 1 / 0, proposé avec l'option beach |
| Tennis | Format FFT n°2 (super tie-break à 10) · **Format court FFT** (2 sets à 4 jeux, tie-break à 4-4, point décisif, super tie-break) · Set unique (9 jeux, tie-break à 8-8) · Express (1 set de 6) · super tie-break seul | par victoires |
| Padel | **Avantage classique** (sans point en or) · Format court FFT · Set unique (9 jeux, tie-break à 8-8) · Express (1 set de 6) · super tie-break seul | par victoires |
| Rugby | **Rugby à XV** (2 × 40 ; finale : prolongation 2 × 10 puis coups de pied au but ; barème World Rugby proposé) · Rugby à 10 (2 × 10) · Jeunes (2 × 5) · 2 × 15 · 2 × 20 (barème World Rugby proposé) | Rugby à 7 (3 / 2 / 1, par défaut ; proposé avec les options à 7 / à 10 / jeunes) · **World Rugby** (XV, proposé d'abord : 4 / 2 / 0, bonus à 4 essais, défaite de 7 points ou moins) · **FFR** (XV, son règlement : 4 / 2 / 0, 3 essais de plus, défaite de 5 points ou moins) · Sans bonus (4 / 2 / 0) |

## Personnalisé

- **Format d'une phase** : périodes et minutes ; « premier à N points » (basket) ; si égalité en phase finale : tirs au but
  (jets de 7 m, coups de pied au but), prolongation, prolongation puis tirs au but, ou rien ; prolongation au temps
  (durée, 1 ou 2 périodes, jusqu'à 3 prolongations avant les tirs au but), en mort subite (périodes de N min) ou
  « premier à N points » ; sets : sets gagnants, jeux par set, tie-break à X-X et en N points, dernier set complet /
  tie-break / super tie-break en N points, point décisif ; sets en points : points par set, du set décisif, écart de 2.
- **Barème du tableau** : victoire, nul, défaite, points de l'équipe forfait (−5 à 10), barème au set décisif (FIVB),
  bonus offensif (écart d'essais ou nombre d'essais) et défensif (écart maximum, 7 points proposés à l'activation :
  défaite de 7 points ou moins) au rugby.
- **Départage** : critères dans l'ordre (monter, descendre, retirer, ajouter) parmi points, victoires, confrontation
  directe, différence et ratio de sets / buts, différence et ratio de jeux / points, jeux / buts / points marqués,
  essais marqués (rugby) ; puis tête de série et ordre de la poule.

## Simplifications (à vérifier sport par sport)

- **Football** : l'ordre FFF compare d'abord les points des matchs entre équipes à égalité, puis la différence de buts
  **générale** (la différence de buts « particulière » entre ex aequo n'est pas un critère séparé). Le forfait ne
  retire aucun point (0) ; certains règlements de ligues et districts retirent 1 point : barème personnalisé
  (forfait −1).
- **Basketball** : FIBA départage d'abord par les matchs entre ex aequo (points, puis différence et points marqués
  entre eux) ; ici, après la confrontation directe, ce sont la différence et les points marqués **généraux**.
  3x3 : la fin à 21 points s'applique au temps réglementaire ; pas de contrôle de la limite de 22 points ni du chrono de
  12 s ; tirs à 1 et 2 points.
- **Handball** : les jets de 7 m se comptent comme des tirs au but (5 chacun, puis mort subite).
- **Volleyball** : le ratio sans set ou point perdu vaut « très grand » ; pas de règle du « golden set ».
- **Tennis / padel** : le classement en poule se fait aux victoires (points 3 / 0 non affichés). Les formats courts FFT
  (sets à 4 jeux) ont le tie-break à 4-4 en 7 points.
- **Rugby** : un nouveau tableau part du rugby à 7 (2 × 7, barème 3 / 2 / 1, sans bonus), le format le plus joué en
  tournoi ; choisir « Rugby à XV » pour les poules propose le barème World Rugby (bonus offensif à 4 essais, bonus
  défensif pour une défaite de 7 points ou moins). Le barème FFR / LNR (bonus offensif pour 3 essais de plus que
  l'adversaire, bonus défensif pour une défaite de 5 points ou moins, championnats) reste au choix ; activer le bonus
  défensif dans un barème personnalisé propose 7 points. Les tableaux de rugby déjà créés gardent leur format et leur
  barème (FFR compris). Les essais se saisissent avec le score final
  (et se comptent au LIVE avec le bouton Essai) ; sans essais saisis, pas de bonus offensif. Le forfait ne donne pas de
  bonus au vainqueur. Phase finale à XV : prolongation 2 × 10 puis coups de pied au but (la période de mort subite de
  World Rugby n'est pas jouée). L'essai de pénalité (7 points) se saisit en essai + transformation.
- **Tous** : un barème modifié après des résultats ne recalcule la phase finale qu'au prochain score saisi.
