from __future__ import annotations

import csv
import json
import unicodedata
from pathlib import Path
from statistics import median
from typing import Dict, List, Optional, Tuple

# Aggregate commune-level price tables into a wilaya-level CSV
# using filled CSVs (zeros in empty numeric cells) located in output_data/filled/.
# Result is written to vis/public/data/wilaya-prices.csv with columns: code,name,price.

ROOT = Path(__file__).resolve().parent
FILLED_DIR = ROOT / "output_data" / "filled"
GEO_PATH = ROOT / "output_data" / "algeria_wilayas.json"
OUT_CSV = ROOT / "vis" / "public" / "data" / "wilaya-prices.csv"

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

# We treat housing-like rows as representatives for the wilaya price signal.
INCLUDE_NATURE_KEYWORDS = ("individuel", "collectif")


def normalize(text: str) -> str:
    """Lowercase, strip accents/punctuation, collapse spaces."""
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.lower()
    for ch in ["-", "_", "'", ".", ","]:
        text = text.replace(ch, " ")
    return " ".join(text.split())


def normalize_code(code: str) -> str:
    """Normalize wilaya code to DZ-XX when possible."""
    if not code:
        return ""
    code_str = str(code).strip()
    if not code_str:
        return ""
    upper = code_str.upper()
    if upper.startswith("DZ-"):
        return upper
    digits = "".join(ch for ch in code_str if ch.isdigit())
    if digits:
        return f"DZ-{int(digits):02d}"
    return upper


def load_wilaya_lookup() -> Dict[str, Tuple[str, str]]:
    with GEO_PATH.open(encoding="utf-8") as fh:
        geo = json.load(fh)
    lookup: Dict[str, Tuple[str, str]] = {}
    for feature in geo.get("features", []):
        props = feature.get("properties", {})
        name = props.get("name")
        code_raw = (
            props.get("id") or feature.get("id") or props.get("city_code")
        )
        code = normalize_code(code_raw)
        if not name or not code:
            continue
        key = normalize(str(name))
        lookup[key] = (code, str(name))
        if key.endswith("s") and key[:-1] not in lookup:
            lookup[key[:-1]] = (code, str(name))

    manual_aliases = {"alger": "algiers"}
    for alias, target in manual_aliases.items():
        if alias not in lookup and target in lookup:
            lookup[alias] = lookup[target]
    return lookup


def find_wilaya_from_filename(
    path: Path, lookup: Dict[str, Tuple[str, str]]
) -> Optional[Tuple[str, str]]:
    stem_norm = normalize(path.stem)
    matches: List[Tuple[int, Tuple[str, str]]] = []
    for key, value in lookup.items():
        if key and key in stem_norm:
            matches.append((len(key), value))
    if not matches:
        return None
    # Prefer the longest match to reduce false positives
    _, best = max(matches, key=lambda item: item[0])
    return best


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


def median_price(csv_path: Path) -> Optional[float]:
    values: List[float] = []
    with csv_path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            nature = row.get("nature_immeuble", "").lower()
            if not nature or not any(
                key in nature for key in INCLUDE_NATURE_KEYWORDS
            ):
                continue
            for col in NUMERIC_COLUMNS:
                value = parse_number(row.get(col, ""))
                if value and value > 0:
                    values.append(value)
    if not values:
        return None
    return median(values)


def write_output(records: List[Tuple[str, str, float]]) -> None:
    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUT_CSV.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["code", "name", "price"])
        for code, name, price in sorted(records, key=lambda r: r[0]):
            writer.writerow([code, name, f"{price:.0f}"])


def main() -> None:
    lookup = load_wilaya_lookup()
    aggregated: Dict[str, List[float]] = {}
    names: Dict[str, str] = {}

    for csv_path in FILLED_DIR.glob("*.csv"):
        match = find_wilaya_from_filename(csv_path, lookup)
        if not match:
            print(f"[warn] No wilaya match for {csv_path.name}")
            continue
        code, display_name = match
        price = median_price(csv_path)
        if price is None:
            print(f"[warn] No numeric values for {csv_path.name}")
            continue
        aggregated.setdefault(code, []).append(price)
        names.setdefault(code, display_name)

    records: List[Tuple[str, str, float]] = []
    for code, values in aggregated.items():
        records.append((code, names.get(code, code), median(values)))

    write_output(records)
    print(f"Wrote {len(records)} wilaya records to {OUT_CSV}")


if __name__ == "__main__":
    main()
