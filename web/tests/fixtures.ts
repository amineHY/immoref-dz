import { buildDataset } from "../src/lib/data";
import type { Aggregates, CommuneRecord, Dataset, Meta } from "../src/lib/types";

const bbox: [number, number, number, number] = [0, 0, 1, 1];
const w = (code: string, name: string, nameAr: string) => ({
  code,
  name,
  nameAr,
  bbox,
  period: "2025-2026",
  communesPriced: 2,
  communesOnMap: 2,
});

/** Série 0 = individuel.economique ; zone résidentielle uniquement, pour garder les calculs lisibles. */
const vals = (lo: number, hi: number) => [null, null, lo, hi, null, null, null, null];

export function sampleRaw(): { meta: Meta; communes: Record<string, CommuneRecord>; aggregates: Aggregates } {
  return {
    meta: {
      generated: "2026-01-01",
      source: "DGI",
      series: ["individuel.economique"],
      natures: [
        { id: "individuel", label: "Logements individuels", unit: "DA/m²", types: [{ id: "economique", label: "Économique", series: 0 }] },
      ],
      zones: [],
      wilayas: [w("DZ-06", "Béjaïa", "بجاية"), w("DZ-16", "Alger", "الجزائر")],
    },
    communes: {
      a: { n: "Béjaïa", w: "DZ-06", g: 1, p: { "0": vals(40, 60) } },
      b: { n: "Sidi Aich", w: "DZ-06", g: 1, p: { "0": vals(20, 40) } },
      c: { n: "Sidi M'Hamed", w: "DZ-16", g: 1, p: { "0": vals(180, 220) } },
      d: { n: "Bab El Oued", w: "DZ-16", g: 0, p: { "0": vals(100, 120) } },
    },
    aggregates: {
      ALL: { "0": [null, null, 100, 140, null, null, null, null, 4] },
      "DZ-06": { "0": [null, null, 30, 50, null, null, null, null, 2] },
      "DZ-16": { "0": [null, null, 180, 220, null, null, null, null, 1] },
    },
  };
}

export function sampleDataset(): Dataset {
  const { meta, communes, aggregates } = sampleRaw();
  return buildDataset(meta, communes, aggregates);
}
