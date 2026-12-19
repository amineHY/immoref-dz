import type { AmenityKind, BasemapId, Theme } from "./types";

export const BASEMAPS: BasemapId[] = ["plan", "relief", "satellite", "none"];
export const AMENITY_KINDS: AmenityKind[] = ["sante", "ecole", "universite", "mosquee"];

export const AMENITY_COLOR: Record<AmenityKind, string> = {
  sante: "#ef4444",
  ecole: "#3b82f6",
  universite: "#a855f7",
  mosquee: "#16a34a",
};

const ESRI = (service: string) => [`https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`];

export const RASTER_SOURCES: Record<string, { tiles: string[]; maxzoom: number }> = {
  "bm-light": { tiles: ESRI("Canvas/World_Light_Gray_Base"), maxzoom: 16 },
  "bm-dark": { tiles: ESRI("Canvas/World_Dark_Gray_Base"), maxzoom: 16 },
  "bm-light-labels": { tiles: ESRI("Canvas/World_Light_Gray_Reference"), maxzoom: 16 },
  "bm-dark-labels": { tiles: ESRI("Canvas/World_Dark_Gray_Reference"), maxzoom: 16 },
  "bm-sat": { tiles: ESRI("World_Imagery"), maxzoom: 17 },
};
export const DEM_TILES = ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"];

/** Calques (id) visibles pour chaque fond de carte et thème. */
export function visibleLayers(basemap: BasemapId, theme: Theme): { base: string[]; labels: string[]; hillshade: number } {
  if (basemap === "none") return { base: [], labels: [], hillshade: 0 };
  if (basemap === "satellite") return { base: ["bm-sat"], labels: ["bm-dark-labels"], hillshade: 0 };
  const t = theme === "dark" ? "dark" : "light";
  return { base: [`bm-${t}`], labels: [`bm-${t}-labels`], hillshade: basemap === "relief" ? 0.9 : 0.3 };
}

export function attribution(basemap: BasemapId, amenities: boolean): string {
  const parts: string[] = [];
  if (basemap === "plan" || basemap === "relief") parts.push("Fond © Esri, HERE, Garmin, © OpenStreetMap contributors · Relief : Mapzen/AWS Terrain Tiles");
  if (basemap === "satellite") parts.push("Imagerie © Esri, Maxar, Earthstar Geographics · Étiquettes © Esri, HERE, Garmin");
  if (amenities) parts.push("Équipements © contributeurs OpenStreetMap (ODbL)");
  return parts.join(" · ");
}

/** Opacité des aplats de couleur : pleine sans fond de carte, réglable sinon. */
export function fillScale(basemap: BasemapId, opacity: number): number {
  return basemap === "none" ? 1 : Math.min(1, Math.max(0.15, opacity));
}
