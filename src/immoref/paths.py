from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PDF_DIR = ROOT / "dgi_pdfs"
REFERENCE_DIR = ROOT / "reference_data"
GEO_DIR = REFERENCE_DIR / "geo"
INTERIM_DIR = ROOT / "data" / "interim"
WEB_DATA_DIR = ROOT / "web" / "public" / "data"
PROCESSED_DIR = ROOT / "data" / "processed"
