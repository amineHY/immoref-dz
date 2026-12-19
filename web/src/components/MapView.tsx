import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { NO_DATA_COLOR } from "../lib/color";
import { AMENITY_COLOR, AMENITY_KINDS, attribution, DEM_TILES, RASTER_SOURCES, visibleLayers } from "../lib/basemap";
import { bboxIndex, type BBox } from "../lib/geo";
import type { AmenityKind, BasemapId, Dataset, Selection, Theme } from "../lib/types";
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
  basemap: BasemapId;
  /** multiplicateur d'opacité des aplats de couleur (1 = opaque) */
  fillScale: number;
  amenityKinds: AmenityKind[];
  amenityNames: Record<AmenityKind, string>;
  label: string;
  onSelect: (kind: "wilaya" | "commune", id: string) => void;
  onClear: () => void;
  onHover: (h: HoverInfo | null) => void;
  onReset: () => void;
  labels: { zoomIn: string; zoomOut: string; reset: string; controls: string; noWebgl: string };
  /** marges (px) laissées libres par les panneaux flottants */
  padding: { top: number; bottom: number; left: number; right: number };
}

const ALGERIA: BBox = [-8.7, 18.9, 12.0, 37.2];
const COMMUNE_ZOOM = 6.4;
const DIM_OPACITY = 0.38;

const THEME_PAINT = {
  dark: { bg: "#0b1220", line: "#0b1220", sel: "#ffffff" },
  light: { bg: "#eef2f8", line: "#ffffff", sel: "#0b1220" },
} as const;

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

export function MapView({ ds, view, selection, theme, basemap, fillScale, amenityKinds, amenityNames, label, labels, onSelect, onClear, onHover, onReset, padding }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const bboxes = useRef<Map<string, BBox>>(new Map());
  const painted = useRef<{ w: Set<string>; c: Set<string> }>({ w: new Set(), c: new Set() });
  const hovered = useRef<{ src: string; id: string } | null>(null);
  const latest = useRef({ onSelect, onClear, onHover, padding, selection, ds, fillScale, amenityKinds, amenityNames });
  latest.current = { onSelect, onClear, onHover, padding, selection, ds, fillScale, amenityKinds, amenityNames };
  const amenitiesLoaded = useRef(false);
  const [amenityTip, setAmenityTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Initialisation unique de la carte
  useEffect(() => {
    if (!box.current) return;
    if (!hasWebGL()) {
      setFailed(true);
      return;
    }
    let map: MLMap;
    try {
      map = new maplibregl.Map({
        container: box.current,
        style: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": THEME_PAINT.dark.bg } }] },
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
          id: "wilayas-line",
          type: "line",
          source: "wilayas",
          paint: { "line-color": THEME_PAINT.dark.line, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 8, 1.6] as never },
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
          paint: { "line-color": THEME_PAINT.dark.line, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.2, 10, 1] as never },
        });
        map.addLayer({
          id: "selected-line",
          type: "line",
          source: "communes",
          filter: ["==", ["get", "id"], ""],
          paint: { "line-color": THEME_PAINT.dark.sel, "line-width": 2.5 },
        });
        map.addLayer({
          id: "selected-wilaya-line",
          type: "line",
          source: "wilayas",
          filter: ["==", ["get", "id"], ""],
          paint: { "line-color": THEME_PAINT.dark.sel, "line-width": 2 },
        });
        for (const id of ["bm-light-labels", "bm-dark-labels"]) {
          map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" } });
        }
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
    map.on("click", (e) => {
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
    map.setPaintProperty("wilayas-line", "line-color", t.line);
    map.setPaintProperty("communes-line", "line-color", t.line);
    map.setPaintProperty("selected-line", "line-color", t.sel);
    map.setPaintProperty("selected-wilaya-line", "line-color", t.sel);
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
      <div className="map-attrib" data-testid="map-attrib">
        {attribution(basemap, amenityKinds.length > 0)}
      </div>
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
      </div>
    </div>
  );
}

