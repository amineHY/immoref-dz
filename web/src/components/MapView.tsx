import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { NO_DATA_COLOR } from "../lib/color";
import { bboxIndex, type BBox } from "../lib/geo";
import type { Dataset, Selection, Theme } from "../lib/types";
import type { View } from "../lib/view";

export interface HoverInfo {
  kind: "wilaya" | "commune";
  id: string;
  x: number;
  y: number;
}

interface Props {
  ds: Dataset;
  view: View;
  selection: Selection;
  theme: Theme;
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

export function MapView({ ds, view, selection, theme, label, labels, onSelect, onClear, onHover, onReset, padding }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const bboxes = useRef<Map<string, BBox>>(new Map());
  const painted = useRef<{ w: Set<string>; c: Set<string> }>({ w: new Set(), c: new Set() });
  const hovered = useRef<{ src: string; id: string } | null>(null);
  const latest = useRef({ onSelect, onClear, onHover, padding, selection, ds });
  latest.current = { onSelect, onClear, onHover, padding, selection, ds };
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
        maxZoom: 12,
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
        const [wil, com] = await Promise.all([
          fetch(`${base}data/geo/wilayas.geojson`).then((r) => r.json()),
          fetch(`${base}data/geo/communes.geojson`).then((r) => r.json()),
        ]);
        if (disposed) return;
        bboxes.current = bboxIndex(com.features);
        map.addSource("wilayas", { type: "geojson", data: wil, promoteId: "id" });
        map.addSource("communes", { type: "geojson", data: com, promoteId: "id" });
        const color = ["coalesce", ["feature-state", "c"], NO_DATA_COLOR.dark];
        const hover = ["case", ["boolean", ["feature-state", "hover"], false], 1, 0.92];
        map.addLayer({
          id: "wilayas-fill",
          type: "fill",
          source: "wilayas",
          paint: {
            "fill-color": color as never,
            "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5.8, hover, 6.6, 0] as never,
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
            "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5.8, 0, 6.6, hover] as never,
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
          return { kind: "commune" as const, id, src: "communes" };
        }
        // Les autres wilayas restent cliquables : on change de région sans repasser par le pays entier.
        if (f.layer.id === "wilayas-fill" && id !== sel && (sel || zoom < COMMUNE_ZOOM + 0.2)) {
          return { kind: "wilaya" as const, id, src: "wilayas" };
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
      const hit = pick(e.point);
      setHover(hit);
      map.getCanvas().style.cursor = hit ? "pointer" : "";
      latest.current.onHover(hit ? { kind: hit.kind, id: hit.id, x: e.point.x, y: e.point.y } : null);
    });
    map.on("mouseout", () => {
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

  // Sélection : filtres, surbrillance et zoom
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const { wilaya, commune } = selection;
    map.setFilter("communes-fill", wilaya ? ["==", ["get", "w"], wilaya] : null);
    map.setFilter("communes-line", wilaya ? ["==", ["get", "w"], wilaya] : null);
    map.setFilter("selected-line", ["==", ["get", "id"], commune ?? ""]);
    map.setFilter("selected-wilaya-line", ["==", ["get", "id"], wilaya ?? ""]);
    // Le reste du pays reste visible mais atténué ; seule la wilaya choisie affiche ses communes.
    const hoverOp = ["boolean", ["feature-state", "hover"], false];
    const op = ["case", hoverOp, 1, 0.92];
    map.setPaintProperty("communes-fill", "fill-opacity", wilaya ? op : ["interpolate", ["linear"], ["zoom"], 5.8, 0, 6.6, op]);
    map.setPaintProperty(
      "wilayas-fill",
      "fill-opacity",
      wilaya
        ? ["case", ["==", ["get", "id"], wilaya], 0, ["case", hoverOp, 0.85, DIM_OPACITY]]
        : ["interpolate", ["linear"], ["zoom"], 5.8, op, 6.6, 0],
    );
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
      />
      {failed && (
        <div className="map-fallback" role="alert" data-testid="map-fallback">
          {labels.noWebgl}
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
      </div>
    </div>
  );
}

