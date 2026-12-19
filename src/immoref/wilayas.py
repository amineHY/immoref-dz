"""Référentiel des wilayas et détection de la wilaya d'un PDF DGI."""

from __future__ import annotations

import html
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

import pandas as pd

from .paths import REFERENCE_DIR

# Variantes d'orthographe observées dans les PDF / noms de fichiers.
ALIASES: dict[str, str] = {
    "in saleh": "DZ-53",
    "in salah": "DZ-53",
    "el meghaier": "DZ-57",
    "el meghair": "DZ-57",
    "elmeghaier": "DZ-57",
    "el meniaa": "DZ-58",
    "el menia": "DZ-58",
    "b b mokhtar": "DZ-50",
    "b b a": "DZ-34",
    "telemcen": "DZ-13",
    "tamenghasset": "DZ-11",
    "souk ahras": "DZ-41",
    "msila": "DZ-28",
    "ain temouchent": "DZ-46",
    "ain defla": "DZ-44",
}


def slug(text: object) -> str:
    """Minuscules, sans accents ni ponctuation, espaces normalisés."""
    s = html.unescape(str(text or ""))
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9]+", " ", s.lower())
    return s.strip()


@lru_cache(maxsize=1)
def load_wilayas(path: Path | None = None) -> pd.DataFrame:
    df = pd.read_csv(path or REFERENCE_DIR / "wilayas.csv", dtype=str)
    df["slug"] = df["name"].map(slug)
    return df


@lru_cache(maxsize=1)
def _lookup() -> list[tuple[str, str]]:
    pairs = {w.slug: w.code for w in load_wilayas().itertuples()}
    pairs.update(ALIASES)
    # Les clés longues d'abord : « ouled djellal » avant « djelfa », etc.
    return sorted(pairs.items(), key=lambda kv: -len(kv[0]))


def match_wilaya(text: str) -> str | None:
    """Retourne le code wilaya dont le nom apparaît (mot entier) dans `text`."""
    s = f" {slug(text)} "
    for key, code in _lookup():
        if f" {key} " in s:
            return code
    return None


def detect_wilaya(cover_text: str, filename: str) -> str | None:
    """Wilaya d'un PDF : page de garde (« Wilaya de X ») puis nom du fichier."""
    m = re.search(r"wilaya\s+(?:de\s+|d['’]\s*)?(.+)", cover_text, re.IGNORECASE)
    if m:
        code = match_wilaya(m.group(1).splitlines()[0])
        if code:
            return code
    return match_wilaya(Path(filename).stem)
