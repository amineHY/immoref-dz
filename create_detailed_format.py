#!/usr/bin/env python3
"""
Create detailed commune prices format for the dashboard.
"""
import pandas as pd
import logging
from pathlib import Path

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
_log = logging.getLogger(__name__)


def main():
    # Read the combined data
    input_file = Path(
        "../immorefalgerie_dashboard/public/data/commune_prices_all.csv"
    )
    output_file = Path(
        "../immorefalgerie_dashboard/public/data/commune_prices_detailed.csv"
    )

    _log.info(f"Reading {input_file}")
    df = pd.read_csv(input_file)

    # Convert price columns to numeric
    price_cols = [
        "zone_residentielle_min",
        "zone_residentielle_max",
        "centre_ville_min",
        "centre_ville_max",
        "zone_peripherique_min",
        "zone_peripherique_max",
        "zone_eloignement_min",
        "zone_eloignement_max",
    ]

    for col in price_cols:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Calculate average prices for each zone
    df["price_zone_residentielle"] = df[
        ["zone_residentielle_min", "zone_residentielle_max"]
    ].mean(axis=1)
    df["price_centre_ville"] = df[
        ["centre_ville_min", "centre_ville_max"]
    ].mean(axis=1)
    df["price_zone_peripherique"] = df[
        ["zone_peripherique_min", "zone_peripherique_max"]
    ].mean(axis=1)
    df["price_zone_eloignement"] = df[
        ["zone_eloignement_min", "zone_eloignement_max"]
    ].mean(axis=1)

    # Calculate overall average (only from non-zero values)
    price_zone_cols = [
        "price_zone_residentielle",
        "price_centre_ville",
        "price_zone_peripherique",
        "price_zone_eloignement",
    ]

    def calculate_avg_price(row):
        prices = [
            row[col]
            for col in price_zone_cols
            if pd.notna(row[col]) and row[col] > 0
        ]
        return sum(prices) / len(prices) if prices else 0

    df["price_avg"] = df.apply(calculate_avg_price, axis=1)

    # Add commune_id and wilaya_code (we'll need to join with communes.csv for proper IDs)
    communes_file = Path(
        "../immorefalgerie_dashboard/public/data/communes.csv"
    )

    if communes_file.exists():
        _log.info(f"Reading {communes_file} for commune IDs")
        communes_df = pd.read_csv(communes_file)

        # Remove duplicates, keeping the first occurrence
        communes_df = communes_df.drop_duplicates(
            subset=["name"], keep="first"
        )

        # Create a mapping from commune name to ID and wilaya
        commune_map = communes_df.set_index("name")[
            ["id", "wilaya_code"]
        ].to_dict("index")

        df["commune_id"] = df["commune"].map(
            lambda x: commune_map.get(x, {}).get("id", "unknown")
        )
        df["wilaya_code"] = df["commune"].map(
            lambda x: commune_map.get(x, {}).get("wilaya_code", "DZ-00")
        )
    else:
        _log.warning(f"Communes file not found: {communes_file}")
        df["commune_id"] = "unknown"
        df["wilaya_code"] = "DZ-00"

    df["commune_name"] = df["commune"]

    # Reorder columns to match expected format
    output_cols = [
        "commune_id",
        "wilaya_code",
        "commune_name",
        "nature_immeuble",
        "type_immeuble",
        "zone_residentielle_min",
        "zone_residentielle_max",
        "centre_ville_min",
        "centre_ville_max",
        "zone_peripherique_min",
        "zone_peripherique_max",
        "zone_eloignement_min",
        "zone_eloignement_max",
        "price_avg",
        "price_zone_residentielle",
        "price_centre_ville",
        "price_zone_peripherique",
        "price_zone_eloignement",
    ]

    df_output = df[output_cols].copy()

    # Remove rows with all zeros in price columns
    df_output = df_output[df_output["price_avg"] > 0]

    _log.info(f"Final dataset: {len(df_output)} rows with valid prices")
    _log.info(f"Unique communes: {df_output['commune_name'].nunique()}")
    _log.info(
        f"Price range: {df_output['price_avg'].min():.0f} - {df_output['price_avg'].max():.0f} DZD/m²"
    )

    # Save
    df_output.to_csv(output_file, index=False)
    _log.info(f"✅ Saved detailed format to {output_file}")


if __name__ == "__main__":
    main()
