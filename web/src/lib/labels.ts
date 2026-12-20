import { pointInGeometry, type AreaFeature } from "./geo";

/**
 * Étiquettes de carte (noms de wilayas et de communes).
 *
 * Les GeoJSON servis ne portent que le nom français (`n`) ; le nom arabe des
 * wilayas vient des métadonnées du dataset. On construit donc côté client une
 * couche de points : un point par territoire, placé à l'intérieur du polygone,
 * avec une clé de tri pour que MapLibre garde les grands territoires en
 * priorité quand les étiquettes se chevauchent.
 */

type Ring = number[][];
type LngLat = [number, number];

/** Aire signée et centroïde d'un anneau (formule du lacet). */
function ringCentroid(ring: Ring): { area: number; cx: number; cy: number } {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[j];
    const [x2, y2] = ring[i];
    const cross = x1 * y2 - x2 * y1;
    a += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-12) {
    const n = Math.max(ring.length, 1);
    return { area: 0, cx: ring.reduce((s, p) => s + p[0], 0) / n, cy: ring.reduce((s, p) => s + p[1], 0) / n };
  }
  return { area: a, cx: cx / (6 * a), cy: cy / (6 * a) };
}

/** Polygones d'une géométrie, chacun = [anneau extérieur, ...trous]. */
function polygonsOf(geometry: AreaFeature["geometry"]): Ring[][] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates as Ring[]];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Ring[][];
  return [];
}

/**
 * Point d'étiquette d'un territoire : centroïde du plus grand polygone.
 * Si le centroïde tombe hors du polygone (forme concave, croissant…), on
 * cherche un point intérieur en resserrant vers les sommets ; à défaut, le
 * centre de la boîte englobante du plus grand polygone.
 */
export function labelPoint(feature: AreaFeature): { point: LngLat; area: number } | null {
  const polys = polygonsOf(feature.geometry).filter((p) => p[0]?.length >= 4);
  if (!polys.length) return null;
  let best: { ring: Ring; area: number; cx: number; cy: number } | null = null;
  let total = 0;
  for (const poly of polys) {
    const outer = ringCentroid(poly[0]);
    const holes = poly.slice(1).reduce((s, h) => s + Math.abs(ringCentroid(h).area), 0);
    const area = Math.max(Math.abs(outer.area) - holes, 0);
    total += area;
    if (!best || area > best.area) best = { ring: poly[0], area, cx: outer.cx, cy: outer.cy };
  }
  if (!best) return null;
  const inside = (x: number, y: number) => pointInGeometry(feature.geometry, x, y);
  if (inside(best.cx, best.cy)) return { point: [best.cx, best.cy], area: total };
  // Centroïde dehors : on glisse vers chaque sommet jusqu'à rentrer dans le polygone.
  for (const t of [0.25, 0.5, 0.75, 0.9]) {
    for (const [vx, vy] of best.ring) {
      const x = best.cx + (vx - best.cx) * t;
      const y = best.cy + (vy - best.cy) * t;
      if (inside(x, y)) return { point: [x, y], area: total };
    }
  }
  const xs = best.ring.map((p) => p[0]);
  const ys = best.ring.map((p) => p[1]);
  return { point: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], area: total };
}

export interface LabelFeature {
  type: "Feature";
  properties: { id: string; n: string; na: string; w: string; s: number };
  geometry: { type: "Point"; coordinates: LngLat };
}

/**
 * Points d'étiquette pour une collection de territoires.
 * `s` = clé de tri MapLibre (plus petit = placé en premier) : les grands
 * territoires gagnent les collisions, les petits apparaissent en zoomant.
 */
export function buildLabelFeatures(features: AreaFeature[], nameArById?: Map<string, string>): { type: "FeatureCollection"; features: LabelFeature[] } {
  const out: LabelFeature[] = [];
  for (const f of features) {
    const id = f.properties?.id;
    const name = f.properties?.n;
    if (!id || !name) continue;
    const lp = labelPoint(f);
    if (!lp) continue;
    out.push({
      type: "Feature",
      properties: {
        id,
        n: name,
        na: nameArById?.get(id) ?? "",
        w: f.properties?.w ?? "",
        s: Math.round(-Math.log10(lp.area + 1e-9) * 1000),
      },
      geometry: { type: "Point", coordinates: lp.point },
    });
  }
  return { type: "FeatureCollection", features: out };
}
