# Plan d'adaptation mobile — Immoref DZ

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

## 3. Fiche wilaya / commune en carte du bas
Aujourd'hui la colonne droite (fiche lieu, classement) est masquée en mobile
sauf onglet Classement : toucher une wilaya ne montre rien. À terme, la fiche
du lieu sélectionné s'affiche en carte du bas par-dessus la feuille fermée,
avec fermeture claire, sans passer par l'onglet Classement.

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
2. Fiche lieu en carte du bas (point 3).
3. Topbar compacte (point 5), attribution ⓘ (point 4, étape 2).
4. Polish : glissement de la feuille, tests e2e mobile dédiés (viewport
   390x844, feuille fermée par défaut, ouverture, sélection d'une wilaya).
