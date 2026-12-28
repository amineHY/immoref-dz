import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AboutModal } from "./components/AboutModal";
import { Compare } from "./components/Compare";
import { DetailPanel } from "./components/DetailPanel";
import { Filters } from "./components/Filters";
import { IntroCard } from "./components/IntroCard";
import { Legend } from "./components/Legend";
import { MapView, type HoverInfo } from "./components/MapView";
import { PlaceCard } from "./components/PlaceCard";
import { RankingList } from "./components/RankingList";
import { SearchBox } from "./components/SearchBox";
import { useIdleHide } from "./hooks/useIdleHide";
import { downloadText, rowsToCsv } from "./lib/csv";
import { fillScale as computeFillScale } from "./lib/basemap";
import { loadAmenityStats, loadDataset, seriesIndex, unitOf } from "./lib/data";
import { MapLayers } from "./components/MapLayers";
import { fmtRange } from "./lib/format";
import { Breadcrumb } from "./components/Breadcrumb";
import { LANGS, natureLabel, translate } from "./lib/i18n";
import { rangeFor } from "./lib/query";
import { buildSearchIndex, type SearchHit } from "./lib/search";
import { readStored, writeStored } from "./lib/storage";
import type { AmenityKind, AmenityStats, BasemapId, Dataset, Filters as FiltersState, Lang, Selection, Theme } from "./lib/types";
import { decodeState, encodeState, type AppState } from "./lib/urlState";
import { communeRows, computeView, valuesOf, wilayaRows, type Place } from "./lib/view";

const MAX_COMPARE = 3;
/** Fiche lieu mobile : décalage au-dessus de la feuille filtres fermée et hauteur réduite (cf. styles.css). */
const PLACE_CARD_BOTTOM = 130;
const PLACE_CARD_PEEK_H = 160;

function initialTheme(): Theme {
  const saved = readStored("immoref.theme");
  if (saved === "light" || saved === "dark") return saved;
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function initialLang(): Lang {
  const saved = readStored("immoref.lang");
  if (saved === "fr" || saved === "en" || saved === "ar") return saved;
  return "fr";
}

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const v = readStored(key);
  return (allowed as readonly string[]).includes(v ?? "") ? (v as T) : fallback;
}

