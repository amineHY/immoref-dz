import { describe, expect, it } from "vitest";
import { attribution, fillScale, visibleLayers } from "../src/lib/basemap";
import { buildScale, rampColor, RAMP } from "../src/lib/color";
import { rowsToCsv } from "../src/lib/csv";
import { fmtCompact, fmtPct, fmtRange, normalize } from "../src/lib/format";
import { translate } from "../src/lib/i18n";
import { estimate, hasData, measureOf, pctDiff, rangeFor, valueFor } from "../src/lib/query";
import { buildSearchIndex, search } from "../src/lib/search";
import { decodeState, DEFAULT_STATE, encodeState } from "../src/lib/urlState";
import { communeRows, computeView, nationalValue, wilayaRows } from "../src/lib/view";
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
    expect(translate("ar", "legend.note")).toBe(translate("en", "legend.note"));
    expect(translate("fr", "cle.inconnue")).toBe("cle.inconnue");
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
