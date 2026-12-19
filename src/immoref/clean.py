"""Normalisation des lignes brutes : natures, catégories, nombres, période."""

from __future__ import annotations

import re

import numpy as np
import pandas as pd

from .catalog import NATURES, VALUE_COLS
from .wilayas import slug

_PERIOD_RE = re.compile(r"(20\d{2})\s*[-–]\s*(20\d{2})")


def classify_nature(text: object) -> str | None:
    s = slug(text)
    if "individuel" in s:
        return "individuel"
    if "collectif" in s:
        return "collectif"
    if "hangar" in s:
        return "hangar"
    if "agricole" in s:
        if "pente" in s:
            return "agricole_pente"
        if "plaine" in s:
            return "agricole_plaine"
        return None
    if "terrain" in s:
        return "terrain_nu"
    if re.search(r"local|commerci|profession|profesion", s):
        return "commercial"
    return None


def classify_type(text: object) -> str | None:
    s = slug(text)
    if not s:
        return None
    if "precaire" in s:
        return "precaire"
    for key in ("standing", "ameliore", "economique"):
        if key in s:
            return key
    if "hautement" in s or "principale" in s:
        return "artere_haute"
    if "moyennement" in s or "secondaire" in s:
        return "artere_moyenne"
    if "peu commerciale" in s:
        return "artere_faible"
    if "indivision" in s:
        return "indivision"
    if "industriel" in s:
        return "industriel"
    if "urbaine" in s:
        return "zone_urbaine"
    if "rurale" in s:
        return "zone_rurale"
    if "propriete" in s:
        facades = "1f" if re.search(r"\b(01|une|1)\b", s) else "2f"
        return f"pp_{facades}_{'sans' if 'sans' in s else 'avec'}"
    if "tentialite" in s:
        for k, v in (("elevee", "pot_elevee"), ("moyenne", "pot_moyenne"), ("faible", "pot_faible")):
            if k in s:
                return v
    return None


def parse_number(value: object) -> float:
    """« 1 058 », « 7 000 000 » -> float ; vide, illisible ou nul (non applicable) -> NaN."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return np.nan
    s = re.sub(r"[\s\u00a0\u202f]", "", str(value)).replace(",", ".")
    if not re.fullmatch(r"\d+(\.\d+)?", s) or float(s) == 0:
        return np.nan
    return float(s)


def clean_commune_name(name: object) -> str:
    n = re.sub(r"^\s*commune\s+(de|d['’])?\s*", "", str(name), flags=re.IGNORECASE)
    n = " ".join(n.replace("’", "'").strip(" :-.").split())
    return re.sub(r"(?<![\w'])\w+", lambda m: m.group(0)[:1].upper() + m.group(0)[1:].lower(), n)


def period_of(source_file: str) -> str:
    m = _PERIOD_RE.search(source_file)
    return f"{m.group(1)}-{m.group(2)}" if m else "2025-2026"


def clean(raw: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Retourne (lignes propres, stats qualité)."""
    df = raw.copy()
    df["commune"] = df["commune"].map(clean_commune_name)
    df["commune_slug"] = df["commune"].map(slug)

    # La nature est portée par des cellules fusionnées, parfois coupées sur 2 lignes :
    # on classifie chaque fragment puis on propage la dernière nature reconnue.
    df["nature_id"] = df["nature"].map(classify_nature)
    df["nature_id"] = df.groupby(["wilaya_code", "commune_slug"], sort=False)["nature_id"].ffill()
    df["type_id"] = df["type"].map(classify_type)

    valid_pairs = {(n, t) for n, spec in NATURES.items() for t, _ in spec["types"]}
    ok = [(n, t) in valid_pairs for n, t in zip(df["nature_id"], df["type_id"])]
    stats = {"rows_raw": int(len(df)), "rows_unclassified": int(len(df) - sum(ok))}
    df = df[ok].copy()

    for col in VALUE_COLS:
        df[col] = df[col].map(parse_number)

    # Une fourchette incohérente (min > max) est une erreur de lecture : on l'écarte.
    for zone in {c.rsplit("_", 1)[0] for c in VALUE_COLS}:
        lo, hi = df[f"{zone}_min"], df[f"{zone}_max"]
        bad = lo.notna() & hi.notna() & (lo > hi)
        stats[f"inverted_{zone}"] = int(bad.sum())
        df.loc[bad, [f"{zone}_min", f"{zone}_max"]] = np.nan

    df["n_values"] = df[VALUE_COLS].notna().sum(axis=1)
    df = df.sort_values("n_values").drop_duplicates(
        ["wilaya_code", "commune_slug", "nature_id", "type_id"], keep="last"
    )
    stats["rows_clean"] = int(len(df))
    stats["rows_without_price"] = int((df["n_values"] == 0).sum())
    df["period"] = df["source_file"].map(period_of)
    df = df.sort_values(["wilaya_code", "commune_slug", "nature_id", "type_id"]).reset_index(drop=True)
    return df, stats
