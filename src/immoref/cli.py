"""Ligne de commande : `immoref extract | build | all | check`."""

from __future__ import annotations

import argparse
import logging

from .paths import GEO_DIR, INTERIM_DIR, PDF_DIR, PROCESSED_DIR, WEB_DATA_DIR

RAW_CSV = INTERIM_DIR / "extracted_raw.csv"


def cmd_extract(args: argparse.Namespace) -> None:
    from .extract import extract_all

    df = extract_all(PDF_DIR, only=args.only, workers=args.workers)
    RAW_CSV.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(RAW_CSV, index=False)
    logging.getLogger("immoref").info("%d lignes -> %s", len(df), RAW_CSV)


def cmd_build(args: argparse.Namespace) -> None:
    from .build import build

    report = build(RAW_CSV, WEB_DATA_DIR)
    logging.getLogger("immoref").info("Données web générées dans %s", WEB_DATA_DIR)
    logging.getLogger("immoref").info("%s", report["summary"])


def cmd_amenities(args: argparse.Namespace) -> None:
    from . import amenities
    from .geo import load_communes, load_provinces

    provinces = load_provinces(GEO_DIR / "algeria-provinces.geojson")
    communes = load_communes(GEO_DIR / "algeria-communes.geojson", provinces)
    points = amenities.fetch_all(refresh=args.refresh)
    geojson, stats = amenities.compute(points, communes, provinces)
    amenities.write_outputs(geojson, stats, PROCESSED_DIR, WEB_DATA_DIR)
    logging.getLogger("immoref").info("Équipements : %s -> %s", stats["total"], PROCESSED_DIR)


def cmd_all(args: argparse.Namespace) -> None:
    cmd_extract(args)
    cmd_build(args)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="immoref", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    for name, fn, help_ in (
        ("extract", cmd_extract, "PDF DGI -> data/interim/extracted_raw.csv"),
        ("build", cmd_build, "CSV brut -> JSON/GeoJSON pour le site web"),
        ("all", cmd_all, "extract + build"),
        ("amenities", cmd_amenities, "équipements OpenStreetMap (santé, écoles, universités, mosquées)"),
    ):
        p = sub.add_parser(name, help=help_)
        if name == "amenities":
            p.add_argument("--refresh", action="store_true", help="ignorer le cache et réinterroger Overpass")
        elif name != "build":
            p.add_argument("--only", help="ne traiter que les PDF dont le nom contient ce texte")
            p.add_argument("--workers", type=int, help="nombre de processus (défaut : CPU)")
        p.set_defaults(fn=fn)

    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    args.fn(args)


if __name__ == "__main__":
    main()
