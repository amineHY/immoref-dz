"""Géométries : rattachement des communes aux wilayas et jointure prix <-> polygones."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

import pandas as pd
import shapely
from rapidfuzz import fuzz
from shapely.geometry import mapping, shape
from shapely.strtree import STRtree

from .wilayas import slug


@dataclass
class GeoCommune:
    id: str
    name: str
    wilaya_code: str
    geometry: object  # shapely geometry


def load_provinces(path: Path) -> dict[str, object]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return {f["properties"]["id"]: shape(f["geometry"]).buffer(0) for f in data["features"]}


def load_communes(path: Path, provinces: dict[str, object]) -> list[GeoCommune]:
    """Charge les polygones communaux et déduit la wilaya via un point intérieur."""
    data = json.loads(path.read_text(encoding="utf-8"))
    codes = list(provinces)
    tree = STRtree([provinces[c] for c in codes])
    out: list[GeoCommune] = []
    for f in data["features"]:
        geom = shape(f["geometry"]).buffer(0)
        point = geom.representative_point()
        hits = tree.query(point, predicate="within")
        idx = int(hits[0]) if len(hits) else int(tree.nearest(point))
        out.append(GeoCommune(f["properties"]["shapeID"], f["properties"]["shapeName"], codes[idx], geom))
    return out


def _key(name: str) -> str:
    """Clé de comparaison : minuscules sans accents ni espaces."""
    return slug(name).replace(" ", "")


_ARTICLES = {"al", "el", "ash", "ad", "an", "as", "at", "az", "ar", "ed", "es", "ez", "en", "er", "et", "ech", "l"}
_SUBS = (("awlad", "ouled"), ("wadi", "oued"), ("ouad", "oued"), ("kh", "h"), ("gh", "g"), ("sh", "c"), ("ch", "c"),
         ("th", "t"), ("dh", "d"), ("dj", "j"), ("q", "k"), ("g", "k"), ("ph", "f"))


def _skeleton(name: str) -> str:
    """Squelette consonantique pour comparer des translittérations (Ash Shalif ~ Chlef)."""
    tokens = [t for t in slug(name).split() if t not in _ARTICLES]
    s = " ".join(tokens)
    for a, b in _SUBS:
        s = s.replace(a, b)
    s = re.sub(r"[aeiouyhw\s]", "", s)
    return re.sub(r"(.)\1+", r"\1", s)


def _score(a: str, b: str) -> float:
    ka, kb = _key(a), _key(b)
    if ka == kb:
        return 100.0
    return max(fuzz.ratio(ka, kb), fuzz.partial_ratio(ka, kb) * 0.92 if min(len(ka), len(kb)) >= 5 else 0)


def _phonetic_score(a: str, b: str) -> float:
    sa, sb = _skeleton(a), _skeleton(b)
    return fuzz.ratio(sa, sb) if len(sa) >= 2 and len(sb) >= 2 else 0


def match_communes(
    priced: pd.DataFrame,
    geo: list[GeoCommune],
    local_min: float = 78,
    phonetic_min: float = 80,
    global_min: float = 90,
    overrides: dict[tuple[str, str], str] | None = None,
) -> dict[tuple[str, str], str]:
    """(wilaya_code, commune_slug) -> id géométrique. Appariement 1-1, glouton par score.

    0. Corrections manuelles (reference_data/commune_overrides.csv).
    1. Noms proches à l'intérieur de la wilaya (les homonymes existent entre wilayas).
    2. Translittération différente (squelette consonantique), toujours dans la wilaya.
    3. Dernier restant des deux côtés dans une wilaya : apparié d'office.
    4. Tolérance aux erreurs de rattachement spatial près des frontières.
    """
    names = priced.drop_duplicates(["wilaya_code", "commune_slug"])[["wilaya_code", "commune_slug", "commune"]]
    matched: dict[tuple[str, str], str] = dict(overrides or {})
    taken: set[str] = set(matched.values())

    def run(pairs: list[tuple[float, tuple[str, str], str]]) -> None:
        for _, key, gid in sorted(pairs, key=lambda p: -p[0]):
            if key not in matched and gid not in taken:
                matched[key] = gid
                taken.add(gid)

    by_wilaya: dict[str, list[GeoCommune]] = {}
    for g in geo:
        by_wilaya.setdefault(g.wilaya_code, []).append(g)

    def local(scorer, threshold: float) -> None:
        pairs = []
        for r in names.itertuples():
            if (r.wilaya_code, r.commune_slug) in matched:
                continue
            for g in by_wilaya.get(r.wilaya_code, []):
                if g.id not in taken and g.name and (s := scorer(r.commune, g.name)) >= threshold:
                    pairs.append((s, (r.wilaya_code, r.commune_slug), g.id))
        run(pairs)

    local(_score, local_min)
    local(_phonetic_score, phonetic_min)

    for w, geos in by_wilaya.items():
        left_p = [r for r in names[names["wilaya_code"] == w].itertuples() if (w, r.commune_slug) not in matched]
        left_g = [g for g in geos if g.id not in taken]
        if len(left_p) == 1 and len(left_g) == 1:
            matched[(w, left_p[0].commune_slug)] = left_g[0].id
            taken.add(left_g[0].id)

    rest = [r for r in names.itertuples() if (r.wilaya_code, r.commune_slug) not in matched]
    free = [g for g in geo if g.id not in taken and g.name]
    run(
        [
            (s, (r.wilaya_code, r.commune_slug), g.id)
            for r in rest
            for g in free
            if (s := _score(r.commune, g.name)) >= global_min
        ]
    )
    return matched


def to_feature(geometry, properties: dict, tolerance: float) -> dict:
    """Simplifie et réduit la précision (≈10 m) pour alléger le GeoJSON servi au web."""
    g = shapely.set_precision(geometry.simplify(tolerance, preserve_topology=True), 0.0001)
    return {"type": "Feature", "properties": properties, "geometry": mapping(g)}
