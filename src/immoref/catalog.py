"""Catalogue des natures d'immeubles, catégories et zones des barèmes DGI."""

from __future__ import annotations

# nature -> (libellé, unité, [(type_id, libellé), ...])
NATURES: dict[str, dict] = {
    "individuel": {
        "label": "Logements individuels",
        "unit": "DA/m²",
        "types": [
            ("standing", "Standing"),
            ("ameliore", "Amélioré"),
            ("economique", "Économique"),
            ("precaire", "Précaire"),
        ],
    },
    "collectif": {
        "label": "Collectifs & semi-collectifs",
        "unit": "DA/m²",
        "types": [
            ("standing", "Standing"),
            ("ameliore", "Amélioré"),
            ("economique", "Économique"),
            ("precaire", "Précaire"),
        ],
    },
    "commercial": {
        "label": "Locaux commerciaux & professionnels",
        "unit": "DA/m²",
        "types": [
            ("artere_haute", "Artère hautement commerciale"),
            ("artere_moyenne", "Artère moyennement commerciale"),
            ("artere_faible", "Artère peu commerciale"),
        ],
    },
    "hangar": {
        "label": "Hangars",
        "unit": "DA/m²",
        "types": [("zone_urbaine", "Zone urbaine"), ("zone_rurale", "Zone rurale")],
    },
    "terrain_nu": {
        "label": "Terrains nus",
        "unit": "DA/m²",
        "types": [
            ("pp_2f_avec", "2 façades, avec raccordements"),
            ("pp_1f_avec", "1 façade, avec raccordements"),
            ("pp_2f_sans", "2 façades, sans raccordements"),
            ("pp_1f_sans", "1 façade, sans raccordements"),
            ("indivision", "Dans l'indivision"),
            ("industriel", "Industriel"),
        ],
    },
    "agricole_plaine": {
        "label": "Terrains agricoles – plaine",
        "unit": "DA/ha",
        "types": [
            ("pot_elevee", "Potentialité élevée"),
            ("pot_moyenne", "Potentialité moyenne"),
            ("pot_faible", "Potentialité faible"),
        ],
    },
    "agricole_pente": {
        "label": "Terrains agricoles – pente",
        "unit": "DA/ha",
        "types": [
            ("pot_elevee", "Potentialité élevée"),
            ("pot_moyenne", "Potentialité moyenne"),
            ("pot_faible", "Potentialité faible"),
        ],
    },
}

ZONES: list[tuple[str, str]] = [
    ("centre_ville", "Centre-ville"),
    ("residentielle", "Zone résidentielle"),
    ("peripherique", "Zone périphérique"),
    ("eloignement", "Zone d'éloignement"),
]

# Ordre fixe des 8 valeurs d'une série : zone × (min, max).
VALUE_COLS = [f"{z}_{b}" for z, _ in ZONES for b in ("min", "max")]


def series_keys() -> list[str]:
    return [f"{n}.{t}" for n, spec in NATURES.items() for t, _ in spec["types"]]
