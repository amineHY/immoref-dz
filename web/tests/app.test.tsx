// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { useIdleHide } from "../src/hooks/useIdleHide";
import { AboutModal } from "../src/components/AboutModal";
import { Estimator } from "../src/components/Estimator";
import { DetailPanel } from "../src/components/DetailPanel";
import { Filters } from "../src/components/Filters";
import { MapLayers } from "../src/components/MapLayers";
import { RangeBar } from "../src/components/RangeBar";
import { SearchBox } from "../src/components/SearchBox";
import { buildSearchIndex } from "../src/lib/search";
import { translate } from "../src/lib/i18n";
import { sampleDataset, sampleRaw } from "./fixtures";

function stubFetch(failures = 0) {
  let left = failures;
  const raw = sampleRaw();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (left > 0) {
        left -= 1;
        throw new Error("réseau");
      }
      const body = url.endsWith("meta.json") ? raw.meta : url.endsWith("prices.json") ? { communes: raw.communes } : raw.aggregates;
      return { ok: true, status: 200, json: async () => body } as Response;
    }),
  );
}
// MapLibre exige WebGL : on le remplace par un stub qui expose les callbacks.
vi.mock("../src/components/MapView", () => ({
  MapView: (p: { selection: { wilaya: string | null }; padding: { bottom: number }; onSelect: (k: "wilaya" | "commune", id: string) => void; onReset: () => void; onHover: (h: unknown) => void; onUserInteract?: () => void; onMapTap?: () => void }) => (
    <div data-testid="map-stub" data-wilaya={p.selection.wilaya ?? ""} data-padding-bottom={p.padding.bottom}>
      <button onClick={() => p.onSelect("wilaya", "DZ-16")}>stub-alger</button>
      <button onClick={() => p.onSelect("commune", "c")}>stub-commune</button>
      <button onClick={() => p.onSelect("wilaya", "DZ-06")}>stub-bejaia</button>
      <button onClick={p.onReset}>stub-reset</button>
      <button onClick={() => p.onHover({ kind: "commune", id: "69997007B1", name: "?????", x: 10, y: 10 })}>stub-hover-orphan</button>
      <button onClick={() => p.onHover({ kind: "commune", id: "c", name: "Sidi M'Hamed", x: 10, y: 10 })}>stub-hover-known</button>
      <button onClick={() => p.onUserInteract?.()}>stub-pan</button>
      <button onClick={() => p.onMapTap?.()}>stub-tap</button>
    </div>
  ),
}));

const t = (k: string, v?: Record<string, string | number>) => translate("fr", k, v);

/** Mise en page mobile (breakpoint 820px) ; à défaire avec vi.unstubAllGlobals() puis stubFetch(). */
function stubMobile() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("820px"), media: query,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
    onchange: null, dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  window.location.hash = "";
  localStorage.clear();
  stubFetch();
});

