import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Aggregates, CommuneRecord, Meta } from "../src/lib/types";

// Contrat pipeline -> web : on vérifie les fichiers réellement produits par `immoref build`.
const DIR = join(__dirname, "..", "public", "data");
const available = existsSync(join(DIR, "meta.json"));
const read = <T>(f: string): T => JSON.parse(readFileSync(join(DIR, f), "utf8")) as T;

describe.skipIf(!available)("contrat des données générées", () => {
  const meta = available ? read<Meta>("meta.json") : ({} as Meta);
  const prices = available ? read<{ communes: Record<string, CommuneRecord> }>("prices.json").communes : {};
  const agg = available ? read<Aggregates>("aggregates.json") : {};
  const communesGeo = available ? read<{ features: { properties: { id: string; w: string } }[] }>("geo/communes.geojson") : { features: [] };
  const wilayasGeo = available ? read<{ features: { properties: { id: string } }[] }>("geo/wilayas.geojson") : { features: [] };

  it("équipements : stats et points cohérents quand ils sont présents", () => {
    if (!existsSync(join(DIR, "amenities_stats.json"))) return;
    const stats = read<{ total: Record<string, number>; wilayas: Record<string, unknown> }>("amenities_stats.json");
    const pts = read<{ features: { geometry: { coordinates: number[] }; properties: { k: string } }[] }>("amenities.geojson").features;
    expect(Object.keys(stats.total).sort()).toEqual(["ecole", "mosquee", "sante", "universite"]);
    expect(pts.length).toBe(Object.values(stats.total).reduce((a, b) => a + b, 0));
    for (const f of pts.slice(0, 500)) {
      const [lng, lat] = f.geometry.coordinates;
      expect(lng).toBeGreaterThan(-9);
      expect(lng).toBeLessThan(13);
      expect(lat).toBeGreaterThan(18);
      expect(lat).toBeLessThan(38);
    }
  });

  it("couvre les 58 wilayas avec une bbox valide", () => {
    expect(meta.wilayas).toHaveLength(58);
    for (const w of meta.wilayas) {
      expect(w.code).toMatch(/^DZ-\d{2}$/);
      expect(w.bbox[0]).toBeLessThan(w.bbox[2]);
      expect(w.bbox[1]).toBeLessThan(w.bbox[3]);
    }
  });

  it("chaque catégorie pointe vers une série existante, sans doublon", () => {
    const idx = meta.natures.flatMap((n) => n.types.map((t) => t.series));
    expect(new Set(idx).size).toBe(idx.length);
    expect(Math.max(...idx)).toBe(meta.series.length - 1);
    for (const n of meta.natures) expect(["DA/m²", "DA/ha"]).toContain(n.unit);
  });

  it("les communes référencent une wilaya connue et 8 valeurs par série", () => {
    const codes = new Set(meta.wilayas.map((w) => w.code));
    let n = 0;
    for (const c of Object.values(prices)) {
      expect(codes.has(c.w)).toBe(true);
      for (const [s, v] of Object.entries(c.p)) {
        expect(Number(s)).toBeLessThan(meta.series.length);
        expect(v).toHaveLength(8);
        for (let z = 0; z < 4; z++) {
          const [lo, hi] = [v[z * 2], v[z * 2 + 1]];
          if (lo != null && hi != null) expect(lo).toBeLessThanOrEqual(hi);
        }
      }
      n += 1;
    }
    expect(n).toBeGreaterThan(1400);
  });

  it("la géométrie correspond aux prix (ids uniques, wilaya cohérente)", () => {
    const ids = communesGeo.features.map((f) => f.properties.id);
    expect(new Set(ids).size).toBe(ids.length);
    const withGeo = Object.entries(prices).filter(([, c]) => c.g === 1);
    expect(withGeo.length / Object.keys(prices).length).toBeGreaterThan(0.9);
    const geoIds = new Set(ids);
    for (const [id, c] of withGeo) {
      expect(geoIds.has(id)).toBe(true);
      expect(communesGeo.features.find((f) => f.properties.id === id)?.properties.w).toBe(c.w);
    }
    expect(wilayasGeo.features).toHaveLength(58);
  });

  it("les agrégats existent pour le national et chaque wilaya (8 médianes + effectif)", () => {
    expect(agg.ALL).toBeDefined();
    for (const w of meta.wilayas) expect(agg[w.code]).toBeDefined();
    for (const v of Object.values(agg.ALL)) expect(v).toHaveLength(9);
  });
});
