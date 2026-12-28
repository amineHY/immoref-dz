import { describe, expect, it, vi } from "vitest";
import { bboxIndex, circlePolygon, featureAt, inBBox, pointInGeometry, ALGERIA_BBOX } from "../src/lib/geo";
import { attribution, fillScale, visibleLayers } from "../src/lib/basemap";
import { buildScale, rampColor, RAMP } from "../src/lib/color";
import { rowsToCsv } from "../src/lib/csv";
import { fmtCompact, fmtPct, fmtRange, normalize } from "../src/lib/format";
import { DICTS, translate } from "../src/lib/i18n";
import { estimate, hasData, measureOf, pctDiff, rangeFor, valueFor } from "../src/lib/query";
import { buildSearchIndex, search } from "../src/lib/search";
import { decodeState, DEFAULT_STATE, encodeState } from "../src/lib/urlState";
import { communeRows, computeView, nationalValue, wilayaRows } from "../src/lib/view";
import { buildLabelFeatures, labelPoint } from "../src/lib/labels";
import { readStored, writeStored } from "../src/lib/storage";
import { parseCoordinates } from "../src/lib/coords";
import { sampleDataset } from "./fixtures";

// zones : centre-ville, résidentielle, périphérique, éloignement
const V = [100, 200, 50, 150, null, null, 10, 30];

describe("query", () => {
  it("lit la fourchette d'une zone", () => {
    expect(rangeFor(V, "centre_ville")).toEqual({ lo: 100, hi: 200 });
    expect(rangeFor(V, "peripherique")).toEqual({ lo: null, hi: null });
  });
  it("calcule l'enveloppe pour « toutes zones »", () => {
    expect(rangeFor(V, "all")).toEqual({ lo: 10, hi: 200 });
  });
  it("gère l'absence de valeurs", () => {
    expect(rangeFor(undefined, "all")).toEqual({ lo: null, hi: null });
    expect(hasData(undefined, "all")).toBe(false);
    expect(hasData(V, "peripherique")).toBe(false);
    expect(hasData(V, "all")).toBe(true);
  });
  it("choisit la mesure avec repli si une borne manque", () => {
    expect(measureOf({ lo: 10, hi: 30 }, "mid")).toBe(20);
    expect(measureOf({ lo: 10, hi: 30 }, "lo")).toBe(10);
    expect(measureOf({ lo: null, hi: 30 }, "lo")).toBe(30);
    expect(measureOf({ lo: 10, hi: null }, "hi")).toBe(10);
    expect(measureOf({ lo: null, hi: null }, "mid")).toBeNull();
  });
  it("valueFor combine zone et mesure", () => {
    expect(valueFor(V, { zone: "residentielle", measure: "hi" })).toBe(150);
  });
  it("pctDiff et estimate", () => {
    expect(pctDiff(150, 100)).toBe(50);
    expect(pctDiff(50, 100)).toBe(-50);
    expect(pctDiff(1, 0)).toBeNull();
    expect(pctDiff(null, 5)).toBeNull();
    expect(estimate({ lo: 10, hi: 20 }, 50)).toEqual({ lo: 500, hi: 1000 });
    expect(estimate({ lo: 10, hi: 20 }, -1)).toEqual({ lo: null, hi: null });
    expect(estimate({ lo: null, hi: 20 }, 2)).toEqual({ lo: null, hi: 40 });
  });
});

