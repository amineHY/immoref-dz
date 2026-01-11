from __future__ import annotations

import csv
import json
import unicodedata
from pathlib import Path
from statistics import median
from typing import Dict, List, Optional, Set, Tuple

# Aggregate commune-level price tables into a commune CSV keyed by GeoJSON shapeID.
# Reads filled CSVs from output_data/filled/ (zeros in empty numeric cells).
# Writes vis/public/data/commune-prices.csv with columns: code,name,price.

ROOT = Path(__file__).resolve().parent
FILLED_DIR = ROOT / "output_data" / "filled"
GEO_PATH = ROOT / "vis" / "public" / "algeria-communes.geojson"
OUT_CSV = ROOT / "vis" / "public" / "data" / "commune-prices.csv"

NUMERIC_COLUMNS = [
    "zone_residentielle_min",
    "zone_residentielle_max",
    "centre_ville_min",
    "centre_ville_max",
    "zone_peripherique_min",
    "zone_peripherique_max",
    "zone_eloignement_min",
    "zone_eloignement_max",
]

# Focus on housing-like categories to avoid skew from agricultural/industrial rows.
INCLUDE_NATURE_KEYWORDS = ("individuel", "collectif")


def normalize(text: str) -> str:
    """Lowercase, strip accents/punctuation, collapse whitespace."""
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.lower()
    for ch in ["-", "_", "'", ".", ","]:
        text = text.replace(ch, " ")
    return " ".join(text.split())


def parse_number(raw: str) -> Optional[float]:
    if raw is None:
        return None
    raw = str(raw).strip()
    if not raw:
        return None
    raw = raw.replace(" ", "")
    try:
        value = float(raw)
    except ValueError:
        return None
    return value


def load_commune_lookup() -> Dict[str, Tuple[str, str]]:
    with GEO_PATH.open(encoding="utf-8") as fh:
        geo = json.load(fh)

    lookup: Dict[str, Tuple[str, str]] = {}
    for feature in geo.get("features", []):
        props = feature.get("properties", {})
        name = props.get("shapeName") or props.get("name")
        if not name:
            continue
        code_raw = (
            props.get("shapeID") or feature.get("id") or props.get("shapeISO")
        )
        code = str(code_raw).strip() if code_raw is not None else ""
        key = normalize(str(name))
        lookup[key] = (code or key, str(name))
    return lookup


def collect_values(row: Dict[str, str]) -> List[float]:
    nature = row.get("nature_immeuble", "").lower()
    if not nature or not any(key in nature for key in INCLUDE_NATURE_KEYWORDS):
        return []

    values: List[float] = []
    for col in NUMERIC_COLUMNS:
        value = parse_number(row.get(col, ""))
        if value and value > 0:
            values.append(value)
    return values


def write_output(records: List[Tuple[str, str, float]]) -> None:
    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUT_CSV.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["code", "name", "price"])
        for code, name, price in sorted(records, key=lambda r: r[1]):
            writer.writerow([code, name, f"{price:.0f}"])


def main() -> None:
    lookup = load_commune_lookup()
    aggregated: Dict[str, List[float]] = {}
    names: Dict[str, str] = {}
    missing: Set[str] = set()

    for csv_path in FILLED_DIR.glob("*.csv"):
        with csv_path.open(encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                commune_raw = (row.get("commune") or "").strip()
                if not commune_raw:
                    continue
                commune_norm = normalize(commune_raw)
                if commune_norm in {"", "unknown"}:
                    continue

                values = collect_values(row)
                if not values:
                    continue

                match = lookup.get(commune_norm)
                if not match:
                    missing.add(commune_raw)
                    continue

                code, display_name = match
                aggregated.setdefault(code, []).extend(values)
                names.setdefault(code, display_name)

    records: List[Tuple[str, str, float]] = []
    for code, values in aggregated.items():
        records.append((code, names.get(code, code), median(values)))

    write_output(records)
    print(f"Wrote {len(records)} commune records to {OUT_CSV}")
    if missing:
        preview = ", ".join(sorted(missing)[:10])
        suffix = "..." if len(missing) > 10 else ""
        print(
            f"[warn] {len(missing)} commune names did not match GeoJSON: {preview}{suffix}"
        )


if __name__ == "__main__":
    main()
