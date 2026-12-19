import type { Filters, Measure, Selection, ZoneId } from "./types";

export interface AppState {
  filters: Filters;
  selection: Selection;
}

export const DEFAULT_STATE: AppState = {
  filters: { nature: "individuel", type: "economique", zone: "all", measure: "mid" },
  selection: { wilaya: null, commune: null },
};

const ZONES: ZoneId[] = ["all", "centre_ville", "residentielle", "peripherique", "eloignement"];
const MEASURES: Measure[] = ["lo", "mid", "hi"];

export function encodeState(s: AppState): string {
  const p = new URLSearchParams();
  const d = DEFAULT_STATE.filters;
  if (s.filters.nature !== d.nature) p.set("n", s.filters.nature);
  if (s.filters.type !== d.type || s.filters.nature !== d.nature) p.set("t", s.filters.type);
  if (s.filters.zone !== d.zone) p.set("z", s.filters.zone);
  if (s.filters.measure !== d.measure) p.set("m", s.filters.measure);
  if (s.selection.wilaya) p.set("w", s.selection.wilaya);
  if (s.selection.commune) p.set("c", s.selection.commune);
  return p.toString();
}

/** Décode un fragment d'URL ; toute valeur inconnue retombe sur la valeur par défaut. */
export function decodeState(hash: string, validTypes?: (nature: string, type: string) => boolean): AppState {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const d = DEFAULT_STATE.filters;
  const nature = p.get("n") ?? d.nature;
  let type = p.get("t") ?? (p.get("n") ? "" : d.type);
  const zone = (p.get("z") ?? d.zone) as ZoneId;
  const measure = (p.get("m") ?? d.measure) as Measure;
  const wilaya = p.get("w");
  const commune = p.get("c");
  if (validTypes && !validTypes(nature, type)) {
    const base = validTypes(d.nature, d.type) && nature === d.nature ? d.type : "";
    type = base;
  }
  return {
    filters: {
      nature,
      type,
      zone: ZONES.includes(zone) ? zone : d.zone,
      measure: MEASURES.includes(measure) ? measure : d.measure,
    },
    selection: {
      wilaya: wilaya && /^DZ-\d{2}$/.test(wilaya) ? wilaya : null,
      commune: commune && /^[\w-]+$/.test(commune) ? commune : null,
    },
  };
}
