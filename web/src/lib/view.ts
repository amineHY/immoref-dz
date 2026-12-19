import { buildScale, type Scale } from "./color";
import { seriesIndex } from "./data";
import { measureOf, rangeFor, valueFor } from "./query";
import type { Dataset, Filters, Range } from "./types";

export interface Row {
  id: string;
  label: string;
  wilaya: string;
  range: Range;
  value: number;
  onMap: boolean;
}

export interface View {
  series: number | null;
  /** valeurs par id (wilaya ou commune) pour la couche affichée */
  wilayaValues: Map<string, number>;
  communeValues: Map<string, number>;
  /** échelles de couleurs : nationale (wilayas), puis communes (nationale ou intra-wilaya) */
  wilayaScale: Scale | null;
  communeScale: Scale | null;
}

/** Valeurs d'une série pour chaque wilaya (médiane des communes) et chaque commune. */
export function computeView(ds: Dataset, f: Filters, scopeWilaya: string | null): View {
  const series = seriesIndex(ds, f.nature, f.type);
  const wilayaValues = new Map<string, number>();
  const communeValues = new Map<string, number>();
  if (series == null) return { series, wilayaValues, communeValues, wilayaScale: null, communeScale: null };

  for (const w of ds.meta.wilayas) {
    const v = valueFor(ds.aggregates[w.code]?.[series]?.slice(0, 8), f);
    if (v != null) wilayaValues.set(w.code, v);
  }
  for (const [id, c] of Object.entries(ds.communes)) {
    const v = valueFor(c.p[series], f);
    if (v != null) communeValues.set(id, v);
  }
  const scoped: number[] = [];
  for (const [id, v] of communeValues) {
    if (!scopeWilaya || ds.communes[id].w === scopeWilaya) scoped.push(v);
  }
  return {
    series,
    wilayaValues,
    communeValues,
    wilayaScale: buildScale([...wilayaValues.values()]),
    communeScale: buildScale(scoped),
  };
}

export function wilayaRows(ds: Dataset, f: Filters, view: View): Row[] {
  if (view.series == null) return [];
  const rows: Row[] = [];
  for (const w of ds.meta.wilayas) {
    const range = rangeFor(ds.aggregates[w.code]?.[view.series]?.slice(0, 8), f.zone);
    const value = measureOf(range, f.measure);
    if (value != null) rows.push({ id: w.code, label: w.name, wilaya: w.code, range, value, onMap: true });
  }
  return rows.sort((a, b) => b.value - a.value);
}

export function communeRows(ds: Dataset, f: Filters, view: View, wilaya: string): Row[] {
  if (view.series == null) return [];
  const rows: Row[] = [];
  for (const id of ds.communeIdsByWilaya.get(wilaya) ?? []) {
    const c = ds.communes[id];
    const range = rangeFor(c.p[view.series], f.zone);
    const value = measureOf(range, f.measure);
    if (value != null) rows.push({ id, label: c.n, wilaya, range, value, onMap: c.g === 1 });
  }
  return rows.sort((a, b) => b.value - a.value);
}

/** Médiane nationale (hors wilayas sans données) pour la mesure choisie. */
export function nationalValue(ds: Dataset, f: Filters, series: number | null): number | null {
  if (series == null) return null;
  return valueFor(ds.aggregates.ALL?.[series]?.slice(0, 8), f);
}

export function nationalRange(ds: Dataset, f: Filters, series: number | null): Range {
  if (series == null) return { lo: null, hi: null };
  return rangeFor(ds.aggregates.ALL?.[series]?.slice(0, 8), f.zone);
}

export type PlaceKind = "wilaya" | "commune";
export interface Place {
  kind: PlaceKind;
  id: string;
}

/** 8 valeurs (zone × min/max) d'un lieu pour une série. */
export function valuesOf(ds: Dataset, place: Place, series: number | null): (number | null)[] | undefined {
  if (series == null) return undefined;
  if (place.kind === "wilaya") return ds.aggregates[place.id]?.[series]?.slice(0, 8);
  return ds.communes[place.id]?.p[series];
}

export function placeName(ds: Dataset, place: Place): string {
  if (place.kind === "wilaya") return ds.wilayaByCode.get(place.id)?.name ?? place.id;
  return ds.communes[place.id]?.n ?? place.id;
}

export function wilayaOf(ds: Dataset, place: Place): string | null {
  return place.kind === "wilaya" ? place.id : (ds.communes[place.id]?.w ?? null);
}
