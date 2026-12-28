import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { NO_DATA_COLOR } from "../lib/color";
import { AMENITY_COLOR, AMENITY_KINDS, attribution, DEM_TILES, RASTER_SOURCES, visibleLayers } from "../lib/basemap";
import { ALGERIA_BBOX, bboxIndex, circlePolygon, featureAt, inBBox, type AreaFeature, type BBox } from "../lib/geo";
import type { AmenityKind, BasemapId, Dataset, Lang, Selection, Theme } from "../lib/types";
import { buildLabelFeatures } from "../lib/labels";
import { readStored, writeStored } from "../lib/storage";
import type { View } from "../lib/view";

export interface HoverInfo {
  kind: "wilaya" | "commune";
  id: string;
  /** nom porté par le fond de carte (utile quand la commune n'a pas de prix) */
  name: string;
  x: number;
  y: number;
}

interface Props {
  ds: Dataset;
  view: View;
  selection: Selection;
  theme: Theme;
  lang: Lang;
  basemap: BasemapId;
  /** multiplicateur d'opacité des aplats de couleur (1 = opaque) */
  fillScale: number;
  amenityKinds: AmenityKind[];
  /** Coordonnées GPS fournies par l'utilisateur, à projeter (nonce = re-déclenche). */
  coordRequest?: { lat: number; lng: number; nonce: number } | null;
  amenityNames: Record<AmenityKind, string>;
  label: string;
  onSelect: (kind: "wilaya" | "commune", id: string) => void;
  onClear: () => void;
  onHover: (h: HoverInfo | null) => void;
  onReset: () => void;
  /** Manipulation directe de la carte (pan/zoom utilisateur) : l'interface peut s'effacer. */
  onUserInteract?: () => void;
  /** Tap/clic sur la carte : l'interface masquée réapparaît. */
  onMapTap?: () => void;
  labels: {
    zoomIn: string;
    zoomOut: string;
    reset: string;
    controls: string;
    noWebgl: string;
    locate: string;
    locating: string;
    locateFound: string; // contient {name}
    locateOutside: string;
    locateDenied: string;
    locateUnavailable: string;
    locateTimeout: string;
    locateExplain: string;
    locateUse: string;
    locateRetry: string;
    locateClose: string;
    coordsFound: string; // contient {name}
    coordsOutside: string;
    coordsNoArea: string;
    attribution: string;
  };
  /** marges (px) laissées libres par les panneaux flottants */
  padding: { top: number; bottom: number; left: number; right: number };
}

const ALGERIA: BBox = [-8.7, 18.9, 12.0, 37.2];
const COMMUNE_ZOOM = 6.4;
const DIM_OPACITY = 0.38;

/**
 * Contours lisibles sur les aplats colorés : quasi-noir en clair, blanc cassé en sombre.
 * Hiérarchie wilaya > commune par l'épaisseur (layers) et l'opacité (ici),
 * pour voir d'un coup d'œil quand on change de commune ou de wilaya.
 */
const THEME_PAINT = {
  dark: { bg: "#0b1220", wilaya: "#f5f5f0", wilayaOpacity: 0.8, commune: "#f5f5f0", communeOpacity: 0.4, sel: "#ffffff", label: "#f8fafc", labelHalo: "rgba(11,18,32,0.85)" },
  light: { bg: "#eef2f8", wilaya: "#1a1a1a", wilayaOpacity: 0.85, commune: "#1a1a1a", communeOpacity: 0.45, sel: "#0b1220", label: "#111827", labelHalo: "rgba(255,255,255,0.9)" },
} as const;

/**
 * Étiquettes hiérarchiques : noms de wilayas au zoom moyen, noms de communes
 * au zoom fort. Les noms du fond Esri ne suffisent pas (rares, gris, aucune
 * commune) : on étiquette nos propres territoires, au-dessus des aplats.
 * Glyphes Noto Sans (latin + arabe) servis par OpenFreeMap, comme les tuiles
 * de fond sont servies par Esri ; plugin RTL chargé paresseusement pour
 * l'arabe (lettres liées, ordre droite-à-gauche).
 */
