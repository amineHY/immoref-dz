# Contribuer à ImmoRef DZ

Bienvenue, et merci de l'intérêt porté au projet ! ImmoRef DZ rend explorables, wilaya par wilaya et
commune par commune, les valeurs de référence immobilières publiées par la Direction Générale des
Impôts (DGI) en Algérie. Toute contribution qui rend la carte plus juste, plus claire ou plus
accessible est la bienvenue, quelle que soit sa taille : une commune rattachée à son polygone ou une
traduction corrigée comptent autant qu'une fonctionnalité.

## Contributions particulièrement utiles

- **Corrections de barèmes ou de communes** : une valeur qui ne correspond pas au PDF DGI d'origine,
  une commune mal nommée, manquante ou rattachée à la mauvaise wilaya.
- **Rattachements de polygones** : environ 3 % des communes chiffrées ne sont pas encore rattachées à
  un polygone de la carte ; chacune peut être corrigée par une ligne dans
  `reference_data/commune_overrides.csv` (voir plus bas).
- **Nouveaux barèmes** : une nouvelle période de référence publiée par la DGI, ou le PDF à jour d'une
  wilaya encore sur un ancien barème.
- **Traductions FR / EN / AR** : interface, textes d'aide et libellés ; l'arabe en particulier mérite
  une relecture par des locuteurs natifs.
- **Accessibilité et expérience mobile** : navigation au clavier, lecteurs d'écran, cibles tactiles,
  lisibilité des étiquettes sur petit écran.
- **Bugs et idées** : même sans code, ouvrir une issue décrivant le problème (avec, si possible, une
  capture et le lien de la vue concernée) est déjà une contribution.

## Comment proposer une contribution

1. **Ouvrez d'abord une issue** pour décrire le problème ou l'idée, sauf pour les corrections
   évidentes et localisées (coquille, rattachement d'une commune) qui peuvent aller directement en
   pull request. Cela évite de travailler sur quelque chose déjà en cours.
2. **Forkez le dépôt**, créez une branche au nom explicite (`fix/rattachement-commune-x`,
   `feat/traduction-ar-…`), et faites vos changements.
3. **Lancez les tests** : `make test` (pipeline Python + typage et tests web) doit rester vert.
   Ajoutez un test avec chaque correction de comportement. Pour les changements d'interface,
   `make e2e` lance les parcours de bout en bout dans Chromium.
4. **Ouvrez la pull request** en expliquant ce qui change, pourquoi, et — pour toute donnée — d'où
   elle vient (voir « Licence des contributions »).

Prérequis et commandes de démarrage : voir « Démarrage rapide » dans le [README](README.md).

## Repères pratiques

- **Rattacher une commune à son polygone** : ajoutez une ligne `wilaya_code,commune,geo_id` dans
  `reference_data/commune_overrides.csv`, puis relancez `make build` et vérifiez le rapport qualité
  (`data/processed/quality.json`).
- **Nouvelle période / nouveau PDF DGI** : déposez le PDF dans `dgi_pdfs/` (nom contenant
  « wilaya de … »), puis `make data`. Indiquez dans la pull request la wilaya, la période couverte et
  où le document a été obtenu.
- **Ne modifiez pas à la main les données générées** (`data/processed/`, `web/public/data/`) :
  corrigez la source (PDF, `reference_data/`, pipeline) et régénérez.
- **Interface** : l'application est en français par défaut, avec l'anglais et l'arabe (RTL). Toute
  nouvelle chaîne visible doit être ajoutée dans les trois langues (`web/src/lib/i18n.ts`), ou
  signalée comme à traduire dans la pull request.

## Licence des contributions

Le code et la documentation de ce dépôt sont publiés sous licence MIT (voir [`LICENSE`](LICENSE)).
En contribuant, vous acceptez que votre contribution au code ou à la documentation soit publiée sous
cette même licence MIT (*inbound = outbound*) : pas de formalité supplémentaire, pas de cession de
droits au-delà de la licence.

Pour les **données**, la licence MIT ne s'applique pas : chaque source garde son propre régime
(barèmes DGI cités comme source, équipements OpenStreetMap sous ODbL, limites geoBoundaries avec
attribution — le détail est dans « Sources et licence » du [README](README.md)). Ne déposez donc que
des données que vous avez le droit de partager, et **citez toujours leur source** dans la pull request
(origine, date, licence ou conditions d'utilisation). En cas de doute sur le droit de redistribuer
une donnée, ouvrez une issue avant de l'ajouter.

Merci encore — et n'hésitez pas à poser des questions dans les issues, même débutantes.
