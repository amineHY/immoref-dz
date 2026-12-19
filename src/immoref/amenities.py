"""Équipements (santé, écoles, universités, mosquées) issus d'OpenStreetMap via Overpass.

Un territoire sans aucun équipement recensé (désert, relief) est probablement inhabité :
la couche sert de repère visuel sur la carte et de statistique par commune / wilaya.
Données © contributeurs OpenStreetMap, licence ODbL.
"""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

import shapely
from shapely.strtree import STRtree

from .geo import GeoCommune
from .paths import INTERIM_DIR

log = logging.getLogger("immoref")

ENDPOINTS = (
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
)
USER_AGENT = "immoref-dz/0.2 (open-source, https://github.com/amineHY/immorefalgerie)"

# clé de catégorie -> filtre Overpass
KINDS: dict[str, str] = {
    "sante": 'nwr["amenity"~"^(hospital|clinic)$"]',
    "ecole": 'nwr["amenity"="school"]',
    "universite": 'nwr["amenity"~"^(university|college)$"]',
    "mosquee": 'nwr["amenity"="place_of_worship"]["religion"="muslim"]',
}
NAMED = {"sante", "universite"}  # les noms alourdissent le fichier : gardés là où ils servent
MAX_NAME = 60


def build_query(kind: str) -> str:
    return f'[out:json][timeout:180];area["ISO3166-1"="DZ"]->.a;({KINDS[kind]}(area.a););out center tags;'


def _post(url: str, query: str, timeout: int = 200) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode()
    req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_elements(kind: str, post=_post, endpoints=ENDPOINTS, attempts: int = 6, wait: float = 10.0) -> list[dict]:
    """Interroge Overpass en basculant entre miroirs avec un délai croissant (le service sature souvent)."""
    query = build_query(kind)
    last: Exception | None = None
    for i in range(attempts):
        url = endpoints[i % len(endpoints)]
        try:
            return post(url, query)["elements"]
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, OSError) as exc:
            last = exc
            delay = wait * (i + 1)
            log.warning("Overpass %s (%s) : %s — nouvel essai dans %.0f s", kind, url, exc, delay)
            time.sleep(delay)
    raise RuntimeError(f"Overpass indisponible pour « {kind} »") from last


def elements_to_points(kind: str, elements: list[dict]) -> list[tuple[float, float, str]]:
    """(lon, lat, nom) pour chaque élément ; centre pour les polygones. Doublons exacts retirés."""
    seen: set[tuple[float, float]] = set()
    out: list[tuple[float, float, str]] = []
    for e in elements:
        lon = e.get("lon", (e.get("center") or {}).get("lon"))
        lat = e.get("lat", (e.get("center") or {}).get("lat"))
        if lon is None or lat is None:
            continue
        key = (round(lon, 4), round(lat, 4))
        if key in seen:
            continue
        seen.add(key)
        tags = e.get("tags") or {}
        name = (tags.get("name:fr") or tags.get("name") or tags.get("name:ar") or "").strip()[:MAX_NAME]
        out.append((key[0], key[1], name if kind in NAMED else ""))
    return out


def assign(points: list[tuple[float, float, str]], polygons: list) -> list[int]:
    """Indice du polygone contenant chaque point (-1 si aucun)."""
    if not points or not polygons:
        return [-1] * len(points)
    tree = STRtree(polygons)
    pts = shapely.points([(p[0], p[1]) for p in points])
    pt_idx, poly_idx = tree.query(pts, predicate="within")
    res = [-1] * len(points)
    for p, g in zip(pt_idx.tolist(), poly_idx.tolist()):
        if res[p] < 0:
            res[p] = g
    return res


def _bump(table: dict, key: str, kind: str) -> None:
    row = table.setdefault(key, {})
    row[kind] = row.get(kind, 0) + 1


def compute(
    points_by_kind: dict[str, list[tuple[float, float, str]]],
    communes: list[GeoCommune],
    provinces: dict[str, object],
) -> tuple[dict, dict]:
    """GeoJSON compact des points + statistiques par commune, par wilaya et nationales."""
    codes = list(provinces)
    commune_polys = [c.geometry for c in communes]
    province_polys = [provinces[c] for c in codes]
    features: list[dict] = []
    by_commune: dict[str, dict[str, int]] = {}
    by_wilaya: dict[str, dict[str, int]] = {}
    total: dict[str, int] = {}
    for kind, pts in points_by_kind.items():
        ci = assign(pts, commune_polys)
        wi = assign(pts, province_polys)
        for (lon, lat, name), c, w in zip(pts, ci, wi):
            props: dict = {"k": kind}
            if name:
                props["n"] = name
            if c < 0 and w < 0:  # hors d'Algérie (zone frontalière)
                continue
            features.append({"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": [lon, lat]}})
            total[kind] = total.get(kind, 0) + 1
            if c >= 0:
                _bump(by_commune, communes[c].id, kind)
            if w >= 0:
                _bump(by_wilaya, codes[w], kind)
    stats = {"generated": date.today().isoformat(), "total": total, "wilayas": by_wilaya, "communes": by_commune}
    return {"type": "FeatureCollection", "features": features}, stats


def fetch_all(cache_dir: Path = INTERIM_DIR, refresh: bool = False, post=_post) -> dict[str, list[tuple[float, float, str]]]:
    """Récupère chaque catégorie (cache disque pour ne pas re-solliciter Overpass inutilement)."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, list[tuple[float, float, str]]] = {}
    for kind in KINDS:
        cache = cache_dir / f"amenities_{kind}.json"
        if cache.exists() and not refresh:
            elements = json.loads(cache.read_text(encoding="utf-8"))
        else:
            elements = fetch_elements(kind, post=post)
            cache.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
        out[kind] = elements_to_points(kind, elements)
        log.info("%s : %d équipements", kind, len(out[kind]))
    return out


FILES = ("amenities.geojson", "amenities_stats.json")


def _dump(path: Path, obj: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_outputs(geojson: dict, stats: dict, processed_dir: Path, web_dir: Path) -> None:
    for d in (processed_dir, web_dir):
        _dump(d / FILES[0], geojson)
        _dump(d / FILES[1], stats)


def sync_to_web(processed_dir: Path, web_dir: Path) -> bool:
    """Recopie les équipements déjà récupérés vers le site (sans réseau). False s'ils n'existent pas encore."""
    if not all((processed_dir / f).exists() for f in FILES):
        return False
    web_dir.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        (web_dir / f).write_bytes((processed_dir / f).read_bytes())
    return True
