# Plan d'adaptation mobile — ImmoRef DZ

Constat (capture mobile du 20 décembre 2026) : le panneau de filtres occupe en
permanence la moitié basse de l'écran (`max-height: 42vh`), l'attribution du fond
de carte flotte en haut sur la carte (`top: 154px`), la topbar tient sur deux
lignes et le padding de cadrage (130px en haut, 260px en bas) écrase l'Algérie
au centre. Le responsive tient dans un seul breakpoint, `max-width: 820px`
(`web/src/styles.css`, hook `useIsMobile` dans `web/src/App.tsx`) : tout le plan
reste sous ce breakpoint, le desktop ne change pas.

## 1. Carte plein écran
Padding de cadrage mobile réduit (haut ~124px pour la topbar, bas ~140px feuille
fermée, davantage feuille ouverte pour garder le lieu sélectionné visible).
Contrôles zoom / recentrage / géolocalisation à droite, au-dessus de la feuille,
jamais dessous.

## 2. Filtres en feuille du bas repliable
Fermée par défaut : seul un résumé reste visible, par exemple
« Logements individuels · Économique · Milieu », avec poignée et chevron.
Ouverture au tap sur le résumé (`aria-expanded`, `aria-controls`), fermeture au
tap sur le résumé ou dès qu'un lieu est sélectionné sur la carte. La feuille
ouverte contient filtres, légende, couches et export, défilables, plafonnée à
62vh pour laisser la carte visible. Évolution possible : glissement (drag) en
plus du tap.

## 3. Fiche wilaya / commune en carte du bas — fait
Au tap sur la carte (onglet Carte), la fiche du lieu sélectionné (`DetailPanel`)
s'affiche en carte du bas (`PlaceCard`), juste au-dessus de la feuille filtres
fermée (filtres toujours accessibles), hauteur bornée (`min(36vh, 320px)`) pour
laisser la carte visible ; le lieu est cadré au-dessus d'elle. Fermeture par ✕ ou
Échap sans changer la sélection ; toute nouvelle sélection la rouvre. Comme les
widgets du haut, elle se réduit à l'en-tête (nom, fourchette) quand on manipule
la carte et se rouvre au tap (carte, poignée ou fiche). Ouvrir la feuille filtres
la masque le temps du réglage. Onglet Classement et desktop inchangés.

## 4. Attribution compacte
Ne plus la placer sur la zone utile de la carte. Étape 1 : petit bloc en bas à
gauche, au-dessus de la feuille, texte réduit mais complet et lisible.
Étape 2 possible : icône ⓘ qui déplie le texte complet au tap, en gardant
l'attribution accessible (obligation des fournisseurs de fond de carte).

## 5. Topbar compacte
Marque réduite, recherche sur une ligne, langues / thème / partage / à-propos
regroupés sans deuxième ligne permanente, pour rendre ~50px de hauteur à la
carte et réduire encore le padding haut.

## 6. Cibles tactiles >= 44px
Chips de standing, segmented (valeur affichée, langues), boutons icônes
(32px aujourd'hui), contrôles carte (40px), onglets Carte/Classement, selects
et champ de recherche : minimum 44px de hauteur en mobile.

## 7. Ordre d'implémentation
1. Feuille de filtres repliable + padding carte + attribution repositionnée +
   cibles tactiles des éléments touchés (plus gros gain, PR `feat/mobile-ux`).
2. Fiche lieu en carte du bas (point 3) — fait.
3. Topbar compacte (point 5), attribution ⓘ (point 4, étape 2).
4. Polish : glissement de la feuille, tests e2e mobile dédiés (projet Playwright
   `mobile`, Pixel 7 : onglets, feuille filtres, tap → fiche lieu → fermeture) — faits.
