# ImmoRef DZ — la carte des prix de référence immobiliers en Algérie

> Explorez, wilaya par wilaya et commune par commune, les **tranches basse et haute** des valeurs de référence
> immobilières publiées par la Direction Générale des Impôts (DGI) — par type de bien, standing et zone.

**ImmoRef DZ** transforme 58 PDF de barèmes (un par wilaya) en une application web fluide et ouverte :
carte vectorielle (MapLibre GL), filtres instantanés, classements, comparaison, estimateur, export CSV,
interface FR / EN / العربية, thème clair / sombre, partage par lien.

**À quoi ça sert ?** Avant un achat, une vente ou une déclaration, voir la fourchette de référence
officielle d'un logement, d'un local ou d'un terrain dans une commune donnée, et la comparer aux
communes voisines. Le site l'explique dès l'arrivée (carte d'accueil première visite, bouton « ? »).

*English summary: an open-source, fully automated pipeline (PDF → clean open data → interactive map) that lets
anyone explore Algerian real-estate reference price ranges per wilaya and commune. Code in this repo, data in
`data/processed/`. See "Démarrage rapide" below.*

> ⚠️ **Ces montants sont des valeurs fiscales de référence (termes de référence « FTR »), pas des prix de transaction du
> marché.** Ils donnent un ordre de grandeur et ne remplacent ni une expertise, ni un acte notarié.

## Démarrage rapide

Prérequis : [uv](https://docs.astral.sh/uv/) (Python ≥ 3.11) et Node.js ≥ 20.

```bash
make install     # dépendances Python + web
make web-dev     # génère les données si besoin, puis lance http://localhost:5173
```

Autres commandes (`make help` pour la liste) :

| Commande | Rôle |
| --- | --- |
| `make data` | PDF → `data/interim` → `web/public/data` + `data/processed` (≈ 40 s) |
| `make test` | tests du pipeline (pytest) + typage et tests web (Vitest) |
| `make e2e` | tests de bout en bout dans Chromium (Playwright) |
| `make web-build` | build de production dans `web/dist` |
| `make all` | données + tests + build |

## Fonctionnalités

- **Carte fluide** : wilayas → communes avec zoom progressif, couleurs par rang (robustes aux valeurs extrêmes).
- **Navigation à la SeLoger** : un clic sur une wilaya zoome dessus en gardant le reste du pays visible (atténué) ; on peut cliquer une autre wilaya directement, zoomer/dézoomer (molette, boutons +/−, double-clic), revenir via le fil d'Ariane, le bouton « Algérie », Échap ou le bouton Précédent du navigateur.
- **Fond de carte réel** : plan, relief (ombrage du terrain), satellite ou aucun, avec transparence réglable des couleurs — on voit montagnes et déserts sous les prix.
- **Équipements OpenStreetMap** (hôpitaux/cliniques, écoles, universités, mosquées) activables sur la carte ; la fiche d'un lieu indique le nombre d'équipements recensés et signale les zones sans aucun équipement (probablement peu ou pas habitées).
- **Ma position** : le bouton ⌖ de la carte (géolocalisation du navigateur) affiche un point bleu avec le cercle de précision, zoome sur votre commune et ouvre sa fiche. La position reste dans le navigateur, elle n'est jamais envoyée ni stockée.
- **Coordonnées GPS** : collez des coordonnées dans la recherche (`36.75, 3.06`, virgule décimale, degrés-minutes-secondes ou lien Google Maps) pour placer un marqueur, zoomer dessus et ouvrir la fiche de la commune correspondante.
- **Interface en français** par défaut (EN et عربي disponibles).
- **Filtres** : type de bien (individuel, collectif, commercial, hangar, terrain nu, agricole), standing / catégorie
  (standing, amélioré, économique, précaire, artères…), zone (centre-ville, résidentielle, périphérique, éloignement),
  valeur affichée (tranche basse / milieu / tranche haute).
- **Fiche lieu** : fourchette par zone et par catégorie, écart à la médiane de la wilaya / nationale.
- **Estimateur** : surface × fourchette = valeur fiscale estimée.
- **Comparaison** de 3 lieux, **classements** (plus chères / plus abordables), **recherche** (`/`), **export CSV**.
- **Lien partageable** : tout l'état est dans l'URL (`#n=collectif&t=standing&z=centre_ville&w=DZ-16`).
- **Données ouvertes** : `data/processed/prix_communes.csv` (téléchargeable depuis l'app).
- Accessible (clavier, ARIA, `prefers-reduced-motion`), responsive (mobile : onglets Carte / Classement, feuille filtres repliable, fiche du lieu en carte du bas), RTL pour l'arabe.

## Architecture

```mermaid
flowchart LR
  A[dgi_pdfs/*.pdf] -->|pdfplumber| B[extract<br/>data/interim/extracted_raw.csv]
  B --> C[clean<br/>natures, catégories, nombres, qualité]
  C --> D[geo<br/>rattachement commune ↔ polygone]
  G[reference_data/geo] --> D
  O[OpenStreetMap / Overpass] -->|immoref amenities| P[(data/processed<br/>amenities.geojson, stats)]
  P --> E
  D --> E[build]
  E --> F[(web/public/data<br/>meta, prices, aggregates, geo)]
  E --> H[(data/processed<br/>prix_communes.csv, quality.json)]
  F --> W[web/ · React + MapLibre]
```

```
src/immoref/      pipeline Python (extract, clean, catalog, geo, build, cli)
reference_data/   wilayas, fonds de carte, corrections manuelles (commune_overrides.csv)
dgi_pdfs/         barèmes DGI d'origine (58 wilayas)
data/processed/   données ouvertes générées (CSV + rapport qualité)
web/              application (Vite, React 19, TypeScript, MapLibre GL)
legacy/           anciens scripts Docling (conservés pour mémoire)
```

### Équipements (OpenStreetMap)

`make amenities` interroge l'API Overpass (miroir `overpass.openstreetmap.fr`, repli `overpass-api.de`), déduplique les points,
les rattache aux polygones de communes et écrit `data/processed/amenities.geojson` + `amenities_stats.json`.
Ces fichiers sont versionnés : `make build` et la CI fonctionnent sans réseau. Relancer `make amenities` pour les actualiser.
L'exhaustivité d'OpenStreetMap varie selon les régions : un décompte nul est un indice, pas une preuve.

### Qualité des données

Le pipeline écrit `data/processed/quality.json`, qui fait foi : les chiffres ci-dessous en sont un instantané et
peuvent évoluer à chaque `make build`. Au dernier build : **58/58 wilayas, 1 546 communes chiffrées
(`communes_priced`), dont 1 538 rattachées à un polygone (`communes_matched_to_map`, soit 99,5 %)**. Les 8 entrées
restantes (liste `unmatched_communes`) ne sont pas des communes dotées d'un polygone propre : cinq localités
d'Alger (Baba Ali, Dekakna, Ouled Mendil, Ramdania, Sidi Menif), le pôle urbain de Draa Errich (commune
d'Oued El Aneb, Annaba) et les deux secteurs d'Oran du barème DGI. Elles restent disponibles dans les
classements. Les valeurs nulles ou incohérentes (min > max) sont écartées et comptées.
Trois wilayas (Mostaganem, Ouargla, Tissemsilt) publient encore le barème 2023-2024.

## Contribuer

Les contributions sont bienvenues : corrections de barèmes ou de communes, rattachements de polygones,
traductions FR / EN / AR, accessibilité mobile… Le guide complet (types de contributions, marche à suivre,
licence des contributions) est dans [CONTRIBUTING.md](CONTRIBUTING.md).

En résumé :

- **Rattacher une commune à son polygone** : ajoutez une ligne `wilaya_code,commune,geo_id` dans
  `reference_data/commune_overrides.csv`, puis `make build`.
- **Nouvelle période / nouveau PDF** : déposez-le dans `dgi_pdfs/` (nom contenant « wilaya de … »), `make data`.
- **Tests** : `make test` doit rester vert ; ajoutez un test avec chaque correction.

## Tests

| Niveau | Outil | Où |
| --- | --- | --- |
| Pipeline (extraction, nettoyage, rattachement) | pytest | `tests/` |
| Logique front (requêtes, couleurs, URL, recherche, i18n) | Vitest | `web/tests/lib.test.ts` |
| Composants et application (jsdom) | Testing Library | `web/tests/app.test.tsx` |
| Contrat pipeline → web (données réellement générées) | Vitest | `web/tests/data-contract.test.ts` ¹ |
| Parcours utilisateur (WebGL réel, mobile, erreurs) | Playwright | `web/e2e/` |

¹ Ce contrat lit les fichiers de `web/public/data/`, qui ne sont pas versionnés : en local, il est **ignoré (skipped)**
tant que les données n'ont pas été générées (`make data`). La CI génère toujours les données avant les tests web, il y
est donc toujours exécuté.

## Sources et licence

**Le code de ce dépôt** (pipeline Python, application web) **et sa documentation** sont publiés sous
licence MIT : voir le fichier [`LICENSE`](LICENSE). Vous pouvez les réutiliser, les modifier et les
redistribuer, y compris à des fins commerciales, en conservant la mention de copyright et le texte de
la licence.

**Les données, elles, ne sont pas sous licence MIT** : chacune garde le régime de sa source, résumé
ci-dessous. Ce résumé est donné à titre d'information, sans valeur d'avis juridique ; en cas de
réutilisation, reportez-vous aux conditions de chaque source.

- **Barèmes immobiliers** : Direction Générale des Impôts (Algérie), termes de référence FTR —
  transactions d'immeubles. Les PDF d'origine sont dans `dgi_pdfs/`, les valeurs extraites dans
  `data/processed/`. Ce sont des **valeurs fiscales de référence, pas des prix de marché**, fournies à
  titre informatif et sans garantie. Si vous les réutilisez, citez la DGI comme source.
- **Limites administratives** (wilayas ADM1, communes ADM3) : [geoBoundaries](https://www.geoboundaries.org/)
  (base gbOpen), attribution requise. geoBoundaries indique que ses limites relèvent de licences
  compatibles CC BY 4.0 ou ODbL, la licence exacte étant celle du fichier utilisé et de ses
  métadonnées ; pour le fichier des communes algériennes (ADM3) repris ici, geoBoundaries indique une
  source OpenStreetMap sous licence CC BY-SA 2.0. Vérifiez les métadonnées du fichier concerné avant
  toute redistribution.
- **Identification de polygones sans nom et polygone de Menaa** : jeu « Divisions administratives »
  de [data-dz](https://www.data-dz.com/datasets/divisions-administratives), source
  [GeoAlgeria](https://geoalgeria.com) (Yasser's studio). Licence mixte : compilation des noms et codes
  sous MIT ; polygones de communes sous [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/),
  © contributeurs OpenStreetMap, attribution requise. Les 31 rattachements de
  `reference_data/commune_overrides.csv` ajoutés en décembre 2026 ont été identifiés par recouvrement
  spatial (> 98 %) avec ces limites ; le polygone de Menaa (`data-dz-0506`, absent du fond geoBoundaries)
  en provient directement.
- **Équipements** (hôpitaux, écoles, mosquées…) : © contributeurs
  [OpenStreetMap](https://www.openstreetmap.org/copyright), licence
  [ODbL](https://opendatacommons.org/licenses/odbl/). Attribution requise, et partage à l'identique :
  si vous redistribuez publiquement une base dérivée de ces données, elle doit rester sous ODbL.
- **Fond de carte** : plan, relief et imagerie © Esri (HERE, Garmin, Maxar, Earthstar Geographics) ;
  ombrage du relief : Mapzen / AWS Terrain Tiles. Ces tuiles restent soumises aux conditions
  d'utilisation de leurs fournisseurs ; pour un déploiement à fort trafic, prévoir un fournisseur
  dédié (clé API).
- **Ressources tierces chargées par le navigateur** (code et polices, hors données) :
  - extension d'affichage du texte de droite à gauche
    [`@mapbox/mapbox-gl-rtl-text` 0.4.0](https://github.com/mapbox/mapbox-gl-rtl-text) (© Mapbox, licence BSD-2-Clause),
    chargée à la demande depuis le CDN unpkg
    (`https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.4.0/dist/mapbox-gl-rtl-text.js`) : sans elle, les noms de
    wilayas en arabe s'afficheraient avec des lettres non liées et dans le mauvais ordre. Si le CDN est
    indisponible, la carte reste utilisable, seules les étiquettes arabes sont dégradées ;
  - polices Noto Sans (licence SIL Open Font License 1.1) des étiquettes de la carte, servies par
    [OpenFreeMap](https://openfreemap.org/).

Les données dérivées produites par le pipeline sont fournies à titre informatif, sans garantie
d'exactitude ni d'exhaustivité.

