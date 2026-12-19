export type BBox = [number, number, number, number];

type Coords = number | Coords[];

/** Boîte englobante [ouest, sud, est, nord] d'une géométrie GeoJSON (Polygon/MultiPolygon…). */
export function bboxOfCoordinates(coords: Coords, acc: BBox = [Infinity, Infinity, -Infinity, -Infinity]): BBox {
  if (!Array.isArray(coords)) return acc;
  if (typeof coords[0] === "number") {
    const [x, y] = coords as number[];
    if (x < acc[0]) acc[0] = x;
    if (y < acc[1]) acc[1] = y;
    if (x > acc[2]) acc[2] = x;
    if (y > acc[3]) acc[3] = y;
    return acc;
  }
  for (const c of coords as Coords[]) bboxOfCoordinates(c, acc);
  return acc;
}

export function isValidBBox(b: BBox): boolean {
  return b.every(Number.isFinite) && b[0] <= b[2] && b[1] <= b[3];
}

export interface FeatureLike {
  properties: { id?: string } | null;
  geometry: { coordinates: Coords } | null;
}

/** id de feature -> bbox, pour zoomer sur une commune sans requêter la carte. */
export function bboxIndex(features: FeatureLike[]): Map<string, BBox> {
  const out = new Map<string, BBox>();
  for (const f of features) {
    const id = f.properties?.id;
    if (!id || !f.geometry) continue;
    const b = bboxOfCoordinates(f.geometry.coordinates);
    if (isValidBBox(b)) out.set(id, b);
  }
  return out;
}

/** Territoire approximatif de l'Algérie, pour savoir si une position GPS est pertinente. */
export const ALGERIA_BBOX: BBox = [-8.7, 18.9, 12.0, 37.2];

export function inBBox(b: BBox, lng: number, lat: number): boolean {
  return lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];
}

type Ring = number[][];

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point dans un Polygon / MultiPolygon GeoJSON (anneau extérieur moins les trous). */
export function pointInGeometry(g: { type: string; coordinates: unknown } | null, lng: number, lat: number): boolean {
  if (!g) return false;
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []) as Ring[][];
  return polys.some(([outer, ...holes]) => outer && inRing(outer, lng, lat) && !holes.some((h) => inRing(h, lng, lat)));
}

export interface AreaFeature {
  properties: { id?: string; n?: string; w?: string } | null;
  geometry: { type: string; coordinates: unknown } | null;
}

/** Premier territoire dont le polygone contient le point (pré-filtre par boîte englobante). */
export function featureAt<F extends AreaFeature>(features: F[], boxes: Map<string, BBox>, lng: number, lat: number): F | null {
  for (const f of features) {
    const id = f.properties?.id;
    const b = id ? boxes.get(id) : undefined;
    if (b && !inBBox(b, lng, lat)) continue;
    if (pointInGeometry(f.geometry, lng, lat)) return f;
  }
  return null;
}

/** Polygone approchant un cercle de `radiusM` mètres (cercle de précision du GPS). */
export function circlePolygon(lng: number, lat: number, radiusM: number, steps = 48): number[][][] {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const ring = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (2 * Math.PI * i) / steps;
    return [lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)];
  });
  return [ring];
}
