import { normalize } from "./format";
import type { Dataset } from "./types";

export interface SearchHit {
  kind: "wilaya" | "commune";
  id: string;
  label: string;
  wilaya: string;
  score: number;
}

export interface SearchIndex {
  entries: { kind: "wilaya" | "commune"; id: string; label: string; wilaya: string; key: string; alt: string }[];
}

export function buildSearchIndex(ds: Dataset): SearchIndex {
  const entries: SearchIndex["entries"] = [];
  for (const w of ds.meta.wilayas) {
    entries.push({
      kind: "wilaya",
      id: w.code,
      label: w.name,
      wilaya: w.code,
      key: normalize(w.name),
      alt: `${normalize(w.nameAr)} ${Number(w.code.slice(3))}`,
    });
  }
  for (const [id, c] of Object.entries(ds.communes)) {
    entries.push({ kind: "commune", id, label: c.n, wilaya: c.w, key: normalize(c.n), alt: "" });
  }
  return { entries };
}

/** Recherche tolérante : préfixe > mot > sous-chaîne ; communes triées par ordre alphabétique à score égal. */
export function search(index: SearchIndex, query: string, limit = 8): SearchHit[] {
  const q = normalize(query);
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const e of index.entries) {
    let score = 0;
    const alt = e.alt.split(" ");
    if (e.key === q || alt.includes(q)) score = 100;
    else if (e.key.startsWith(q)) score = 80;
    else if (e.key.split(" ").some((t) => t.startsWith(q)) || alt.some((t) => t.startsWith(q))) score = 60;
    else if (e.key.includes(q) || e.alt.includes(q)) score = 40;
    if (score) {
      if (e.kind === "wilaya") score += 10;
      hits.push({ kind: e.kind, id: e.id, label: e.label, wilaya: e.wilaya, score });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, "fr"));
  return hits.slice(0, limit);
}
