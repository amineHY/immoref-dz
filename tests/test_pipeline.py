import pandas as pd
import pytest

from immoref.clean import classify_nature, classify_type, clean, clean_commune_name, parse_number
from immoref.geo import GeoCommune, _skeleton, match_communes
from immoref.wilayas import detect_wilaya, match_wilaya


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Collectifs et Semi-\ncollectifs(*)", "collectif"),
        ("Individuelle(*)", "individuel"),
        ("Professionnels (*)", "commercial"),
        ("Terrain nus(*)", "terrain_nu"),
        ("Terrains agricoles en pente (prix à l'hectare)", "agricole_pente"),
        ("Hangars", "hangar"),
        ("NOUVELLE VILLE", None),
    ],
)
def test_classify_nature(text, expected):
    assert classify_nature(text) == expected


@pytest.mark.parametrize(
    "text,expected",
    [
        ("précaire", "precaire"),
        ("Situé en zone rurale", "zone_rurale"),
        ("Pleine propriété deux (02) façades sans raccordements", "pp_2f_sans"),
        ("pleine propriété 01 façades avec raccordement", "pp_1f_avec"),
        ("Terrain dans l'indivision", "indivision"),
        ("P otentialité moyenne", "pot_moyenne"),
        ("Artère hautement commerciale", "artere_haute"),
        ("²", None),
    ],
)
def test_classify_type(text, expected):
    assert classify_type(text) == expected


def test_parse_number():
    assert parse_number("7 000 000") == 7_000_000
    assert parse_number("1\u00a0058") == 1058
    assert pd.isna(parse_number("#VALEUR!")) and pd.isna(parse_number("")) and pd.isna(parse_number(None))


def test_clean_commune_name():
    assert clean_commune_name("Commune de Sétif") == "Sétif"
    assert clean_commune_name(": EL MALAH") == "El Malah"
    assert clean_commune_name("sidi ayad") == "Sidi Ayad"
    assert clean_commune_name("BENI-HAOUA") == "Beni-Haoua"
    assert clean_commune_name("M'cisna") == "M'cisna"


def test_detect_wilaya_cover_then_filename():
    assert detect_wilaya("Période biennale\nWilaya de Sétif", "x.pdf") == "DZ-19"
    assert detect_wilaya("Wilaya d'Ouled Djellal", "x.pdf") == "DZ-51"
    assert detect_wilaya("rien", "WILAYA DE IN SALEH.. FTR.pdf") == "DZ-53"
    assert match_wilaya("Djelfa") == "DZ-17"


def test_skeleton_handles_transliteration():
    assert _skeleton("Chlef") == _skeleton("Ash Shalif")
    assert _skeleton("Ouled Abbas") == _skeleton("Awlad Abbas")


def _raw(commune, nature, typ, value="100 000"):
    row = dict(wilaya_code="DZ-19", source_file="W 2025-2026.pdf", page=1, commune=commune, nature=nature, type=typ)
    row.update({f"{z}_{b}": value if b == "min" else "115 000" for z in ("residentielle", "centre_ville", "peripherique", "eloignement") for b in ("min", "max")})
    return row


def test_clean_propagates_nature_and_drops_inverted_ranges():
    raw = pd.DataFrame(
        [
            _raw("Commune de Sétif", "Individuels (*)", "Standing"),
            _raw("Commune de Sétif", "Collectifs et Semi-", "Standing"),
            _raw("Commune de Sétif", "Collectifs (*)", "Précaire", value="200 000"),  # min > max
        ]
    )
    df, stats = clean(raw)
    assert sorted(zip(df.nature_id, df.type_id)) == [("collectif", "precaire"), ("collectif", "standing"), ("individuel", "standing")]
    assert stats["inverted_centre_ville"] == 1
    assert df[df.type_id == "precaire"]["centre_ville_min"].isna().all()
    assert (df["period"] == "2025-2026").all()


def test_match_communes_is_scoped_to_wilaya_and_one_to_one():
    geo = [
        GeoCommune("g1", "Ain Azel", "DZ-19", None),
        GeoCommune("g2", "Ain Azel", "DZ-05", None),
        GeoCommune("g3", "Ash Shalif", "DZ-02", None),
    ]
    priced = pd.DataFrame(
        {
            "wilaya_code": ["DZ-19", "DZ-05", "DZ-02"],
            "commune": ["Aïn Azel", "Ain Azel", "Chlef"],
            "commune_slug": ["ain azel", "ain azel", "chlef"],
        }
    )
    m = match_communes(priced, geo)
    assert m == {("DZ-19", "ain azel"): "g1", ("DZ-05", "ain azel"): "g2", ("DZ-02", "chlef"): "g3"}
