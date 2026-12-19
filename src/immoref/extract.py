"""Extraction des tableaux des PDF DGI avec pdfplumber (déterministe, sans ML)."""

from __future__ import annotations

import logging
import os
import re
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, asdict
from pathlib import Path

import pandas as pd
import pdfplumber

from .wilayas import detect_wilaya

log = logging.getLogger(__name__)

ZONES = ("residentielle", "centre_ville", "peripherique", "eloignement")
VALUE_COLS = [f"{z}_{b}" for z in ZONES for b in ("min", "max")]
RAW_COLS = ["wilaya_code", "source_file", "page", "commune", "nature", "type", *VALUE_COLS]

_COMMUNE_RE = re.compile(r"^\s*commune(?:\s+de|\s+d['’])?\s*(.*)$", re.IGNORECASE | re.DOTALL)
_HEADER_HINTS = (
    "fourchette",
    "valeur minimale",
    "valeur maximale",
    "zone résidentielle",
    "zone periph",
    "zone périph",
    "centre ville",
)


@dataclass
class RawRow:
    wilaya_code: str | None
    source_file: str
    page: int
    commune: str | None
    nature: str | None
    type: str
    values: list[str]

    def as_dict(self) -> dict:
        d = asdict(self)
        values = d.pop("values")
        d.update(dict(zip(VALUE_COLS, values)))
        return d


def _clean(cell: object) -> str:
    return " ".join(str(cell).split()) if cell is not None else ""


def _commune_from_row(cells: list[str]) -> str | None:
    """Nom de commune si la ligne est un en-tête « Commune X »."""
    m = _COMMUNE_RE.match(cells[0])
    if not m:
        return None
    name = m.group(1).strip() or next((c for c in cells[1:] if c), "")
    return name or None


def _is_header(cells: list[str]) -> bool:
    joined = " ".join(cells).lower()
    return any(h in joined for h in _HEADER_HINTS) or cells[0].lower().startswith("nature")


def extract_pdf(path: Path) -> list[RawRow]:
    rows: list[RawRow] = []
    with pdfplumber.open(path) as pdf:
        cover = pdf.pages[0].extract_text() or ""
        wilaya = detect_wilaya(cover, path.name)
        commune: str | None = None
        nature: str | None = None
        for page_no, page in enumerate(pdf.pages, start=1):
            for table in page.extract_tables():
                for raw in table:
                    cells = [_clean(c) for c in raw]
                    cells += [""] * (10 - len(cells))
                    if not any(cells):
                        continue
                    name = _commune_from_row(cells)
                    if name:
                        commune, nature = name, None
                        continue
                    if _is_header(cells):
                        continue
                    # Cellule « nature » fusionnée : vide sur les lignes suivantes.
                    if cells[0]:
                        nature = cells[0]
                    if not cells[1]:
                        continue
                    rows.append(
                        RawRow(wilaya, path.name, page_no, commune, nature, cells[1], cells[2:10])
                    )
    return rows


def _safe_extract(path: Path) -> list[dict]:
    try:
        return [r.as_dict() for r in extract_pdf(path)]
    except Exception:  # un PDF corrompu ne doit pas bloquer les 57 autres
        log.exception("Échec extraction %s", path.name)
        return []


def extract_all(pdf_dir: Path, only: str | None = None, workers: int | None = None) -> pd.DataFrame:
    pdfs = [p for p in sorted(pdf_dir.glob("*.pdf")) if not only or only.lower() in p.name.lower()]
    records: list[dict] = []
    with ProcessPoolExecutor(max_workers=workers or os.cpu_count()) as pool:
        for pdf, rows in zip(pdfs, pool.map(_safe_extract, pdfs)):
            log.info("%-60s %5d lignes", pdf.name[:60], len(rows))
            records += rows
    return pd.DataFrame.from_records(records, columns=RAW_COLS)
