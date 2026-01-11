from __future__ import annotations

import csv
from pathlib import Path


# Fill empty numeric cells with "0" for every CSV in output_data/, writing to output_data/filled/.
DATA_DIR = Path(__file__).resolve().parent / "output_data"
OUTPUT_DIR = DATA_DIR / "filled"


def fill_missing_with_zero(csv_path: Path) -> None:
    output_path = OUTPUT_DIR / csv_path.name
    with (
        csv_path.open(newline="", encoding="utf-8") as src,
        output_path.open("w", newline="", encoding="utf-8") as dst,
    ):
        reader = csv.reader(src)
        writer = csv.writer(dst)

        try:
            header = next(reader)
        except StopIteration:
            return

        writer.writerow(header)

        numeric_start = 3  # columns after the first three descriptors
        for row in reader:
            # Pad short rows so we can safely index
            if len(row) < len(header):
                row = row + [""] * (len(header) - len(row))
            for idx in range(numeric_start, len(row)):
                if row[idx].strip() == "":
                    row[idx] = "0"
            writer.writerow(row)


def main() -> None:
    OUTPUT_DIR.mkdir(exist_ok=True)
    for csv_path in DATA_DIR.glob("*.csv"):
        if csv_path.parent == OUTPUT_DIR:
            continue
        fill_missing_with_zero(csv_path)


if __name__ == "__main__":
    main()
