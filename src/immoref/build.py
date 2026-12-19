"""Construit les fichiers consommés par le site web à partir du CSV brut d'extraction."""

from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path

import pandas as pd

from .amenities import sync_to_web as sync_amenities
from .catalog import NATURES, VALUE_COLS, ZONES, series_keys
from .clean import clean
from .geo import load_communes, load_provinces, match_communes, to_feature
from .paths import GEO_DIR, REFERENCE_DIR, ROOT
from .wilayas import load_wilayas, slug

log = logging.getLogger(__name__)
PROCESSED_DIR = ROOT / "data" / "processed"
COMMUNE_TOLERANCE = 0.0006
WILAYA_TOLERANCE = 0.0015


def _dump(path: Path, obj: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _ints(values) -> list[int | None]:
    return [None if pd.isna(v) else int(round(v)) for v in values]


def _aggregate(df: pd.DataFrame, series_index: dict[str, int]) -> dict[str, list]:
    """Médiane (sur les communes) de chaque borne, par série, suivie du nombre de communes."""
    out: dict[str, list] = {}
    for (nature, typ), g in df.groupby(["nature_id", "type_id"]):
        n = int(g[VALUE_COLS].notna().any(axis=1).sum())
        out[str(series_index[f"{nature}.{typ}"])] = _ints(g[VALUE_COLS].median(skipna=True)) + [n]
    return out


def build(raw_csv: Path, out_dir: Path) -> dict:
    df, stats = clean(pd.read_csv(raw_csv, dtype=str))

    provinces = load_provinces(GEO_DIR / "algeria-provinces.geojson")
    geo = load_communes(GEO_DIR / "algeria-communes.geojson", provinces)
    overrides_path = REFERENCE_DIR / "commune_overrides.csv"
    overrides = {}
    if overrides_path.exists():
        ov = pd.read_csv(overrides_path, dtype=str).dropna()
        overrides = {(r.wilaya_code, slug(r.commune)): r.geo_id for r in ov.itertuples()}
    matched = match_communes(df, geo, overrides=overrides)
    geo_ids = {g.id for g in geo}

    df["commune_id"] = [
        matched.get((w, s), f"x-{w}-{s.replace(' ', '-')}") for w, s in zip(df["wilaya_code"], df["commune_slug"])
    ]
    df["has_geometry"] = df["commune_id"].isin(geo_ids)

    wilayas = load_wilayas()
    wname = dict(zip(wilayas["code"], wilayas["name"]))
    series_index = {k: i for i, k in enumerate(series_keys())}

    communes: dict[str, dict] = {}
    for cid, g in df.groupby("commune_id", sort=False):
        series = {
            str(series_index[f"{n}.{t}"]): _ints(vals)
            for n, t, vals, k in zip(g["nature_id"], g["type_id"], g[VALUE_COLS].to_numpy(), g["n_values"])
            if k
        }
        communes[cid] = {
            "n": g["commune"].iloc[0],
            "w": g["wilaya_code"].iloc[0],
            "g": int(g["has_geometry"].iloc[0]),
            "p": series,
        }

    agg = {w: _aggregate(g, series_index) for w, g in df.groupby("wilaya_code")}
    agg["ALL"] = _aggregate(df, series_index)

    commune_feats = [
        to_feature(
            g.geometry,
            {
                "id": g.id,
                "n": communes[g.id]["n"] if g.id in communes else g.name,
                # la wilaya des prix prime : certaines communes ont changé de wilaya depuis le fond de carte
                "w": communes[g.id]["w"] if g.id in communes else g.wilaya_code,
            },
            COMMUNE_TOLERANCE,
        )
        for g in geo
    ]
    priced_by_w = df.groupby("wilaya_code")["commune_id"].nunique()
    periods = df.groupby("wilaya_code")["period"].first()
    geo_count = pd.Series([g.wilaya_code for g in geo]).value_counts()
    wilaya_feats, wilaya_meta = [], []
    for w in wilayas.itertuples():
        poly = provinces[w.code]
        wilaya_feats.append(to_feature(poly, {"id": w.code, "n": w.name}, WILAYA_TOLERANCE))
        minx, miny, maxx, maxy = poly.bounds
        wilaya_meta.append(
            {
                "code": w.code,
                "name": w.name,
                "nameAr": w.name_ar,
                "bbox": [round(minx, 3), round(miny, 3), round(maxx, 3), round(maxy, 3)],
                "period": periods.get(w.code),
                "communesPriced": int(priced_by_w.get(w.code, 0)),
                "communesOnMap": int(geo_count.get(w.code, 0)),
            }
        )

    meta = {
        "generated": date.today().isoformat(),
        "source": "Direction Générale des Impôts (DGI) — Termes de références FTR, transactions d'immeubles",
        "series": series_keys(),
        "natures": [
            {
                "id": n,
                "label": s["label"],
                "unit": s["unit"],
                "types": [{"id": t, "label": lab, "series": series_index[f"{n}.{t}"]} for t, lab in s["types"]],
            }
            for n, s in NATURES.items()
        ],
        "zones": [{"id": z, "label": lab} for z, lab in ZONES],
        "wilayas": wilaya_meta,
    }

    _dump(out_dir / "meta.json", meta)
    _dump(out_dir / "prices.json", {"communes": communes})
    _dump(out_dir / "aggregates.json", agg)
    _dump(out_dir / "geo" / "communes.geojson", {"type": "FeatureCollection", "features": commune_feats})
    _dump(out_dir / "geo" / "wilayas.geojson", {"type": "FeatureCollection", "features": wilaya_feats})

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    labels = {n: s["label"] for n, s in NATURES.items()}
    type_labels = {n: dict(s["types"]) for n, s in NATURES.items()}
    export = df.assign(
        wilaya=df["wilaya_code"].map(wname),
        nature=df["nature_id"].map(labels),
        categorie=[type_labels[n][t] for n, t in zip(df["nature_id"], df["type_id"])],
        unite=df["nature_id"].map({n: s["unit"] for n, s in NATURES.items()}),
    )[["wilaya_code", "wilaya", "commune_id", "commune", "nature", "categorie", "unite", *VALUE_COLS, "period"]]
    export.to_csv(PROCESSED_DIR / "prix_communes.csv", index=False, encoding="utf-8")
    export.to_csv(out_dir / "prix_communes.csv", index=False, encoding="utf-8")  # téléchargeable depuis le site

    unmatched = sorted(
        {f"{w}:{c}" for w, c, h in zip(df["wilaya_code"], df["commune"], df["has_geometry"]) if not h}
    )
    summary = {
        "communes_priced": int(df["commune_id"].nunique()),
        "communes_matched_to_map": int(df.loc[df["has_geometry"], "commune_id"].nunique()),
        "communes_on_map_total": len(geo),
        "wilayas": int(df["wilaya_code"].nunique()),
        "price_rows": int(len(df)),
        **stats,
    }
    report = {"summary": summary, "unmatched_communes": unmatched}
    _dump(PROCESSED_DIR / "quality.json", report)
    sync_amenities(PROCESSED_DIR, out_dir)
    return report
