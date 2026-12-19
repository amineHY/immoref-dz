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
