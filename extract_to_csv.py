import os
import argparse
import json
import logging
import time
from pathlib import Path
import pandas as pd
from docling.document_converter import DocumentConverter
from docling_core.types.doc.document import DoclingDocument

# Configure logging
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
_log = logging.getLogger(__name__)


def extract_tables_from_converted_doc(doc):
    """
    Direct Grid Reconstruction phase:
    Reconstructs the table grid manually from raw cell indices to avoid data loss.
    """
    all_dfs = []
    _log.info(
        f"Extracting tables via Grid Reconstruction... Found {len(doc.tables)} tables."
    )

    for i, table in enumerate(doc.tables):
        data = table.data
        if not data or not data.table_cells:
            continue

        # 1. Initialize empty 2D grid
        num_rows = data.num_rows
        num_cols = data.num_cols
        grid = [["" for _ in range(num_cols)] for _ in range(num_rows)]

        # 2. Populate grid from cells
        for cell in data.table_cells:
            r = cell.start_row_offset_idx
            c = cell.start_col_offset_idx
            # Handle row/col spans if necessary (filling same value)
            for row_idx in range(
                cell.start_row_offset_idx, cell.end_row_offset_idx
            ):
                for col_idx in range(
                    cell.start_col_offset_idx, cell.end_col_offset_idx
                ):
                    if row_idx < num_rows and col_idx < num_cols:
                        grid[row_idx][col_idx] = cell.text

        # Convert to DataFrame for easier manipulation
        df = pd.DataFrame(grid)

        if df.empty or len(df.columns) < 2:
            continue

        # 3. Identify Commune name (from Row 0, Col 1 if possible)
        commune_name = "Unknown"
        header_val_c0 = str(df.iloc[0, 0]).lower()
        if "commune de" in header_val_c0:
            commune_name = str(df.iloc[0, 1]).strip()

        if commune_name.lower() in ["unknown", ""]:
            # Fallback: check if any cell contains "Commune de"
            for r_idx in range(min(5, num_rows)):
                for c_idx in range(num_cols):
                    cell_text = str(df.iloc[r_idx, c_idx])
                    if (
                        "commune de" in cell_text.lower()
                        and c_idx + 1 < num_cols
                    ):
                        commune_name = str(df.iloc[r_idx, c_idx + 1]).strip()
                        break
                if commune_name != "Unknown":
                    break

        # 4. Filter and Format Rows
        # Map columns to target schema based on standard DGI layout
        # Col 0: Nature, Col 1: Type, Col 2-3: Res, Col 4-5: Centre, Col 6-7: Peri, Col 8-9: Eloign
        mapping = {
            0: "nature_immeuble",
            1: "type_immeuble",
            2: "zone_residentielle_min",
            3: "zone_residentielle_max",
            4: "centre_ville_min",
            5: "centre_ville_max",
            6: "zone_peripherique_min",
            7: "zone_peripherique_max",
            8: "zone_eloignement_min",
            9: "zone_eloignement_max",
        }

        # Rename columns that exist
        current_cols = df.columns.tolist()
        new_cols = []
        for c in current_cols:
            new_cols.append(mapping.get(c, f"extra_col_{c}"))
        df.columns = new_cols

        # Forward fill "nature_immeuble" to handle spanned cells
        if "nature_immeuble" in df.columns:
            df["nature_immeuble"] = (
                df["nature_immeuble"].replace("", None).ffill()
            )

        df["commune"] = commune_name

        # Filter for rows that have valid property types
        if "type_immeuble" in df.columns:
            target_keywords = [
                "Standing",
                "Amélioré",
                "Economique",
                "Précaire",
                "Artère",
                "urbaine",
                "rurale",
                "Pleine",
                "indivision",
                "Industriel",
                "Potentialité",
            ]
            mask = (
                df["type_immeuble"]
                .astype(str)
                .str.contains("|".join(target_keywords), case=False, na=False)
            )
            df = df[mask]

        if not df.empty:
            all_dfs.append(df)
            _log.info(
                f"  - [Table {i}] Structured data extracted for: {commune_name} ({len(df)} rows)"
            )

    if not all_dfs:
        return None

    final_df = pd.concat(all_dfs, ignore_index=True)

    # Final Alignment
    target_cols = [
        "commune",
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
    ]

    for col in target_cols:
        if col not in final_df.columns:
            final_df[col] = None

    return final_df[target_cols]


def process_file_workflow(input_path, output_csv, save_json=None):
    input_path = Path(input_path)
    start_time = time.time()
    doc = None

    if input_path.suffix.lower() == ".json":
        _log.info(f"Loading pre-converted document: {input_path}")
        with input_path.open("r", encoding="utf-8") as f:
            data = json.load(f)
        doc = DoclingDocument.model_validate(data)
    elif input_path.suffix.lower() == ".pdf":
        _log.info(f"Converting PDF: {input_path}")
        converter = DocumentConverter()
        result = converter.convert(input_path)
        doc = result.document

        if save_json:
            json_path = Path(save_json)
            json_path.parent.mkdir(parents=True, exist_ok=True)
            doc_dict = doc.export_to_dict()
            with json_path.open("w", encoding="utf-8") as f:
                json.dump(doc_dict, f, ensure_ascii=False, indent=2)

    if doc:
        final_df = extract_tables_from_converted_doc(doc)

        if final_df is not None:
            output_csv = Path(output_csv)
            output_csv.parent.mkdir(parents=True, exist_ok=True)
            # Remove potential newlines/extra spaces in strings
            final_df = final_df.map(
                lambda x: " ".join(str(x).split()) if pd.notnull(x) else x
            )
            final_df.to_csv(output_csv, index=False, encoding="utf-8-sig")

            elapsed = time.time() - start_time
            _log.info(
                f"Workflow complete. Saved {len(final_df)} rows to {output_csv} in {elapsed:.2f}s"
            )
            return len(final_df)

    return 0


def main():
    parser = argparse.ArgumentParser(
        description="Cleaned Structured CSV Export."
    )
    parser.add_argument("--input", help="Input PDF or Docling JSON.")
    parser.add_argument("--batch-dir", help="Directory for batch processing.")
    parser.add_argument(
        "--output",
        default="output_data/transactions_extracted.csv",
        help="Output file/dir.",
    )
    parser.add_argument(
        "--save-json",
        action="store_true",
        help="Save conversion result to JSON.",
    )

    args = parser.parse_args()

    if args.input:
        in_p = Path(args.input)
        out_p = Path(args.output)
        json_p = out_p.with_suffix(".json") if args.save_json else None
        process_file_workflow(in_p, out_p, json_p)
    elif args.batch_dir:
        batch_path = Path(args.batch_dir)
        output_dir = (
            Path(args.output)
            if not args.output.endswith(".csv")
            else Path("output_data")
        )
        output_dir.mkdir(parents=True, exist_ok=True)

        files = sorted(
            list(batch_path.glob("*.pdf")) + list(batch_path.glob("*.json"))
        )
        _log.info(f"Found {len(files)} files in batch directory.")

        total_rows = 0
        for f in files:
            out_csv = output_dir / f"{f.stem}.csv"
            out_json = (
                output_dir / f"{f.stem}.json" if args.save_json else None
            )
            total_rows += process_file_workflow(f, out_csv, out_json)

        _log.info(f"\nBATCH COMPLETE: {total_rows} total rows extracted.")
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