describe("composants", () => {
  it("MapLayers : fond, transparence et équipements pilotent les callbacks", async () => {
    const onBasemap = vi.fn();
    const onOpacity = vi.fn();
    const onKinds = vi.fn();
    const stats = { generated: "", total: { sante: 2846 }, wilayas: {}, communes: {} };
    const { rerender } = render(<MapLayers basemap="plan" opacity={0.7} kinds={["ecole"]} stats={stats} t={t} onBasemap={onBasemap} onOpacity={onOpacity} onKinds={onKinds} />);
    await userEvent.click(screen.getByTestId("basemap-satellite"));
    expect(onBasemap).toHaveBeenCalledWith("satellite");
    fireEvent.change(screen.getByTestId("opacity"), { target: { value: "40" } });
    expect(onOpacity).toHaveBeenCalledWith(0.4);
    await userEvent.click(screen.getByTestId("amenity-sante"));
    expect(onKinds).toHaveBeenCalledWith(["ecole", "sante"]);
    await userEvent.click(screen.getByTestId("amenity-ecole"));
    expect(onKinds).toHaveBeenCalledWith([]);
    expect(screen.getByText("2 846")).toBeInTheDocument();
    rerender(<MapLayers basemap="none" opacity={0.7} kinds={[]} stats={null} t={t} onBasemap={onBasemap} onOpacity={onOpacity} onKinds={onKinds} />);
    expect(screen.queryByTestId("opacity")).not.toBeInTheDocument();
  });

  it("DetailPanel : équipements recensés, ou signal de zone peu habitée", () => {
    const ds = sampleDataset();
    const id = Object.keys(ds.communes).find((k) => ds.communes[k].g === 1)!;
    const view = { series: 0 } as never;
    const render1 = (amenities: unknown) =>
      render(
        <DetailPanel ds={ds} place={{ kind: "commune", id }} filters={{ nature: "individuel", type: "economique", zone: "all", measure: "mid" }} view={view} lang="fr" unit="DA/m²" pinned={false} canPin amenities={amenities as never} t={t} onTogglePin={() => {}} onClose={() => {}} onOpenWilaya={() => {}} />,
      );
    const full = render1({ generated: "", total: {}, wilayas: {}, communes: { [id]: { sante: 3, mosquee: 5 } } });
    expect(screen.getByTestId("detail-amenities")).toHaveTextContent("Hôpitaux et cliniques 3");
    expect(screen.getByTestId("detail-amenities")).toHaveTextContent("Mosquées 5");
    full.unmount();
    render1({ generated: "", total: {}, wilayas: {}, communes: {} });
    expect(screen.getByTestId("detail-amenities")).toHaveTextContent("peu ou pas habitée");
  });

  it("Filters : changer de nature choisit une catégorie valide", async () => {
    const ds = sampleDataset();
    const onChange = vi.fn();
    render(<Filters ds={ds} filters={{ nature: "individuel", type: "economique", zone: "all", measure: "mid" }} lang="fr" t={t} onChange={onChange} />);
    await userEvent.selectOptions(screen.getByTestId("select-zone"), "centre_ville");
    expect(onChange).toHaveBeenCalledWith({ zone: "centre_ville" });
    await userEvent.click(screen.getByTestId("measure-hi"));
    expect(onChange).toHaveBeenCalledWith({ measure: "hi" });
    expect(screen.getByTestId("type-economique")).toHaveAttribute("aria-checked", "true");
  });

  it("SearchBox : navigation clavier, sélection et raccourci /", async () => {
    const ds = sampleDataset();
    const onPick = vi.fn();
    render(<SearchBox index={buildSearchIndex(ds)} wilayaName={(c) => c} t={t} onPick={onPick} />);
    fireEvent.keyDown(window, { key: "/" });
    await vi.waitFor(() => expect(screen.getByTestId("search-input")).toHaveFocus());
    await userEvent.keyboard("sidi");
    const list = screen.getByTestId("search-list");
    expect(within(list).getAllByRole("option")).toHaveLength(2);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: "commune" }));
    expect(screen.getByTestId("search-input")).toHaveValue("");
  });

  it("SearchBox : coordonnées GPS collées proposées et choisies à Entrée", async () => {
    const onPickCoords = vi.fn();
    render(<SearchBox index={buildSearchIndex(sampleDataset())} wilayaName={(c) => c} t={t} onPick={vi.fn()} onPickCoords={onPickCoords} />);
    await userEvent.type(screen.getByTestId("search-input"), "36.7538, 3.0588{Enter}");
    expect(onPickCoords).toHaveBeenCalledWith({ lat: 36.7538, lng: 3.0588, swapped: false });
  });

  it("SearchBox : message si aucun résultat", async () => {
    render(<SearchBox index={buildSearchIndex(sampleDataset())} wilayaName={(c) => c} t={t} onPick={vi.fn()} />);
    await userEvent.type(screen.getByTestId("search-input"), "zzzz");
    expect(screen.getByText("Aucun résultat")).toBeInTheDocument();
  });

  it("Estimator : multiplie la fourchette par la surface", async () => {
    render(<Estimator range={{ lo: 1000, hi: 2000 }} unit="DA/m²" lang="en" t={t} />);
    expect(screen.queryByTestId("estimator-result")).toBeNull();
    await userEvent.type(screen.getByTestId("estimator-input"), "10");
    expect(screen.getByTestId("estimator-result")).toHaveTextContent("10,000 – 20,000 DA");
  });

  it("Estimator : hint pour les terres agricoles (DA/ha)", () => {
    render(<Estimator range={{ lo: 1, hi: 2 }} unit="DA/ha" lang="fr" t={t} />);
    expect(screen.getByText(/hectares/)).toBeInTheDocument();
  });

  it("RangeBar : segment positionné, vide sans données", () => {
    const { rerender, container } = render(<RangeBar range={{ lo: 25, hi: 75 }} max={100} lang="fr" />);
    const fill = container.querySelector<HTMLElement>(".rb-fill")!;
    expect(fill.style.width).toBe("50%");
    rerender(<RangeBar range={{ lo: null, hi: null }} max={100} lang="fr" />);
    expect(container.querySelector(".rb-fill")).toBeNull();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("AboutModal : avertissement et fermeture à Échap", () => {
    const onClose = vi.fn();
    render(<AboutModal meta={sampleDataset().meta} t={t} onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveTextContent(/valeurs fiscales/);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("useIdleHide (widgets mobiles qui s'effacent)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it("s'efface après 7 s sans interaction", () => {
    const { result } = renderHook(() => useIdleHide(true, false));
    wait(6900);
    expect(result.current.visible).toBe(true);
    wait(200);
    expect(result.current.visible).toBe(false);
  });

  it("toute interaction, y compris sur la carte, relance le délai", () => {
    const map = document.body.appendChild(document.createElement("canvas"));
    try {
      const { result } = renderHook(() => useIdleHide(true, false));
      for (const fire of [
        () => fireEvent.pointerDown(map),
        () => fireEvent.touchStart(map),
        () => fireEvent.wheel(map),
        () => fireEvent.keyDown(document.body, { key: "+" }),
      ]) {
        wait(6000);
        fire();
      }
      wait(6000);
      expect(result.current.visible).toBe(true);
      wait(1100);
      expect(result.current.visible).toBe(false);
      // Effacé : une interaction ne le ramène pas, seul show() (tap carte, bouton ☰) le fait.
      fireEvent.pointerDown(map);
      expect(result.current.visible).toBe(false);
      act(() => result.current.show());
      expect(result.current.visible).toBe(true);
      wait(7100);
      expect(result.current.visible).toBe(false);
    } finally {
      map.remove();
    }
  });

  it("rien ne s'efface tant qu'un widget est en cours d'usage, ni sur desktop", () => {
    const { result, rerender } = renderHook(({ busy }) => useIdleHide(true, busy), { initialProps: { busy: true } });
    wait(20_000);
    act(() => result.current.hide());
    expect(result.current.visible).toBe(true);
    rerender({ busy: false });
    wait(6900);
    expect(result.current.visible).toBe(true);
    wait(200);
    expect(result.current.visible).toBe(false);

    const desktop = renderHook(() => useIdleHide(false, false));
    wait(20_000);
    act(() => desktop.result.current.hide());
    expect(desktop.result.current.visible).toBe(true);
  });

  it("hide() efface tout de suite (pan de la carte), poke() relance le délai", () => {
    const { result } = renderHook(() => useIdleHide(true, false));
    wait(6000);
    act(() => result.current.poke());
    wait(6000);
    expect(result.current.visible).toBe(true);
    act(() => result.current.hide());
    expect(result.current.visible).toBe(false);
  });
});

describe("App", () => {
  it("affiche le chargement puis le classement des wilayas", async () => {
    render(<App />);
    expect(screen.getByTestId("loading")).toBeInTheDocument();
    const list = await screen.findByTestId("rank-list");
    const names = within(list).getAllByRole("button").map((b) => b.textContent);
    expect(names[0]).toContain("Alger");
    expect(names[1]).toContain("Béjaïa");
  });

  it("sélection depuis la carte : détail, URL, comparaison, Échap", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    await userEvent.click(screen.getByText("stub-alger"));
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Alger");
    expect(window.location.hash).toContain("w=DZ-16");
    expect(screen.getByText("Communes de Alger")).toBeInTheDocument();

    await userEvent.click(screen.getByText("stub-commune"));
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Sidi M'Hamed");
    expect(window.location.hash).toContain("c=c");
    expect(screen.getByTestId("detail-diff")).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("pin-btn"));
    expect(screen.getAllByTestId("compare-item")).toHaveLength(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Alger");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("detail")).toBeNull();
  });

  it("fil d'Ariane : remonte d'un niveau, change de wilaya sans repasser par le pays", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    expect(screen.queryByTestId("breadcrumb")).toBeNull(); // pas de chip « Algérie » flottant sans sélection
    await userEvent.click(screen.getByText("stub-alger"));
    await userEvent.click(screen.getByText("stub-commune"));
    const crumb = screen.getByTestId("breadcrumb");
    expect(within(crumb).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Algérie", "Alger", "Sidi M'Hamed"]);

    await userEvent.click(within(crumb).getByRole("button", { name: "Alger" }));
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Alger");

    await userEvent.click(screen.getByText("stub-bejaia"));
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Béjaïa");

    await userEvent.click(within(screen.getByTestId("breadcrumb")).getByRole("button", { name: "Algérie" }));
    expect(screen.queryByTestId("detail")).toBeNull();
    await userEvent.click(screen.getByText("stub-alger"));
    await userEvent.click(screen.getByText("stub-reset"));
    expect(screen.queryByTestId("detail")).toBeNull();
  });

  it("historique : Précédent revient à la sélection précédente", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    await userEvent.click(screen.getByText("stub-alger"));
    await userEvent.click(screen.getByText("stub-bejaia"));
    expect(screen.getByTestId("detail-title")).toHaveTextContent("Béjaïa");
    act(() => window.history.back());
    await vi.waitFor(() => expect(screen.getByTestId("detail-title")).toHaveTextContent("Alger"));
  });

  it("infobulle : un territoire sans prix n'affiche ni identifiant ni fourchette", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    await userEvent.click(screen.getByText("stub-hover-orphan"));
    const tip = screen.getByTestId("tooltip");
    expect(tip).toHaveTextContent("Commune non identifiée");
    expect(tip).toHaveTextContent("Pas de prix rattaché");
    expect(tip).not.toHaveTextContent("69997007B1");
    await userEvent.click(screen.getByText("stub-hover-known"));
    expect(screen.getByTestId("tooltip")).toHaveTextContent("DA/m²");
  });

  it("le classement affiche « Tout (N) » et non un nombre seul", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    expect(screen.getByTestId("rank-all")).toHaveTextContent(/^Tout \(\d+\)$/);
  });

  it("français par défaut, même si le navigateur est en anglais", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
    render(<App />);
    await screen.findByTestId("rank-list");
    expect(document.documentElement.lang).toBe("fr");
    vi.restoreAllMocks();
  });

  it("restaure l'état depuis le fragment d'URL et ignore les valeurs invalides", async () => {
    window.location.hash = "#w=DZ-06&z=bidon&n=inconnue";
    render(<App />);
    expect(await screen.findByTestId("detail-title")).toHaveTextContent("Béjaïa");
    expect(screen.getByTestId("select-zone")).toHaveValue("all");
  });

  it("change de langue : RTL en arabe, anglais, mémorisation", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    await userEvent.click(screen.getByTestId("lang-ar"));
    expect(document.documentElement.dir).toBe("rtl");
    await userEvent.click(screen.getByTestId("lang-en"));
    expect(document.documentElement.dir).toBe("ltr");
    expect(screen.getByText("Wilaya ranking")).toBeInTheDocument();
    expect(localStorage.getItem("immoref.lang")).toBe("en");
  });

  it("bascule de thème et ouverture de la modale", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    const before = document.documentElement.dataset.theme;
    await userEvent.click(screen.getByTestId("theme-toggle"));
    expect(document.documentElement.dataset.theme).not.toBe(before);
    await userEvent.click(screen.getByTestId("about-open"));
    expect(screen.getByTestId("about")).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(screen.queryByTestId("about")).toBeNull();
  });

  it("carte d'accueil première visite : explique le site, se ferme et ne réapparaît pas", async () => {
    render(<App />);
    const intro = await screen.findByTestId("intro");
    expect(intro.textContent).toContain("valeurs de référence officielles");
    await userEvent.click(screen.getByTestId("intro-explore"));
    expect(screen.queryByTestId("intro")).toBeNull();
    expect(localStorage.getItem("immoref.introSeen")).toBe("1");
  });

  it("carte d'accueil : « Comment ça marche ? » ouvre le panneau d'explication", async () => {
    render(<App />);
    await screen.findByTestId("intro");
    await userEvent.click(screen.getByTestId("intro-how"));
    expect(screen.queryByTestId("intro")).toBeNull();
    const about = screen.getByTestId("about");
    expect(about.textContent).toContain("À quoi ça vous sert");
    expect(about.textContent).toContain("Comment lire la carte");
  });

  it("le classement bascule entre plus chères / plus abordables", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    await userEvent.click(screen.getByTestId("rank-bottom"));
    const first = within(screen.getByTestId("rank-list")).getAllByRole("button")[0];
    expect(first.textContent).toContain("Béjaïa");
  });

  it("feuille paramètres : bouton Filtres/Fermer explicite et résumé visible", async () => {
    render(<App />);
    await screen.findByTestId("rank-list");
    const handle = screen.getByTestId("sheet-handle");
    expect(handle).toHaveAttribute("aria-expanded", "false");
    expect(handle.textContent).toContain("Filtres");
    await userEvent.click(handle);
    expect(handle).toHaveAttribute("aria-expanded", "true");
    expect(handle.textContent).toContain("Fermer");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(handle).toHaveAttribute("aria-expanded", "false");
  });

  it("mobile : loupe et menu déploient recherche et réglages, les widgets s'effacent au pan et reviennent au tap", async () => {
    stubMobile();
    try {
      render(<App />);
      await screen.findByTestId("rank-list");
      await userEvent.click(screen.getByTestId("intro-explore"));
      const app = screen.getByTestId("app");
      // Menu ⋯ : langues, thème, partage, aide regroupés
      await userEvent.click(screen.getByTestId("menu-toggle"));
      expect(screen.getByTestId("menu-toggle")).toHaveAttribute("aria-expanded", "true");
      await userEvent.click(screen.getByTestId("lang-en"));
      expect(document.documentElement.lang).toBe("en");
      await userEvent.click(screen.getByTestId("menu-toggle"));
      // Loupe : la recherche se déploie et prend le focus
      await userEvent.click(screen.getByTestId("search-toggle"));
      expect(screen.getByTestId("search-toggle")).toHaveAttribute("aria-expanded", "true");
      await vi.waitFor(() => expect(screen.getByTestId("search-input")).toHaveFocus());
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByTestId("search-toggle")).toHaveAttribute("aria-expanded", "false");
      // Pan sur la carte : les widgets du haut s'effacent, bouton discret pour les ramener
      await userEvent.click(screen.getByText("stub-pan"));
      expect(app.className).toContain("chrome-hidden");
      await userEvent.click(screen.getByTestId("chrome-reveal"));
      expect(app.className).not.toContain("chrome-hidden");
      // Tap sur la carte après un nouveau pan : réapparition aussi
      await userEvent.click(screen.getByText("stub-pan"));
      expect(app.className).toContain("chrome-hidden");
      await userEvent.click(screen.getByText("stub-tap"));
      expect(app.className).not.toContain("chrome-hidden");
    } finally {
      vi.unstubAllGlobals();
      stubFetch();
    }
  });

  it("mobile : un lieu touché sur la carte s'ouvre en fiche du bas, réduite au pan, fermée par ✕ ou Échap", async () => {
    stubMobile();
    try {
      render(<App />);
      await screen.findByTestId("rank-list");
      await userEvent.click(screen.getByTestId("intro-explore"));
      expect(screen.queryByTestId("place-card")).toBeNull();
      const card = () => screen.getByTestId("place-card");

      await userEvent.click(screen.getByText("stub-alger"));
      expect(within(card()).getByTestId("detail-title")).toHaveTextContent("Alger");
      expect(screen.getAllByTestId("detail")).toHaveLength(1); // pas de doublon caché dans la colonne Classement
      expect(card()).toHaveAttribute("data-state", "open");
      expect(screen.getByTestId("app").className).toContain("place-open");

      // Manipuler la carte réduit la fiche ; un tap sur la carte, la poignée ou la fiche la rouvre.
      await userEvent.click(screen.getByText("stub-pan"));
      expect(card()).toHaveAttribute("data-state", "peek");
      await userEvent.click(screen.getByText("stub-tap"));
      expect(card()).toHaveAttribute("data-state", "open");
      await userEvent.click(screen.getByTestId("place-card-toggle"));
      expect(card()).toHaveAttribute("data-state", "peek");
      expect(screen.getByTestId("place-card-toggle")).toHaveAttribute("aria-label", "Agrandir la fiche du lieu");
      await userEvent.click(within(card()).getByTestId("detail-title"));
      expect(card()).toHaveAttribute("data-state", "open");

      // ✕ ferme la fiche sans changer la sélection ; une nouvelle sélection la rouvre.
      await userEvent.click(screen.getByTestId("detail-close"));
      expect(screen.queryByTestId("place-card")).toBeNull();
      expect(window.location.hash).toContain("w=DZ-16");
      await userEvent.click(screen.getByText("stub-commune"));
      expect(within(card()).getByTestId("detail-title")).toHaveTextContent("Sidi M'Hamed");

      // Échap : ferme d'abord la fiche, puis remonte d'un niveau (fiche de la wilaya).
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("place-card")).toBeNull();
      expect(window.location.hash).toContain("c=c");
      fireEvent.keyDown(window, { key: "Escape" });
      expect(window.location.hash).not.toContain("c=c");
      expect(within(card()).getByTestId("detail-title")).toHaveTextContent("Alger");

      // Feuille filtres ouverte : la fiche s'efface le temps du réglage, puis revient.
      await userEvent.click(screen.getByTestId("sheet-handle"));
      expect(screen.queryByTestId("place-card")).toBeNull();
      await userEvent.click(screen.getByTestId("sheet-handle"));
      expect(card()).toBeInTheDocument();

      // Onglet Classement : la fiche reste dans la colonne, pas en carte du bas.
      await userEvent.click(screen.getByTestId("tab-list"));
      expect(screen.queryByTestId("place-card")).toBeNull();
      expect(screen.getByTestId("detail-title")).toHaveTextContent("Alger");
    } finally {
      vi.unstubAllGlobals();
      stubFetch();
    }
  });

  it("mobile : un lieu choisi dans le Classement est cadré au-dessus de la fiche qui l'attend sur la carte", async () => {
    stubMobile();
    try {
      render(<App />);
      await screen.findByTestId("rank-list");
      await userEvent.click(screen.getByTestId("intro-explore"));
      const padBottom = () => Number(screen.getByTestId("map-stub").dataset.paddingBottom);
      const noCard = padBottom();
      await userEvent.click(screen.getByTestId("tab-list"));
      await userEvent.click(within(screen.getByTestId("rank-list")).getAllByRole("button")[0]);
      // Marge utilisée pour cadrer le lieu au moment de la sélection (carte masquée)…
      const atSelection = padBottom();
      expect(atSelection).toBeGreaterThan(noCard);
      // …identique à celle de la fiche affichée au retour sur la carte.
      await userEvent.click(screen.getByTestId("tab-map"));
      expect(screen.getByTestId("place-card")).toBeInTheDocument();
      expect(padBottom()).toBe(atSelection);
    } finally {
      vi.unstubAllGlobals();
      stubFetch();
    }
  });

  it("stockage bloqué (cookies refusés) : l'application s'affiche quand même", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("accès refusé", "SecurityError");
      },
    });
    try {
      render(<App />);
      expect(await screen.findByTestId("rank-list")).toBeInTheDocument();
      expect(screen.getByTestId("intro")).toBeInTheDocument();
    } finally {
      Object.defineProperty(globalThis, "localStorage", original);
    }
  });

  it("affiche une erreur avec réessai quand le chargement échoue", async () => {
    stubFetch(3);
    render(<App />);
    expect(await screen.findByTestId("error")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByTestId("rank-list")).toBeInTheDocument();
  });
});