function useIsMobile(): boolean {
  const [m, setM] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(max-width: 820px)").matches);
  useEffect(() => {
    const mq = matchMedia("(max-width: 820px)");
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

export default function App() {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(false);
    loadDataset()
      .then((d) => alive && setDs(d))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const [lang, setLang] = useState<Lang>(initialLang);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const t = useCallback((k: string, v?: Record<string, string | number>) => translate(lang, k, v), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStored("immoref.lang", lang);
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeStored("immoref.theme", theme);
  }, [theme]);

  if (error) {
    return (
      <div className="splash" role="alert" data-testid="error">
        <p>{t("error")}</p>
        <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
          {t("retry")}
        </button>
      </div>
    );
  }
  if (!ds) {
    return (
      <div className="splash" role="status" data-testid="loading">
        <div className="spinner" />
        <p>{t("loading")}</p>
      </div>
    );
  }
  return <Main ds={ds} lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} t={t} />;
}

interface MainProps {
  ds: Dataset;
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  t: (k: string, v?: Record<string, string | number>) => string;
}

function Main({ ds, lang, setLang, theme, setTheme, t }: MainProps) {
  const validType = useCallback(
    (n: string, ty: string) => !!ds.meta.natures.find((x) => x.id === n)?.types.some((x) => x.id === ty),
    [ds],
  );
  const sanitize = useCallback(
    (s: AppState): AppState => {
    const nat = ds.meta.natures.find((n) => n.id === s.filters.nature) ?? ds.meta.natures[0];
    if (nat.id !== s.filters.nature) s.filters.nature = nat.id;
    if (!validType(nat.id, s.filters.type)) s.filters.type = (nat.types.find((x) => x.id === "economique") ?? nat.types[0]).id;
    if (s.selection.wilaya && !ds.wilayaByCode.has(s.selection.wilaya)) s.selection = { wilaya: null, commune: null };
    if (s.selection.commune) {
      const c = ds.communes[s.selection.commune];
      s.selection = c ? { wilaya: c.w, commune: s.selection.commune } : { wilaya: s.selection.wilaya, commune: null };
    }
    return s;
    },
    [ds, validType],
  );
  const [state, setState] = useState<AppState>(() => sanitize(decodeState(window.location.hash, validType)));
  const { filters, selection } = state;
  const [compare, setCompare] = useState<Place[]>([]);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  // Carte d'accueil première visite : fermée une fois, elle ne réapparaît pas.
  const [introOpen, setIntroOpen] = useState(() => readStored("immoref.introSeen") !== "1");
  const closeIntro = useCallback(() => {
    setIntroOpen(false);
    writeStored("immoref.introSeen", "1");
  }, []);
  const [basemap, setBasemap] = useState<BasemapId>(() => stored("immoref.basemap", ["plan", "relief", "satellite", "none"] as const, "plan"));
  const [opacity, setOpacity] = useState(() => {
    const n = Number(readStored("immoref.opacity"));
    return n >= 0.2 && n <= 1 ? n : 0.7;
  });
  const [amenityKinds, setAmenityKinds] = useState<AmenityKind[]>([]);
  const [amenityStats, setAmenityStats] = useState<AmenityStats | null>(null);
  useEffect(() => {
    let alive = true;
    loadAmenityStats().then((s) => alive && setAmenityStats(s));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    writeStored("immoref.basemap", basemap);
    writeStored("immoref.opacity", String(opacity));
  }, [basemap, opacity]);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"map" | "list">("map");
  const [sheetOpen, setSheetOpen] = useState(false);
  const isMobile = useIsMobile();
  // Widgets du haut (mobile) : regroupés derrière loupe + menu, et effacés quand
  // on manipule la carte ou après quelques secondes sans aucune interaction, pour
  // que la carte domine. Un bouton discret (et le tap sur la carte) les ramène.
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const chromeBusy = aboutOpen || introOpen || sheetOpen || menuOpen || searchOpen || tab === "list";
  const { visible: chromeVisible, show: showChrome, hide: hideChrome, poke: pokeChrome } = useIdleHide(isMobile, chromeBusy);
  // Changement de lieu sans interaction dans la page (Précédent, géolocalisation) : délai relancé.
  useEffect(() => pokeChrome(), [pokeChrome, selection]);
  // Tap hors de l'en-tête : referme menu et recherche déployés.
  useEffect(() => {
    if (!menuOpen && !searchOpen) return;
    const onDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen, searchOpen]);
  const openSearch = useCallback(() => {
    showChrome();
    setMenuOpen(false);
    setSearchOpen(true);
    setTimeout(() => document.querySelector<HTMLInputElement>('[data-testid="search-input"]')?.focus());
  }, [showChrome]);
  // Glissement de la feuille mobile : offset vertical pendant le drag, null au repos.
  const [sheetDragY, setSheetDragY] = useState<number | null>(null);
  const sheetDrag = useRef<{ startY: number; dy: number; moved: boolean } | null>(null);
  const sheetDragged = useRef(false);
  const onSheetPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isMobile) return;
    sheetDrag.current = { startY: e.clientY, dy: 0, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onSheetPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = sheetDrag.current;
    if (!d) return;
    d.dy = e.clientY - d.startY;
    if (Math.abs(d.dy) > 6) d.moved = true;
    // Ouverte : on tire vers le bas pour fermer. Fermée : vers le haut pour ouvrir.
    setSheetDragY(sheetOpen ? Math.max(0, d.dy) : Math.min(0, d.dy));
  };
  const onSheetPointerUp = () => {
    const d = sheetDrag.current;
    sheetDrag.current = null;
    setSheetDragY(null);
    if (!d?.moved) return;
    sheetDragged.current = true; // le clic qui suit un glissement ne doit pas re-basculer
    if (sheetOpen && d.dy > 48) setSheetOpen(false);
    else if (!sheetOpen && d.dy < -48) setSheetOpen(true);
  };

  // État <-> URL : un changement de lieu crée une entrée d'historique (bouton Précédent), un simple filtre non.
  const lastPlace = useRef(`${state.selection.wilaya ?? ""}/${state.selection.commune ?? ""}`);
  useEffect(() => {
    const h = encodeState(state);
    const next = h ? `#${h}` : window.location.pathname + window.location.search;
    const key = `${state.selection.wilaya ?? ""}/${state.selection.commune ?? ""}`;
    if (key !== lastPlace.current) {
      lastPlace.current = key;
      window.history.pushState(null, "", next);
    } else {
      window.history.replaceState(null, "", next);
    }
  }, [state]);
  useEffect(() => {
    const onPop = () => setState(sanitize(decodeState(window.location.hash, validType)));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [sanitize, validType]);

  const index = useMemo(() => buildSearchIndex(ds), [ds]);
  const view = useMemo(() => computeView(ds, filters, selection.wilaya), [ds, filters, selection.wilaya]);
  const unit = unitOf(ds, filters.nature);
  const wilayaName = useCallback((code: string) => ds.wilayaByCode.get(code)?.name ?? code, [ds]);

  const setFilters = useCallback((next: Partial<FiltersState>) => setState((s) => ({ ...s, filters: { ...s.filters, ...next } })), []);
  const setSelection = useCallback((sel: Selection) => setState((s) => ({ ...s, selection: sel })), []);

  const select = useCallback(
    (kind: "wilaya" | "commune", id: string) => {
      if (kind === "wilaya") setSelection({ wilaya: id, commune: null });
      else {
        const c = ds.communes[id];
        if (c) setSelection({ wilaya: c.w, commune: id });
      }
      setHover(null);
      setSheetOpen(false);
    },
    [ds, setSelection],
  );
  const clearAll = useCallback(() => setSelection({ wilaya: null, commune: null }), [setSelection]);
  const clearCommune = useCallback(() => setSelection({ wilaya: selection.wilaya, commune: null }), [setSelection, selection.wilaya]);

  const onPickSearch = (hit: SearchHit) => {
    select(hit.kind, hit.id);
    setTab("map");
    setSearchOpen(false);
  };
  const [coordRequest, setCoordRequest] = useState<{ lat: number; lng: number; nonce: number } | null>(null);
  const onPickCoords = useCallback((c: { lat: number; lng: number }) => {
    setCoordRequest((prev) => ({ lat: c.lat, lng: c.lng, nonce: (prev?.nonce ?? 0) + 1 }));
    setTab("map");
    setSearchOpen(false);
    setSheetOpen(false);
  }, []);

  // Fiche du lieu en carte du bas (mobile, onglet Carte). Fermeture et réduction
  // valent pour la sélection en cours : toute nouvelle sélection (nouvel objet)
  // rouvre la fiche en grand dès le rendu où elle change, cadrage carte compris.
  // Le cadrage en tient compte même depuis l'onglet Classement (carte masquée) :
  // le lieu reste visible au-dessus de la fiche au retour sur la carte.
  const [placeCardClosedFor, setPlaceCardClosedFor] = useState<Selection | null>(null);
  const [placeCardPeekFor, setPlaceCardPeekFor] = useState<Selection | null>(null);
  const placeCardOnMap = isMobile && !sheetOpen && !!selection.wilaya && placeCardClosedFor !== selection;
  const placeCardShown = placeCardOnMap && tab === "map";
  const placeCardPeek = placeCardOnMap && placeCardPeekFor === selection;

  // Échap : referme ce qui est déployé (menu, recherche, feuille, fiche mobile),
  // puis remonte d'un niveau (commune -> wilaya -> pays).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || aboutOpen) return;
      if (menuOpen) setMenuOpen(false);
      else if (searchOpen) setSearchOpen(false);
      else if (sheetOpen) setSheetOpen(false);
      else if (placeCardShown) setPlaceCardClosedFor(selection);
      else if (selection.commune) clearCommune();
      else if (selection.wilaya) clearAll();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aboutOpen, selection, clearCommune, clearAll, sheetOpen, menuOpen, searchOpen, placeCardShown]);

  const place: Place | null = selection.commune
    ? { kind: "commune", id: selection.commune }
    : selection.wilaya
      ? { kind: "wilaya", id: selection.wilaya }
      : null;

  const rows = useMemo(
    () => (selection.wilaya ? communeRows(ds, filters, view, selection.wilaya) : wilayaRows(ds, filters, view)),
    [ds, filters, view, selection.wilaya],
  );

  const togglePin = () => {
    if (!place) return;
    setCompare((c) => {
      const has = c.some((p) => p.kind === place.kind && p.id === place.id);
      if (has) return c.filter((p) => !(p.kind === place.kind && p.id === place.id));
      return c.length >= MAX_COMPARE ? c : [...c, place];
    });
  };
  const pinned = !!place && compare.some((p) => p.kind === place.kind && p.id === place.id);

  const exportCsv = () => {
    const nature = ds.meta.natures.find((n) => n.id === filters.nature);
    const typeLabel = nature?.types.find((x) => x.id === filters.type)?.id ?? "";
    const scope = selection.wilaya ?? "algerie";
    downloadText(`immoref_${scope}_${filters.nature}_${typeLabel}_${filters.zone}.csv`, rowsToCsv(rows, wilayaName, unit));
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      /* presse-papiers indisponible : l'URL est déjà dans la barre d'adresse */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Hauteur de la fiche mobile, reprise de styles.css (--place-h) pour cadrer le lieu au-dessus d'elle.
  const placeCardH = placeCardPeek ? PLACE_CARD_PEEK_H : Math.min(window.innerHeight * 0.36, 320);
  const padding = isMobile
    ? { top: 84, bottom: sheetOpen ? 380 : placeCardOnMap ? PLACE_CARD_BOTTOM + placeCardH + 12 : 140, left: 16, right: 16 }
    : { top: 40, bottom: 40, left: lang === "ar" ? 400 : 360, right: lang === "ar" ? 360 : 400 };

  const detailPanel = (onClose: () => void) =>
    place && (
      <DetailPanel
        ds={ds}
        place={place}
        filters={filters}
        view={view}
        lang={lang}
        unit={unit}
        pinned={pinned}
        canPin={compare.length < MAX_COMPARE}
        amenities={amenityStats}
        t={t}
        onTogglePin={togglePin}
        onClose={onClose}
        onOpenWilaya={(code) => select("wilaya", code)}
      />
    );

  const hoverInfo = hover
    ? (() => {
        const p: Place = { kind: hover.kind, id: hover.id };
        const known = hover.kind === "wilaya" || !!ds.communes[hover.id];
        const mapName = /[\p{L}]/u.test(hover.name) && hover.name !== "Commune sans nom" ? hover.name : t("tooltip.unnamed");
        const name = hover.kind === "wilaya" ? wilayaName(hover.id) : (ds.communes[hover.id]?.n ?? mapName);
        const r = known ? rangeFor(valuesOf(ds, p, view.series), filters.zone) : null;
        return { name, r, known, wilaya: hover.kind === "commune" ? (ds.communes[hover.id] ? wilayaName(ds.communes[hover.id].w) : null) : null };
      })()
    : null;

  const natureName = natureLabel(lang, filters.nature, ds.meta.natures.find((n) => n.id === filters.nature)?.label ?? "");
  const typeName = ds.meta.natures.find((n) => n.id === filters.nature)?.types.find((x) => x.id === filters.type)?.label ?? filters.type;
  const filterSummary = `${natureName} · ${typeName} · ${t(`measure.${filters.measure}`)}`;
  const selectedSeries = seriesIndex(ds, filters.nature, filters.type);

  return (
    <div
      className={`app tab-${tab}${isMobile && !chromeVisible ? " chrome-hidden" : ""}${placeCardShown ? " place-open" : ""}${placeCardShown && placeCardPeek ? " place-peek" : ""}`}
      data-testid="app"
      data-series={selectedSeries ?? ""}
    >
      <MapView
        ds={ds}
        view={view}
        selection={selection}
        theme={theme}
        lang={lang}
        basemap={basemap}
        fillScale={computeFillScale(basemap, opacity)}
        amenityKinds={amenityKinds}
        amenityNames={{ sante: t("amenity.sante"), ecole: t("amenity.ecole"), universite: t("amenity.universite"), mosquee: t("amenity.mosquee") }}
        label={t("map.label")}
        onSelect={select}
        onClear={() => { setSheetOpen(false); if (selection.commune) clearCommune(); }}
        onReset={clearAll}
        labels={{ zoomIn: t("map.zoomIn"), zoomOut: t("map.zoomOut"), reset: t("map.reset"), controls: t("map.controls"),
          noWebgl: t("map.noWebgl"),
          locate: t("map.locate"),
          locating: t("map.locating"),
          locateFound: t("map.locateFound"),
          locateOutside: t("map.locateOutside"),
          locateDenied: t("map.locateDenied"),
          locateUnavailable: t("map.locateUnavailable"),
          locateTimeout: t("map.locateTimeout"),
          locateExplain: t("map.locateExplain"),
          locateUse: t("map.locateUse"),
          locateRetry: t("map.locateRetry"),
          locateClose: t("map.locateClose"),
          coordsFound: t("map.coordsFound"),
          coordsOutside: t("map.coordsOutside"),
          coordsNoArea: t("map.coordsNoArea"),
          attribution: t("map.attribution"),
        }}
        onHover={setHover}
        onUserInteract={() => {
          hideChrome();
          setPlaceCardPeekFor(selection);
        }}
        onMapTap={() => { setMenuOpen(false); setSearchOpen(false); showChrome(); setPlaceCardPeekFor(null); }}
        padding={padding}
        coordRequest={coordRequest}
      />

      <header
        ref={headerRef}
        className={`topbar${menuOpen ? " menu-open" : ""}${searchOpen ? " search-open" : ""}`}
        inert={isMobile && !chromeVisible}
        onPointerDown={showChrome}
      >
        <div className="brand">
          <span className="logo" aria-hidden="true">◈</span>
          <div className="brand-text">
            <h1>{t("app.title")}</h1>
            <p className="muted small">{t("app.tagline")}</p>
          </div>
        </div>
        <SearchBox index={index} wilayaName={wilayaName} t={t} onPick={onPickSearch} onPickCoords={onPickCoords} onRequestOpen={openSearch} />
        <div className="chrome-actions">
          <button
            type="button"
            className="icon-btn"
            aria-expanded={searchOpen}
            aria-label={searchOpen ? t("search.close") : t("search.open")}
            data-testid="search-toggle"
            onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
          >
            🔍
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? t("menu.close") : t("menu.open")}
            data-testid="menu-toggle"
            onClick={() => { setSearchOpen(false); setMenuOpen((o) => !o); }}
          >
            ⋯
          </button>
        </div>
        <div className="tools" inert={isMobile && !menuOpen}>
          <div className="segmented small" role="group" aria-label={t("lang.label")}>
            {LANGS.map((l) => (
              <button key={l.id} type="button" className={lang === l.id ? "on" : ""} aria-pressed={lang === l.id} data-testid={`lang-${l.id}`} onClick={() => setLang(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn tool-row" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={t("theme.toggle")} data-testid="theme-toggle">
            <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
            <span className="tool-label">{t("theme.toggle")}</span>
          </button>
          <button type="button" className="icon-btn tool-row" onClick={share} aria-label={t("share.copy")} data-testid="share">
            <span aria-hidden="true">{copied ? "✓" : "🔗"}</span>
            <span className="tool-label">{copied ? t("share.copied") : t("share.copy")}</span>
          </button>
          <button type="button" className="icon-btn tool-row" onClick={() => { setMenuOpen(false); setAboutOpen(true); }} aria-label={t("about.open")} data-testid="about-open">
            <span aria-hidden="true">?</span>
            <span className="tool-label">{t("about.title")}</span>
          </button>
        </div>
      </header>
      {isMobile && !chromeVisible && (
        <button type="button" className="chrome-reveal" aria-label={t("chrome.show")} data-testid="chrome-reveal" onClick={showChrome}>
          ☰
        </button>
      )}

      {selection.wilaya && (
      <Breadcrumb
        wilayaName={wilayaName(selection.wilaya)}
        communeName={selection.commune ? (ds.communes[selection.commune]?.n ?? selection.commune) : null}
        t={t}
        onRoot={clearAll}
        onWilaya={clearCommune}
      />
      )}

      <aside
        className={`col left ${sheetOpen ? "sheet-open" : "sheet-closed"}${sheetDragY !== null ? " sheet-dragging" : ""}`}
        id="filters-sheet"
        style={isMobile && sheetDragY ? { transform: `translateY(${sheetDragY}px)` } : undefined}
      >
        <button
          type="button"
          className="sheet-handle"
          aria-expanded={sheetOpen}
          aria-controls="filters-sheet-body"
          aria-label={t("filters.toggle")}
          data-testid="sheet-handle"
          onClick={() => {
            if (sheetDragged.current) { sheetDragged.current = false; return; }
            setSheetOpen((o) => !o);
          }}
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerUp}
          onPointerCancel={onSheetPointerUp}
        >
          <span className="sheet-grip" aria-hidden="true" />
          <span className="sheet-summary">{filterSummary}</span>
          <span className="sheet-action" aria-hidden="true">
            {sheetOpen ? `✕ ${t("filters.close")}` : `⚙ ${t("filters.open")}`}
          </span>
        </button>
        <div className="sheet-body" id="filters-sheet-body" inert={isMobile && !sheetOpen}>
          <div className="sheet-body-inner">
        <Filters ds={ds} filters={filters} lang={lang} t={t} onChange={setFilters} />
        <Legend
          scale={selection.wilaya ? view.communeScale : view.wilayaScale}
          unit={unit}
          scoped={!!selection.wilaya}
          lang={lang}
          theme={theme}
          t={t}
        />
        <MapLayers basemap={basemap} opacity={opacity} kinds={amenityKinds} stats={amenityStats} t={t} onBasemap={setBasemap} onOpacity={setOpacity} onKinds={setAmenityKinds} />
        <a className="btn ghost" href={`${import.meta.env.BASE_URL}data/prix_communes.csv`} download data-testid="open-data">
          ⬇ {t("export.data")}
        </a>
          </div>
        </div>
      </aside>

      <aside className="col right">
        <Compare
          ds={ds}
          places={compare}
          filters={filters}
          view={view}
          lang={lang}
          unit={unit}
          t={t}
          onRemove={(p) => setCompare((c) => c.filter((x) => !(x.kind === p.kind && x.id === p.id)))}
          onOpen={(p) => select(p.kind, p.id)}
        />
        {place && (!isMobile || tab === "list") && detailPanel(() => (place.kind === "commune" ? clearCommune() : clearAll()))}
        <RankingList
          title={selection.wilaya ? t("panel.ranking.communes", { name: wilayaName(selection.wilaya) }) : t("panel.ranking.wilayas")}
          rows={rows}
          unit={unit}
          lang={lang}
          selectedId={selection.commune ?? selection.wilaya}
          t={t}
          onPick={(r) => select(selection.wilaya ? "commune" : "wilaya", r.id)}
          onExport={exportCsv}
          onBack={selection.wilaya ? clearAll : undefined}
        />
      </aside>

      {placeCardShown && (
        <PlaceCard peek={placeCardPeek} t={t} onToggle={() => setPlaceCardPeekFor(placeCardPeek ? null : selection)}>
          {detailPanel(() => setPlaceCardClosedFor(selection))}
        </PlaceCard>
      )}

      <nav className="mobile-tabs" aria-label={t("mobile.tabs")}>
        <button type="button" className={tab === "map" ? "on" : ""} onClick={() => setTab("map")} data-testid="tab-map">
          {t("mobile.map")}
        </button>
        <button type="button" className={tab === "list" ? "on" : ""} onClick={() => setTab("list")} data-testid="tab-list">
          {t("mobile.list")}
        </button>
      </nav>

      {hoverInfo && hover && !isMobile && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip" data-testid="tooltip">
          <strong>{hoverInfo.name}</strong>
          {hoverInfo.wilaya && <span className="muted small"> · {hoverInfo.wilaya}</span>}
          {hoverInfo.known ? (
            <>
              <div>
                {fmtRange(hoverInfo.r!, lang)} <span className="muted">{unit}</span>
              </div>
              <div className="muted small">
                {natureName} · {t(`zone.${filters.zone}`)}
              </div>
            </>
          ) : (
            <div className="muted small">{t("tooltip.noData")}</div>
          )}
        </div>
      )}

      {introOpen && !aboutOpen && (
        <IntroCard t={t} onClose={closeIntro} onHow={() => { closeIntro(); setAboutOpen(true); }} />
      )}
      {aboutOpen && <AboutModal meta={ds.meta} t={t} onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