describe("color", () => {
  it("interpole aux extrémités de la rampe", () => {
    expect(rampColor(0)).toBe(RAMP[0]);
    expect(rampColor(1)).toBe(RAMP[RAMP.length - 1]);
    expect(rampColor(-5)).toBe(RAMP[0]);
    expect(rampColor(NaN)).toBe(RAMP[0]);
    expect(rampColor(0.5)).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("construit une échelle par rang robuste aux extrêmes", () => {
    const s = buildScale([1, 2, 3, 4, 1_000_000])!;
    expect(s.t(1)).toBe(0);
    expect(s.t(1_000_000)).toBe(1);
    expect(s.t(3)).toBeCloseTo(0.5);
    expect(s.ticks).toEqual([1, 2, 3, 4, 1_000_000]);
  });
  it("traite les valeurs égales avec un même rang et le cas dégénéré", () => {
    const s = buildScale([5, 5, 5])!;
    expect(s.t(5)).toBeCloseTo(0.5);
    expect(buildScale([7])!.t(7)).toBe(0.5);
    expect(buildScale([])).toBeNull();
    expect(buildScale([NaN])).toBeNull();
  });
});

describe("format", () => {
  it("formate en compact", () => {
    expect(fmtCompact(850)).toBe("850");
    expect(fmtCompact(45_000)).toMatch(/^45 k$/);
    expect(fmtCompact(2_500_000)).toMatch(/^2,5 M$/);
    expect(fmtCompact(3_000_000_000)).toMatch(/Md$/);
  });
  it("formate les fourchettes", () => {
    expect(fmtRange({ lo: null, hi: null })).toBe("—");
    expect(fmtRange({ lo: 5, hi: 5 })).toBe("5");
    expect(fmtRange({ lo: null, hi: 5 })).toBe("≤ 5");
    expect(fmtRange({ lo: 5, hi: null })).toBe("≥ 5");
    expect(fmtRange({ lo: 1000, hi: 2000 }, "en", true)).toContain("–");
  });
  it("formate les pourcentages", () => {
    expect(fmtPct(12.4)).toBe("+12 %");
    expect(fmtPct(-7)).toBe("−7 %");
    expect(fmtPct(null)).toBe("—");
  });
  it("normalise le texte de recherche", () => {
    expect(normalize("  Béjaïa – Sidi M'Hamed ")).toBe("bejaia sidi m hamed");
  });
});

describe("urlState", () => {
  it("l'état par défaut donne un fragment vide", () => {
    expect(encodeState(DEFAULT_STATE)).toBe("");
  });
  it("aller-retour", () => {
    const s = {
      filters: { nature: "collectif", type: "standing", zone: "centre_ville" as const, measure: "hi" as const },
      selection: { wilaya: "DZ-16", commune: "abc123" },
    };
    expect(decodeState(encodeState(s))).toEqual(s);
  });
  it("ignore les valeurs invalides", () => {
    const s = decodeState("#z=nimporte&m=zzz&w=DZ-999&c=<script>");
    expect(s.filters.zone).toBe("all");
    expect(s.filters.measure).toBe("mid");
    expect(s.selection).toEqual({ wilaya: null, commune: null });
  });
  it("corrige un type incohérent avec la nature", () => {
    const valid = (n: string, t: string) => n === "individuel" && t === "economique";
    const s = decodeState("#n=collectif&t=zzz", valid);
    expect(s.filters.nature).toBe("collectif");
    expect(s.filters.type).toBe("");
  });
});

describe("search", () => {
  const idx = buildSearchIndex(sampleDataset());
  it("trouve par préfixe sans accents", () => {
    expect(search(idx, "bejaia")[0]).toMatchObject({ kind: "wilaya", id: "DZ-06" });
  });
  it("trouve par numéro de wilaya et en arabe", () => {
    expect(search(idx, "16")[0].id).toBe("DZ-16");
    expect(search(idx, "الجزائر")[0].id).toBe("DZ-16");
  });
  it("retourne les communes et respecte la limite", () => {
    const hits = search(idx, "sidi", 1);
    expect(hits).toHaveLength(1);
    expect(hits[0].kind).toBe("commune");
  });
  it("renvoie vide pour requête vide ou inconnue", () => {
    expect(search(idx, "  ")).toEqual([]);
    expect(search(idx, "zzzzzz")).toEqual([]);
  });
});

describe("view", () => {
  const ds = sampleDataset();
  const f = { nature: "individuel", type: "economique", zone: "all" as const, measure: "mid" as const };
  it("calcule les valeurs et l'échelle", () => {
    const v = computeView(ds, f, null);
    expect(v.series).toBe(0);
    expect(v.communeValues.size).toBe(4);
    expect(v.wilayaValues.get("DZ-16")).toBeGreaterThan(v.wilayaValues.get("DZ-06")!);
    expect(v.communeScale).not.toBeNull();
  });
  it("restreint l'échelle des communes à la wilaya sélectionnée", () => {
    const national = computeView(ds, f, null).communeScale!;
    const local = computeView(ds, f, "DZ-06").communeScale!;
    expect(local.max).toBeLessThan(national.max);
  });
  it("classe wilayas et communes par valeur décroissante", () => {
    const v = computeView(ds, f, null);
    const w = wilayaRows(ds, f, v);
    expect(w.map((r) => r.id)).toEqual(["DZ-16", "DZ-06"]);
    const c = communeRows(ds, f, v, "DZ-16");
    expect(c[0].value).toBeGreaterThanOrEqual(c[c.length - 1].value);
    expect(c.some((r) => !r.onMap)).toBe(true);
  });
  it("renvoie une vue vide pour une série inconnue", () => {
    const v = computeView(ds, { ...f, type: "inconnu" }, null);
    expect(v.series).toBeNull();
    expect(wilayaRows(ds, { ...f, type: "inconnu" }, v)).toEqual([]);
  });
  it("médiane nationale", () => {
    expect(nationalValue(ds, f, 0)).toBe(120);
    expect(nationalValue(ds, f, null)).toBeNull();
  });
});

describe("csv & i18n", () => {
  it("échappe le CSV et ajoute le BOM", () => {
    const csv = rowsToCsv(
      [{ id: "1", label: 'Sidi "X"; Y', wilaya: "DZ-16", range: { lo: 1, hi: null }, value: 1.4, onMap: true }],
      () => "Alger",
      "DA/m²",
    );
    expect(csv.startsWith("\ufeffwilaya;lieu")).toBe(true);
    expect(csv).toContain('"Sidi ""X""; Y"');
    expect(csv.trim().endsWith(";1")).toBe(true);
  });
  it("traduit avec repli et variables", () => {
    expect(translate("en", "panel.ranking.communes", { name: "Alger" })).toBe("Communes of Alger");
    expect(translate("ar", "legend.note")).not.toBe(translate("en", "legend.note"));
    expect(translate("fr", "cle.inconnue")).toBe("cle.inconnue");
  });
  it("FR, EN et AR définissent exactement les mêmes clés", () => {
    const keys = (lang: keyof typeof DICTS) => Object.keys(DICTS[lang]).sort();
    expect(keys("en")).toEqual(keys("fr"));
    expect(keys("ar")).toEqual(keys("fr"));
  });
  it("chaque traduction garde les variables du français, sans texte vide", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const lang of ["en", "ar"] as const) {
      for (const [k, fr] of Object.entries(DICTS.fr)) {
        const s = DICTS[lang][k as keyof typeof DICTS.fr];
        expect(s.trim(), `${lang}:${k}`).not.toBe("");
        expect(vars(s), `${lang}:${k}`).toEqual(vars(fr));
      }
    }
  });
  it("l'arabe est réellement traduit (pas de repli français ou anglais recopié)", () => {
    const latinOnly = Object.entries(DICTS.ar).filter(([k, s]) => k !== "app.title" && !/[\u0600-\u06FF]/.test(s));
    expect(latinOnly).toEqual([]);
  });
});