const GLYPHS_URL = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const WILAYA_LABEL_MINZOOM = 5.2;
const COMMUNE_LABEL_MINZOOM = 7.8;
let rtlPluginSet = false;
function ensureRtlPlugin() {
  if (rtlPluginSet) return;
  rtlPluginSet = true;
  try {
    void maplibregl.setRTLTextPlugin("https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.4.0/dist/mapbox-gl-rtl-text.js", true);
  } catch {
    /* arabe dégradé plutôt que carte cassée */
  }
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function toBounds(b: BBox): maplibregl.LngLatBoundsLike {
  return [
    [b[0], b[1]],
    [b[2], b[3]],
  ];
}

/** Opacités des aplats : la wilaya choisie s'efface au profit de ses communes, les autres s'estompent. */
function fillOpacities(wilaya: string | null, s: number) {
  const hov = ["boolean", ["feature-state", "hover"], false];
  const op = ["case", hov, Math.min(1, 0.92 * s + 0.1), 0.92 * s];
  return {
    communes: wilaya ? op : ["interpolate", ["linear"], ["zoom"], 5.8, 0, 6.6, op],
    wilayas: wilaya
      ? ["case", ["==", ["get", "id"], wilaya], 0, ["case", hov, 0.85 * s, DIM_OPACITY * s]]
      : ["interpolate", ["linear"], ["zoom"], 5.8, op, 6.6, 0],
  };
}

const EMPTY_FC = { type: "FeatureCollection", features: [] } as const;

export function MapView({ ds, view, selection, theme, lang, basemap, fillScale, amenityKinds, amenityNames, label, labels, onSelect, onClear, onHover, onReset, onUserInteract, onMapTap, padding, coordRequest }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const bboxes = useRef<Map<string, BBox>>(new Map());
  const painted = useRef<{ w: Set<string>; c: Set<string> }>({ w: new Set(), c: new Set() });
  const hovered = useRef<{ src: string; id: string } | null>(null);
  const latest = useRef({ onSelect, onClear, onHover, onUserInteract, onMapTap, padding, selection, ds, fillScale, amenityKinds, amenityNames });
  latest.current = { onSelect, onClear, onHover, onUserInteract, onMapTap, padding, selection, ds, fillScale, amenityKinds, amenityNames };
  const amenitiesLoaded = useRef(false);
  const areas = useRef<{ communes: AreaFeature[]; wilayas: AreaFeature[]; wilayaBoxes: Map<string, BBox> }>({ communes: [], wilayas: [], wilayaBoxes: new Map() });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<{ text: string; kind: "info" | "error" | "prompt" } | null>(null);
  const [amenityTip, setAmenityTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [attribOpen, setAttribOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  // Initialisation unique de la carte
  useEffect(() => {
    if (!box.current) return;
    if (!hasWebGL()) {
      setFailed(true);
      return;
    }
    ensureRtlPlugin();
    let map: MLMap;
    try {
      map = new maplibregl.Map({
        container: box.current,
        style: { version: 8, glyphs: GLYPHS_URL, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": THEME_PAINT.dark.bg } }] },
        bounds: toBounds(ALGERIA),
        fitBoundsOptions: { padding: latest.current.padding },
        attributionControl: false,
        maxZoom: 14,
        minZoom: 3,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
      });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    // Exposés pour les tests E2E (niveau de zoom, projection) ; sans effet fonctionnel.
    const el = box.current as (HTMLDivElement & { __map?: MLMap }) | null;
    if (el) {
      el.__map = map;
      map.on("zoomend", () => (el.dataset.zoom = map.getZoom().toFixed(2)));
    }

    const base = import.meta.env.BASE_URL;
    let disposed = false;

    map.on("load", async () => {
      try {
        for (const [id, src] of Object.entries(RASTER_SOURCES)) {
          map.addSource(id, { type: "raster", tiles: src.tiles, tileSize: 256, maxzoom: src.maxzoom });
        }
        map.addSource("dem", { type: "raster-dem", tiles: DEM_TILES, tileSize: 256, maxzoom: 12, encoding: "terrarium" });
        for (const id of ["bm-light", "bm-dark", "bm-sat"]) {
          map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" } });
        }
        map.addLayer({
          id: "bm-hillshade",
          type: "hillshade",
          source: "dem",
          layout: { visibility: "none" },
          paint: { "hillshade-exaggeration": 0.3, "hillshade-shadow-color": "#1f2937", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#6b7280" },
        });
        const [wil, com] = await Promise.all([
          fetch(`${base}data/geo/wilayas.geojson`).then((r) => r.json()),
          fetch(`${base}data/geo/communes.geojson`).then((r) => r.json()),
        ]);
        if (disposed) return;
        bboxes.current = bboxIndex(com.features);
        areas.current = { communes: com.features, wilayas: wil.features, wilayaBoxes: bboxIndex(wil.features) };
        map.addSource("wilayas", { type: "geojson", data: wil, promoteId: "id" });
        map.addSource("communes", { type: "geojson", data: com, promoteId: "id" });
        const color = ["coalesce", ["feature-state", "c"], NO_DATA_COLOR.dark];
        const init = fillOpacities(latest.current.selection.wilaya, latest.current.fillScale);
        map.addLayer({
          id: "wilayas-fill",
          type: "fill",
          source: "wilayas",
          paint: {
            "fill-color": color as never,
            "fill-opacity": init.wilayas as never,
          },
        });
        map.addLayer({
          id: "communes-fill",
          type: "fill",
          source: "communes",
          minzoom: COMMUNE_ZOOM - 0.4,
          paint: {
            "fill-color": color as never,
            "fill-opacity": init.communes as never,
          },
        });
        map.addLayer({
          id: "communes-line",
          type: "line",
          source: "communes",
          minzoom: COMMUNE_ZOOM - 0.4,
          paint: {
            "line-color": THEME_PAINT.dark.commune,
            "line-opacity": THEME_PAINT.dark.communeOpacity,
            "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.4, 10, 1.1, 13, 1.6] as never,
          },
        });
        // Contour wilaya après les communes : sinon leur remplissage le masque au zoom.
        map.addLayer({
          id: "wilayas-line",
          type: "line",
          source: "wilayas",
          paint: {
            "line-color": THEME_PAINT.dark.wilaya,
            "line-opacity": THEME_PAINT.dark.wilayaOpacity,
            "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.8, 8, 1.8, 11, 2.4] as never,
          },
        });
        map.addLayer({
          id: "selected-line",
          type: "line",
          source: "communes",
          filter: ["==", ["get", "id"], ""],
          // Double trait (gap) : la sélection reste distincte des contours noirs ordinaires.
          paint: { "line-color": THEME_PAINT.dark.sel, "line-width": 2, "line-gap-width": 2 },
        });
        map.addLayer({
          id: "selected-wilaya-line",
          type: "line",
          source: "wilayas",
          filter: ["==", ["get", "id"], ""],
          paint: { "line-color": THEME_PAINT.dark.sel, "line-width": 1.8, "line-gap-width": 2.2 },
        });
        for (const id of ["bm-light-labels", "bm-dark-labels"]) {
          map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" } });
        }
        // Étiquettes au-dessus des aplats, des contours et des noms du fond.
        const nameAr = new Map([...latest.current.ds.wilayaByCode.values()].map((w) => [w.code, w.nameAr]));
        map.addSource("wilaya-labels", { type: "geojson", data: buildLabelFeatures(wil.features, nameAr) as never });
        map.addSource("commune-labels", { type: "geojson", data: buildLabelFeatures(com.features) as never });
        map.addLayer({
          id: "commune-labels",
          type: "symbol",
          source: "commune-labels",
          minzoom: COMMUNE_LABEL_MINZOOM,
          layout: {
            "text-field": ["get", "n"],
            "text-font": ["Noto Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 7.8, 9.5, 10, 11, 12.5, 12.5],
            "text-max-width": 9,
            "text-padding": 2,
            "text-allow-overlap": false,
            "symbol-sort-key": ["get", "s"],
          },
          paint: {
            "text-color": THEME_PAINT.dark.label,
            "text-halo-color": THEME_PAINT.dark.labelHalo,
            "text-halo-width": 1.4,
            "text-opacity": ["interpolate", ["linear"], ["zoom"], COMMUNE_LABEL_MINZOOM, 0, COMMUNE_LABEL_MINZOOM + 0.5, 1],
          },
        } as never);
        map.addLayer({
          id: "wilaya-labels",
          type: "symbol",
          source: "wilaya-labels",
          minzoom: WILAYA_LABEL_MINZOOM,
          maxzoom: 10.6,
          layout: {
            "text-field": ["get", "n"],
            "text-font": ["Noto Sans Bold"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 5.2, 10, 7, 13, 9, 15],
            "text-max-width": 10,
            "text-padding": 3,
            "text-allow-overlap": false,
            "symbol-sort-key": ["get", "s"],
          },
          paint: {
            "text-color": THEME_PAINT.dark.label,
            "text-halo-color": THEME_PAINT.dark.labelHalo,
            "text-halo-width": 1.6,
            // Apparaît en zoomant, s'efface quand les communes prennent le relais.
            "text-opacity": ["interpolate", ["linear"], ["zoom"], WILAYA_LABEL_MINZOOM, 0, WILAYA_LABEL_MINZOOM + 0.6, 1, 9.9, 1, 10.6, 0],
          },
        } as never);
        map.addSource("amenities", { type: "geojson", data: EMPTY_FC as never });
        for (const kind of AMENITY_KINDS) {
          map.addLayer({
            id: `amenity-${kind}`,
            type: "circle",
            source: "amenities",
            filter: ["==", ["get", "k"], kind],
            layout: { visibility: "none" },
            paint: {
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 1.1, 8, 2.4, 12, 5.5] as never,
              "circle-color": AMENITY_COLOR[kind],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 0, 9, 0.8] as never,
              "circle-opacity": 0.9,
            },
          });
        }
        map.addSource("me", { type: "geojson", data: EMPTY_FC as never });
        map.addLayer({ id: "me-accuracy", type: "fill", source: "me", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#2563eb", "fill-opacity": 0.15, "fill-outline-color": "#2563eb" } });
        map.addLayer({
          id: "me-dot",
          type: "circle",
          source: "me",
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-radius": 8, "circle-color": "#2563eb", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
        });
        map.addSource("pin", { type: "geojson", data: EMPTY_FC as never });
        map.addLayer({
          id: "pin-halo",
          type: "circle",
          source: "pin",
          paint: { "circle-radius": 16, "circle-color": "#dc2626", "circle-opacity": 0.25 },
        });
        map.addLayer({
          id: "pin-dot",
          type: "circle",
          source: "pin",
          paint: { "circle-radius": 8, "circle-color": "#dc2626", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
        });
        setReady(true);
      } catch {
        if (!disposed) setFailed(true);
      }
    });

    const pick = (point: maplibregl.Point) => {
      const layers = ["communes-fill", "wilayas-fill"].filter((l) => map.getLayer(l));
      const feats = map.queryRenderedFeatures(point, { layers });
      const sel = latest.current.selection.wilaya;
      const zoom = map.getZoom();
      for (const f of feats) {
        const id = String(f.properties?.id ?? f.id ?? "");
        if (f.layer.id === "communes-fill" && (sel || zoom >= COMMUNE_ZOOM - 0.4)) {
          if (sel && f.properties?.w !== sel) continue;
          return { kind: "commune" as const, id, src: "communes", name: String(f.properties?.n ?? "") };
        }
        // Les autres wilayas restent cliquables : on change de région sans repasser par le pays entier.
        if (f.layer.id === "wilayas-fill" && id !== sel && (sel || zoom < COMMUNE_ZOOM + 0.2)) {
          return { kind: "wilaya" as const, id, src: "wilayas", name: String(f.properties?.n ?? "") };
        }
      }
      return null;
    };

    const setHover = (h: { src: string; id: string } | null) => {
      const prev = hovered.current;
      if (prev && (!h || prev.src !== h.src || prev.id !== h.id)) {
        map.setFeatureState({ source: prev.src, id: prev.id }, { hover: false });
      }
      if (h) map.setFeatureState({ source: h.src, id: h.id }, { hover: true });
      hovered.current = h;
    };

    map.on("mousemove", (e) => {
      const amLayers = latest.current.amenityKinds.map((k) => `amenity-${k}`).filter((l) => map.getLayer(l));
      const am = amLayers.length
        ? map.queryRenderedFeatures([[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]], { layers: amLayers })[0]
        : undefined;
      if (am) {
        const kind = am.properties?.k as AmenityKind;
        const kindName = latest.current.amenityNames[kind] ?? "";
        const name = String(am.properties?.n ?? "");
        setAmenityTip({ x: e.point.x, y: e.point.y, text: name ? `${name} · ${kindName}` : kindName });
        setHover(null);
        latest.current.onHover(null);
        return;
      } else {
        setAmenityTip(null);
      }
      const hit = pick(e.point);
      setHover(hit);
      map.getCanvas().style.cursor = hit ? "pointer" : "";
      latest.current.onHover(hit ? { kind: hit.kind, id: hit.id, name: hit.name, x: e.point.x, y: e.point.y } : null);
    });
    map.on("mouseout", () => {
      setAmenityTip(null);
      setHover(null);
      latest.current.onHover(null);
    });
    // Seuls les mouvements déclenchés par l'utilisateur (originalEvent) effacent
    // l'interface ; les fitBounds programmatiques de sélection la laissent en place.
    map.on("movestart", (e) => {
      if (e.originalEvent) latest.current.onUserInteract?.();
    });
    map.on("click", (e) => {
      latest.current.onMapTap?.();
      const hit = pick(e.point);
      if (hit) latest.current.onSelect(hit.kind, hit.id);
      else latest.current.onClear();
    });

    return () => {
      disposed = true;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Couleurs (feature-state) selon la vue
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const noData = NO_DATA_COLOR[theme];
    const paintSet = (src: "wilayas" | "communes", values: Map<string, number>, scale: View["wilayaScale"], ids: Set<string>) => {
      for (const id of ids) {
        if (!values.has(id)) map.setFeatureState({ source: src, id }, { c: noData });
      }
      const next = new Set<string>();
      for (const [id, v] of values) {
        map.setFeatureState({ source: src, id }, { c: scale ? scale.color(v) : noData });
        next.add(id);
      }
      return next;
    };
    const scope = selection.wilaya;
    const communeValues = new Map<string, number>();
    for (const [id, v] of view.communeValues) {
      if (!scope || ds.communes[id]?.w === scope) communeValues.set(id, v);
    }
    // On remet à « sans donnée » tout ce qui était coloré avant, puis on repeint.
    painted.current.w = paintSet("wilayas", view.wilayaValues, view.wilayaScale, painted.current.w);
    painted.current.c = paintSet("communes", communeValues, view.communeScale, painted.current.c);
  }, [view, ready, theme, selection.wilaya, ds]);

  // Thème : fond, traits, couleur « sans donnée »
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const t = THEME_PAINT[theme];
    map.setPaintProperty("bg", "background-color", t.bg);
    map.setPaintProperty("wilayas-line", "line-color", t.wilaya);
    map.setPaintProperty("wilayas-line", "line-opacity", t.wilayaOpacity);
    map.setPaintProperty("communes-line", "line-color", t.commune);
    map.setPaintProperty("communes-line", "line-opacity", t.communeOpacity);
    map.setPaintProperty("selected-line", "line-color", t.sel);
    map.setPaintProperty("selected-wilaya-line", "line-color", t.sel);
    for (const id of ["wilaya-labels", "commune-labels"]) {
      map.setPaintProperty(id, "text-color", t.label);
      map.setPaintProperty(id, "text-halo-color", t.labelHalo);
    }
    const color = ["coalesce", ["feature-state", "c"], NO_DATA_COLOR[theme]];
    map.setPaintProperty("wilayas-fill", "fill-color", color);
    map.setPaintProperty("communes-fill", "fill-color", color);
  }, [theme, ready]);

  // Opacité des aplats : dépend de la sélection (wilaya atténuée) et du réglage utilisateur
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const o = fillOpacities(selection.wilaya, fillScale);
    map.setPaintProperty("communes-fill", "fill-opacity", o.communes as never);
    map.setPaintProperty("wilayas-fill", "fill-opacity", o.wilayas as never);
  }, [selection.wilaya, fillScale, ready]);

  // Fond de carte (plan / relief / satellite / aucun)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const v = visibleLayers(basemap, theme);
    for (const id of ["bm-light", "bm-dark", "bm-sat"]) map.setLayoutProperty(id, "visibility", v.base.includes(id) ? "visible" : "none");
    for (const id of ["bm-light-labels", "bm-dark-labels"]) map.setLayoutProperty(id, "visibility", v.labels.includes(id) ? "visible" : "none");
    map.setLayoutProperty("bm-hillshade", "visibility", v.hillshade > 0 ? "visible" : "none");
    if (v.hillshade > 0) map.setPaintProperty("bm-hillshade", "hillshade-exaggeration", v.hillshade);
  }, [basemap, theme, ready]);

  // Équipements : chargés à la première activation seulement (≈ 2,5 Mo)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const k of AMENITY_KINDS) map.setLayoutProperty(`amenity-${k}`, "visibility", amenityKinds.includes(k) ? "visible" : "none");
    if (amenityKinds.length && !amenitiesLoaded.current) {
      amenitiesLoaded.current = true;
      fetch(`${import.meta.env.BASE_URL}data/amenities.geojson`)
        .then((r) => r.json())
        .then((data) => (map.getSource("amenities") as maplibregl.GeoJSONSource | undefined)?.setData(data))
        .catch(() => {
          amenitiesLoaded.current = false;
        });
    }
  }, [amenityKinds, ready]);

  // Sélection : filtres, surbrillance et zoom
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const { wilaya, commune } = selection;
    map.setFilter("communes-fill", wilaya ? ["==", ["get", "w"], wilaya] : null);
    map.setFilter("communes-line", wilaya ? ["==", ["get", "w"], wilaya] : null);
    map.setFilter("commune-labels", wilaya ? ["==", ["get", "w"], wilaya] : null);
    map.setFilter("selected-line", ["==", ["get", "id"], commune ?? ""]);
    map.setFilter("selected-wilaya-line", ["==", ["get", "id"], wilaya ?? ""]);
    map.setLayerZoomRange("communes-fill", wilaya ? 0 : COMMUNE_ZOOM - 0.4, 24);
    map.setLayerZoomRange("communes-line", wilaya ? 0 : COMMUNE_ZOOM - 0.4, 24);

    const pad = latest.current.padding;
    if (commune && bboxes.current.has(commune)) {
      map.fitBounds(toBounds(bboxes.current.get(commune) as BBox), { padding: pad, maxZoom: 11, duration: 800 });
    } else if (wilaya) {
      const w = latest.current.ds.wilayaByCode.get(wilaya);
      if (w) map.fitBounds(toBounds(w.bbox), { padding: pad, maxZoom: 9, duration: 800 });
    } else {
      map.fitBounds(toBounds(ALGERIA), { padding: pad, duration: 800 });
    }
  }, [selection.wilaya, selection.commune, ready]);

  // Langue des étiquettes : wilayas en arabe si l'interface est en arabe
  // (nom arabe connu), communes en français (seul nom porté par les données).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setLayoutProperty(
      "wilaya-labels",
      "text-field",
      lang === "ar" ? ["case", ["!=", ["get", "na"], ""], ["get", "na"], ["get", "n"]] : ["get", "n"],
    );
  }, [lang, ready]);

  const say = (text: string, kind: "info" | "error" | "prompt" = "info") => {
    clearTimeout(toastTimer.current);
    setToast({ text, kind });
    // Les messages d'erreur/explication laissent le temps de lire et d'agir,
    // puis s'effacent seuls pour ne pas masquer la carte.
    toastTimer.current = setTimeout(() => setToast(null), kind === "info" ? 7000 : 12000);
  };
  const dismissToast = () => {
    clearTimeout(toastTimer.current);
    setToast(null);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  /**
   * Projette un point (GPS ou coordonnées collées) sur le référentiel :
   * détecte la commune/wilaya par point-dans-polygone et ouvre sa fiche.
   */
  const projectPoint = (lng: number, lat: number, found: string, outside: string, noArea: string) => {
    const map = mapRef.current;
    if (!map) return;
    if (!inBBox(ALGERIA_BBOX, lng, lat)) {
      map.flyTo({ center: [lng, lat], zoom: 8, duration: 900 });
      return say(outside, "error");
    }
    const { ds, selection: sel } = latest.current;
    const commune = featureAt(areas.current.communes, bboxes.current, lng, lat);
    const wilayaId = commune?.properties?.w ?? featureAt(areas.current.wilayas, areas.current.wilayaBoxes, lng, lat)?.properties?.id;
    const communeId = commune?.properties?.id;
    const priced = communeId != null && ds.communes[communeId] != null;
    const target = priced ? { kind: "commune" as const, id: communeId } : wilayaId ? { kind: "wilaya" as const, id: wilayaId } : null;
    if (!target) {
      map.flyTo({ center: [lng, lat], zoom: 10, duration: 900 });
      return say(noArea, "error");
    }
    const unchanged = target.kind === "commune" ? sel.commune === target.id : sel.wilaya === target.id && !sel.commune;
    if (!unchanged) latest.current.onSelect(target.kind, target.id);
    // Après le zoom de sélection (fitBounds), recentrer sur le point exact.
    setTimeout(() => mapRef.current?.flyTo({ center: [lng, lat], zoom: Math.max(mapRef.current.getZoom(), 11), duration: 700 }), unchanged ? 0 : 850);
    const place = (priced ? ds.communes[communeId as string]?.n : undefined) || commune?.properties?.n || ds.wilayaByCode.get(wilayaId ?? "")?.name || "";
    say(found.replace("{name}", place));
  };

  // Coordonnées GPS collées par l'utilisateur : marqueur rouge + projection.
  const lastCoordNonce = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !coordRequest || coordRequest.nonce === lastCoordNonce.current) return;
    lastCoordNonce.current = coordRequest.nonce;
    const { lat, lng } = coordRequest;
    (map.getSource("pin") as maplibregl.GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lng, lat] } }],
    } as never);
    if (box.current) {
      box.current.dataset.pinned = "true";
      box.current.dataset.pinLat = String(lat);
      box.current.dataset.pinLng = String(lng);
    }
    projectPoint(lng, lat, labels.coordsFound, labels.coordsOutside, labels.coordsNoArea);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordRequest, ready]);

  /** Position GPS -> point bleu sur la carte, puis sélection de la commune (ou wilaya) où l'on se trouve. */
  const requestLocate = () => {
    const map = mapRef.current;
    if (!map || !map.getSource("me")) return;
    if (!navigator.geolocation) return say(labels.locateUnavailable, "error");
    setLocating(true);
    clearTimeout(toastTimer.current);
    setToast({ text: labels.locating, kind: "info" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const { longitude: lng, latitude: lat, accuracy } = coords;
        (map.getSource("me") as maplibregl.GeoJSONSource).setData({
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: circlePolygon(lng, lat, Math.min(accuracy || 0, 5000)) } },
            { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lng, lat] } },
          ],
        } as never);
        if (box.current) box.current.dataset.located = "true";
        projectPoint(lng, lat, labels.locateFound, labels.locateOutside, labels.locateOutside);
      },
      (err) => {
        setLocating(false);
        say(
          err.code === err.PERMISSION_DENIED
            ? labels.locateDenied
            : err.code === err.TIMEOUT
              ? labels.locateTimeout
              : labels.locateUnavailable,
          "error",
        );
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  };

  /**
   * Premier tap : micro-explication avant la demande système, pour que
   * l'autorisation ne tombe pas sans contexte. Ensuite, demande directe
   * (mémorisé ; en mémoire pour la session si localStorage est indisponible).
   */
  const locate = () => {
    if (readStored("immoref.locateExplained") !== "1") return say(labels.locateExplain, "prompt");
    requestLocate();
  };
  const confirmLocate = () => {
    writeStored("immoref.locateExplained", "1");
    requestLocate();
  };

  return (
    <div className="map-wrap">
      <div
        ref={box}
        className="map"
        role="application"
        aria-label={label}
        data-testid="map"
        data-ready={ready ? "true" : "false"}
        data-wilaya={selection.wilaya ?? ""}
        data-basemap={basemap}
      />
      {amenityTip && (
        <div className="tooltip" style={{ left: amenityTip.x + 12, top: amenityTip.y + 12 }} role="tooltip" data-testid="amenity-tip">
          {amenityTip.text}
        </div>
      )}
      {failed && (
        <div className="map-fallback" role="alert" data-testid="map-fallback">
          {labels.noWebgl}
        </div>
      )}
      <div className={`map-attrib${attribOpen ? " open" : ""}`} data-testid="map-attrib">
        <button
          type="button"
          className="attrib-btn"
          aria-expanded={attribOpen}
          aria-label={labels.attribution}
          title={labels.attribution}
          data-testid="attrib-toggle"
          onClick={() => setAttribOpen((o) => !o)}
        >
          ⓘ
        </button>
        {attribOpen && <span className="attrib-text">{attribution(basemap, amenityKinds.length > 0)}</span>}
      </div>
      {toast && (
        <div
          className={`map-toast${toast.kind !== "info" ? ` ${toast.kind}` : ""}`}
          role="status"
          aria-live="polite"
          data-testid="locate-toast"
        >
          <p>{toast.text}</p>
          {toast.kind !== "info" && (
            <div className="map-toast-actions">
              <button type="button" className="toast-primary" onClick={toast.kind === "prompt" ? confirmLocate : requestLocate} data-testid="locate-retry">
                {toast.kind === "prompt" ? labels.locateUse : labels.locateRetry}
              </button>
              <button type="button" onClick={dismissToast} aria-label={labels.locateClose} data-testid="locate-close">
                {labels.locateClose}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="map-controls" role="group" aria-label={labels.controls}>
        <button type="button" onClick={() => mapRef.current?.zoomIn({ duration: 250 })} aria-label={labels.zoomIn} title={labels.zoomIn} data-testid="zoom-in">
          +
        </button>
        <button type="button" onClick={() => mapRef.current?.zoomOut({ duration: 250 })} aria-label={labels.zoomOut} title={labels.zoomOut} data-testid="zoom-out">
          −
        </button>
        <button
          type="button"
          onClick={() => {
            onReset();
            mapRef.current?.fitBounds(toBounds(ALGERIA), { padding: latest.current.padding, duration: 800 });
          }}
          aria-label={labels.reset}
          title={labels.reset}
          data-testid="zoom-reset"
        >
          ⌂
        </button>
        <button type="button" onClick={locate} disabled={!ready || locating} aria-label={labels.locate} title={labels.locate} className={locating ? "busy" : ""} data-testid="locate">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="7" />
            <circle cx="12" cy="12" r="2.5" fill="currentColor" />
            <path d="M12 1v4M12 19v4M1 12h4M19 12h4" />
          </svg>
        </button>
      </div>
    </div>
  );
}

