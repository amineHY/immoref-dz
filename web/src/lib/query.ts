import type { Filters, Measure, Range, Values, ZoneId } from "./types";

export const ZONE_ORDER: Exclude<ZoneId, "all">[] = ["centre_ville", "residentielle", "peripherique", "eloignement"];

/** Fourchette d'une série pour une zone ; « all » = enveloppe (plus bas min, plus haut max). */
export function rangeFor(values: ReadonlyArray<number | null> | undefined, zone: ZoneId): Range {
  if (!values) return { lo: null, hi: null };
  const slots = zone === "all" ? [0, 1, 2, 3] : [ZONE_ORDER.indexOf(zone)];
  const mins: number[] = [];
  const maxs: number[] = [];
  for (const i of slots) {
    const lo = values[i * 2];
    const hi = values[i * 2 + 1];
    if (lo != null) mins.push(lo);
    if (hi != null) maxs.push(hi);
  }
  return { lo: mins.length ? Math.min(...mins) : null, hi: maxs.length ? Math.max(...maxs) : null };
}

/** Valeur unique selon la mesure ; tolère une borne manquante. */
export function measureOf(range: Range, measure: Measure): number | null {
  const { lo, hi } = range;
  if (lo == null && hi == null) return null;
  if (measure === "lo") return lo ?? hi;
  if (measure === "hi") return hi ?? lo;
  return lo != null && hi != null ? (lo + hi) / 2 : (lo ?? hi);
}

export function hasData(values: ReadonlyArray<number | null> | undefined, zone: ZoneId): boolean {
  const r = rangeFor(values, zone);
  return r.lo != null || r.hi != null;
}

export function valueFor(values: Values | undefined, f: Pick<Filters, "zone" | "measure">): number | null {
  return measureOf(rangeFor(values, f.zone), f.measure);
}

/** Écart relatif (en %) de `value` par rapport à `reference`. */
export function pctDiff(value: number | null, reference: number | null): number | null {
  if (value == null || reference == null || reference === 0) return null;
  return ((value - reference) / reference) * 100;
}

/** Montant estimé pour une surface (fourchette basse/haute). */
export function estimate(range: Range, surface: number): Range {
  if (!Number.isFinite(surface) || surface <= 0) return { lo: null, hi: null };
  return { lo: range.lo == null ? null : range.lo * surface, hi: range.hi == null ? null : range.hi * surface };
}