describe("basemap", () => {
  it("choisit les calques selon le fond et le thème", () => {
    expect(visibleLayers("plan", "light")).toEqual({ base: ["bm-light"], labels: ["bm-light-labels"], hillshade: 0.3 });
    expect(visibleLayers("relief", "dark").hillshade).toBe(0.9);
    expect(visibleLayers("satellite", "light").base).toEqual(["bm-sat"]);
    expect(visibleLayers("none", "dark")).toEqual({ base: [], labels: [], hillshade: 0 });
  });

  it("opacité pleine sans fond, bornée sinon", () => {
    expect(fillScale("none", 0.3)).toBe(1);
    expect(fillScale("plan", 0)).toBe(0.15);
    expect(fillScale("plan", 5)).toBe(1);
  });

  it("cite les sources utilisées", () => {
    expect(attribution("none", false)).toBe("");
    expect(attribution("satellite", false)).toContain("Esri");
    expect(attribution("plan", false)).toContain("OpenStreetMap");
    expect(attribution("plan", true)).toContain("ODbL");
  });
});

describe("géolocalisation", () => {
  const square = (x: number, y: number, s = 2) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
  const holey = { type: "Polygon", coordinates: [...square(0, 0, 10), ...square(4, 4, 2)] };

  it("point dans polygone : trous et multipolygones", () => {
    expect(pointInGeometry(holey, 1, 1)).toBe(true);
    expect(pointInGeometry(holey, 5, 5)).toBe(false);
    expect(pointInGeometry(holey, 11, 1)).toBe(false);
    const multi = { type: "MultiPolygon", coordinates: [square(0, 0), square(10, 10)] };
    expect(pointInGeometry(multi, 11, 11)).toBe(true);
    expect(pointInGeometry(multi, 5, 5)).toBe(false);
    expect(pointInGeometry(null, 0, 0)).toBe(false);
  });

  it("trouve le territoire qui contient la position", () => {
    const feats = [
      { properties: { id: "a", w: "DZ-01" }, geometry: { type: "Polygon", coordinates: square(0, 0) } },
      { properties: { id: "b", w: "DZ-02" }, geometry: { type: "Polygon", coordinates: square(5, 5) } },
    ];
    const boxes = bboxIndex(feats as never);
    expect(featureAt(feats, boxes, 6, 6)?.properties?.id).toBe("b");
    expect(featureAt(feats, boxes, 3.5, 3.5)).toBeNull();
  });

  it("reconnaît une position en Algérie et trace le cercle de précision", () => {
    expect(inBBox(ALGERIA_BBOX, 3.06, 36.75)).toBe(true);
    expect(inBBox(ALGERIA_BBOX, 2.35, 48.85)).toBe(false);
    const ring = circlePolygon(3, 36, 1000)[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    const dLat = Math.max(...ring.map((p) => p[1])) - 36;
    expect(dLat * 111_320).toBeCloseTo(1000, -1);
  });

  it("sans localStorage, l'explication n'est donnée qu'une fois par session (repli mémoire)", () => {
    const broken = { getItem: vi.fn(() => { throw new Error("SecurityError"); }), setItem: vi.fn(() => { throw new Error("QuotaExceededError"); }) };
    vi.stubGlobal("localStorage", broken);
    try {
      expect(readStored("test.explained.sansStockage")).toBeNull();
      writeStored("test.explained.sansStockage", "1");
      expect(readStored("test.explained.sansStockage")).toBe("1");
      expect(broken.setItem).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("avec localStorage, le choix est persisté entre les visites", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    try {
      writeStored("test.explained.avecStockage", "1");
      expect(store.get("test.explained.avecStockage")).toBe("1");
      store.set("test.autreVisite", "1");
      expect(readStored("test.autreVisite")).toBe("1");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});


describe("labels", () => {
  const squareAt = (x: number, y: number, d: number) => ({
    type: "Polygon",
    coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]],
  });

  it("place l'étiquette au centre d'un territoire simple", () => {
    const lp = labelPoint({ properties: { id: "a", n: "A" }, geometry: squareAt(0, 0, 2) } as never);
    expect(lp?.point).toEqual([1, 1]);
    expect(lp?.area).toBeCloseTo(4);
  });

  it("reste à l'intérieur d'un territoire concave", () => {
    // Forme en C : le centroïde tombe dans le creux, hors du polygone.
    const cShape = {
      type: "Polygon",
      coordinates: [[[0, 0], [4, 0], [4, 1], [1, 1], [1, 3], [4, 3], [4, 4], [0, 4], [0, 0]]],
    };
    const feat = { properties: { id: "c", n: "C" }, geometry: cShape };
    const lp = labelPoint(feat as never);
    expect(lp).not.toBeNull();
    expect(pointInGeometry(cShape as never, lp!.point[0], lp!.point[1])).toBe(true);
  });

  it("construit les points d'étiquette avec nom arabe et priorité aux grands territoires", () => {
    const fc = buildLabelFeatures(
      [
        { properties: { id: "DZ-01", n: "Grande" }, geometry: squareAt(0, 0, 4) },
        { properties: { id: "DZ-02", n: "Petite", w: "DZ-01" }, geometry: squareAt(10, 10, 1) },
        { properties: { id: "DZ-03" }, geometry: squareAt(20, 20, 1) },
      ] as never,
      new Map([["DZ-01", "كبيرة"]]),
    );
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].properties).toMatchObject({ n: "Grande", na: "كبيرة" });
    expect(fc.features[1].properties).toMatchObject({ n: "Petite", na: "", w: "DZ-01" });
    // Clé de tri plus petite = placé en premier : le grand territoire gagne.
    expect(fc.features[0].properties.s).toBeLessThan(fc.features[1].properties.s);
  });
});

describe("coordonnées GPS collées", () => {
  it("lit les formats courants", () => {
    expect(parseCoordinates("36.7538, 3.0588")).toEqual({ lat: 36.7538, lng: 3.0588, swapped: false });
    expect(parseCoordinates("36.7538 3.0588")?.lat).toBeCloseTo(36.7538);
    expect(parseCoordinates("(36.7538,3.0588)")?.lng).toBeCloseTo(3.0588);
    expect(parseCoordinates("36,7538 ; 3,0588")).toEqual({ lat: 36.7538, lng: 3.0588, swapped: false });
    expect(parseCoordinates("36,7538, 3,0588")?.lat).toBeCloseTo(36.7538);
    expect(parseCoordinates("lat=36.7538&lng=3.0588")?.lng).toBeCloseTo(3.0588);
    expect(parseCoordinates("-33.86, 151.21")?.lat).toBeCloseTo(-33.86);
  });

  it("lit les liens Google Maps", () => {
    expect(parseCoordinates("https://www.google.com/maps/@36.7538,3.0588,15z")?.lat).toBeCloseTo(36.7538);
    expect(parseCoordinates("https://www.google.com/maps/search/?api=1&query=36.7538,3.0588")?.lng).toBeCloseTo(3.0588);
    expect(parseCoordinates("https://www.google.com/maps/place/Alger/data=!3d36.7538!4d3.0588")?.lat).toBeCloseTo(36.7538);
  });

  it("lit les degrés-minutes-secondes et corrige l'ordre inversé algérien", () => {
    const dms = parseCoordinates(`36°45'14"N 3°03'32"E`);
    expect(dms?.lat).toBeCloseTo(36.7539, 3);
    expect(dms?.lng).toBeCloseTo(3.0589, 3);
    expect(parseCoordinates("3.0588, 36.7538")).toEqual({ lat: 36.7538, lng: 3.0588, swapped: true });
  });

  it("rejette ce qui n'est pas des coordonnées", () => {
    expect(parseCoordinates("")).toBeNull();
    expect(parseCoordinates("Alger")).toBeNull();
    expect(parseCoordinates("36.75")).toBeNull();
    expect(parseCoordinates("123, 456")).toBeNull();
    expect(parseCoordinates("https://maps.app.goo.gl/abc123")).toBeNull();
  });
});
