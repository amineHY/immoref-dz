#!/usr/bin/env python3
"""
Aggregate all extracted CSV files into a single detailed commune prices file
for the dashboard.
"""
import pandas as pd
import logging
from pathlib import Path
from typing import Dict, List

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
_log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent
OUTPUT_DATA_DIR = ROOT / "output_data"
DASHBOARD_DATA_DIR = (
    ROOT.parent / "immorefalgerie_dashboard" / "public" / "data"
)


def main():
    """Aggregate all CSV files into a single detailed commune prices file."""

    # Collect all CSV files
    csv_files = list(OUTPUT_DATA_DIR.glob("*.csv"))
    _log.info(f"Found {len(csv_files)} CSV files to aggregate")

    all_data = []

    for csv_file in csv_files:
        try:
            df = pd.read_csv(csv_file, encoding="utf-8-sig")
            _log.info(f"Processing {csv_file.name}: {len(df)} rows")

            # Standardize column names (lowercase, replace spaces with underscores)
            df.columns = (
                df.columns.str.lower().str.strip().str.replace(" ", "_")
            )

            # Add source file for tracking
            df["source_file"] = csv_file.stem

            all_data.append(df)

        except Exception as e:
            _log.error(f"Error processing {csv_file.name}: {e}")
            continue

    if not all_data:
        _log.error("No data was successfully loaded!")
        return

    # Combine all dataframes
    _log.info("Combining all data...")
    combined_df = pd.concat(all_data, ignore_index=True)
    _log.info(f"Combined data: {len(combined_df)} total rows")

    # Display column names for debugging
    _log.info(f"Columns in combined data: {list(combined_df.columns)}")

    # Save combined data
    DASHBOARD_DATA_DIR.mkdir(parents=True, exist_ok=True)
    output_file = DASHBOARD_DATA_DIR / "commune_prices_all.csv"
    combined_df.to_csv(output_file, index=False, encoding="utf-8-sig")
    _log.info(f"✅ Saved combined data to {output_file}")

    # Create a summary by unique communes
    _log.info("Creating commune summary...")

    # Try to find commune column (might be named differently)
    commune_col = None
    for col in ["commune", "commune_name", "localite", "location"]:
        if col in combined_df.columns:
            commune_col = col
            break

    if not commune_col:
        _log.warning("Could not find commune column. Available columns:")
        _log.warning(list(combined_df.columns))
        return

    # Find price columns (they might be strings with spaces that need cleaning)
    price_cols = [
        col
        for col in combined_df.columns
        if any(
            keyword in col.lower()
            for keyword in [
                "min",
                "max",
                "zone_residentielle",
                "centre_ville",
                "zone_peripherique",
                "zone_eloignement",
            ]
        )
    ]

    _log.info(f"Found {len(price_cols)} price columns: {price_cols}")

    # Convert price columns to numeric, removing spaces and handling errors
    for col in price_cols:
        combined_df[col] = (
            combined_df[col]
            .astype(str)
            .str.replace(" ", "")
            .str.replace(",", "")
        )
        combined_df[col] = pd.to_numeric(combined_df[col], errors="coerce")

    # Calculate average prices per commune
    if price_cols:
        summary_data = []

        for commune in combined_df[commune_col].unique():
            if pd.isna(commune) or commune == "":
                continue

            commune_data = combined_df[combined_df[commune_col] == commune]

            # Calculate average across all numeric price columns
            all_prices = []
            for col in price_cols:
                values = pd.to_numeric(
                    commune_data[col], errors="coerce"
                ).dropna()
                all_prices.extend(values[values > 0].tolist())

            if all_prices:
                avg_price = sum(all_prices) / len(all_prices)
                summary_data.append(
                    {
                        "commune_name": commune,
                        "price_avg": round(avg_price, 2),
                        "num_records": len(commune_data),
                    }
                )

        if summary_data:
            summary_df = pd.DataFrame(summary_data)
            summary_file = DASHBOARD_DATA_DIR / "commune_prices_simple.csv"
            summary_df.to_csv(summary_file, index=False, encoding="utf-8-sig")
            _log.info(
                f"✅ Saved commune summary to {summary_file}: {len(summary_df)} communes"
            )

    _log.info("✅ Aggregation complete!")


if __name__ == "__main__":
    main()
