from __future__ import annotations

import csv
from pathlib import Path

# Demonstrate joining commune prices with the lookup table
# to enrich price data with wilaya and geolocation information.

ROOT = Path(__file__).resolve().parent
LOOKUP_CSV = ROOT / "vis" / "public" / "data" / "commune-lookup.csv"
PRICES_CSV = ROOT / "vis" / "public" / "data" / "commune-prices.csv"
ENRICHED_CSV = ROOT / "vis" / "public" / "data" / "commune-prices-enriched.csv"


def main() -> None:
    # Load lookup table
    lookup = {}
    with LOOKUP_CSV.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            commune_id = row["commune_id"]
            lookup[commune_id] = {
                "commune_name": row["commune_name"],
                "wilaya_code": row["wilaya_code"],
                "wilaya_name": row["wilaya_name"],
                "latitude": row["latitude"],
                "longitude": row["longitude"],
            }
    
    print(f"✓ Loaded {len(lookup)} communes from lookup table")
    
    # Join with price data
    enriched_records = []
    matched = 0
    unmatched = 0
    
    with PRICES_CSV.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            commune_id = row["code"]
            price = row["price"]
            
            if commune_id in lookup:
                matched += 1
                lookup_data = lookup[commune_id]
                enriched_records.append({
                    "commune_id": commune_id,
                    "commune_name": lookup_data["commune_name"],
                    "wilaya_code": lookup_data["wilaya_code"],
                    "wilaya_name": lookup_data["wilaya_name"],
                    "latitude": lookup_data["latitude"],
                    "longitude": lookup_data["longitude"],
                    "price_dzd_per_m2": price,
                })
            else:
                unmatched += 1
                # Still include but with missing geolocation
                enriched_records.append({
                    "commune_id": commune_id,
                    "commune_name": row.get("name", ""),
                    "wilaya_code": "",
                    "wilaya_name": "",
                    "latitude": "",
                    "longitude": "",
                    "price_dzd_per_m2": price,
                })
    
    # Write enriched CSV
    with ENRICHED_CSV.open("w", encoding="utf-8", newline="") as fh:
        fieldnames = [
            "commune_id",
            "commune_name",
            "wilaya_code",
            "wilaya_name",
            "latitude",
            "longitude",
            "price_dzd_per_m2",
        ]
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(enriched_records)
    
    print(f"✓ Wrote {len(enriched_records)} enriched records to {ENRICHED_CSV}")
    print(f"  • {matched} communes matched with geolocation")
    print(f"  • {unmatched} communes without geolocation")


if __name__ == "__main__":
    main()
