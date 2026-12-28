import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Recentre la carte sans animation (accès à l'instance MapLibre exposée pour les tests),
 * puis attend l'événement « idle » : nouvelle vue rendue, tuiles chargées. Un délai fixe
 * ne suffit pas sur le runner CI (rendu logiciel lent) : un clic trop tôt ne touche rien.
 */
const centerOn = (map: Locator, lng: number, lat: number, zoom: number) =>
  map.evaluate(
    (el, a) =>
      new Promise<void>((resolve) => {
        const m = (el as unknown as { __map: { jumpTo: (o: unknown) => void; once: (e: string, cb: () => void) => void } }).__map;
        m.once("idle", () => resolve());
        m.jumpTo({ center: [a[0], a[1]], zoom: a[2] });
        setTimeout(resolve, 15_000);
      }),
    [lng, lat, zoom],
  );

/**
 * Attend la fin réelle d'une animation de zoom. data-zoom n'est mis à jour qu'à
 * zoomend : on laisse l'animation démarrer, puis on exige un niveau inchangé sur
 * plusieurs lectures — un seul poll passerait avant même le zoomend, et les
 * actions suivantes tomberaient pendant l'animation (runner CI lent).
 */
async function zoomStable(page: Page, map: Locator): Promise<number> {
  const zoomOf = async () => Number(await map.getAttribute("data-zoom"));
  await page.waitForTimeout(700);
  let prev = await zoomOf();
  let unchanged = 0;
  await expect
    .poll(
      async () => {
        const z = await zoomOf();
        unchanged = z === prev ? unchanged + 1 : 0;
        prev = z;
        return unchanged >= 4;
      },
      { intervals: [300], timeout: 15_000 },
    )
    .toBe(true);
  return prev;
}

test.describe("ImmoRef DZ — parcours principal", () => {
  test("charge la carte, colore les wilayas et affiche le classement", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app")).toBeVisible();
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await expect(page.getByTestId("legend")).toBeVisible();
    const rows = page.getByTestId("rank-list").locator("li");
    await expect(rows).toHaveCount(10);
    await page.screenshot({ path: "test-results/screens/home.png" });
  });

  test("le classement ouvre une wilaya puis une commune, Échap remonte d'un niveau", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("rank-list").locator("button").first().click();
    await expect(page.getByTestId("detail")).toBeVisible();
    await expect(page.getByTestId("map")).toHaveAttribute("data-wilaya", /DZ-\d\d/);
    await expect(page).toHaveURL(/w=DZ-\d\d/);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: "test-results/screens/wilaya.png" });

    await page.getByTestId("rank-all").click();
    await page.getByTestId("rank-list").locator("button").first().click();
    await expect(page).toHaveURL(/c=/);
    await expect(page.getByTestId("detail-headline")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/c=/);
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/w=/);
  });

  test("style SeLoger : le reste de la carte reste visible, on change de wilaya, zoom/dézoom, fil d'Ariane, Précédent", async ({ page }) => {
    await page.goto("/");
    const map = page.getByTestId("map");
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    const zoomOf = async () => Number(await map.getAttribute("data-zoom"));

    // Alger sélectionnée depuis le classement
    await page.getByTestId("rank-list").locator("button").first().click();
    await expect(map).toHaveAttribute("data-wilaya", /DZ-\d\d/);
    const first = await map.getAttribute("data-wilaya");
    await expect(page.getByTestId("breadcrumb")).toContainText("Algérie");

    // Zoom avant / arrière via les boutons. data-zoom n'est mis à jour qu'à zoomend :
    // on attend que le niveau se stabilise plutôt qu'un délai fixe, trop court sur le runner CI.
    await zoomStable(page, map);
    await page.getByTestId("zoom-out").click();
    await page.getByTestId("zoom-out").click();
    await zoomStable(page, map);
    await page.screenshot({ path: "test-results/screens/wilaya-context.png" });
    await page.getByTestId("zoom-in").click();
    await page.getByTestId("zoom-in").click();
    const z0 = await zoomStable(page, map);
    await page.getByTestId("zoom-out").click();
    await expect.poll(zoomOf).toBeLessThan(z0);
    await page.getByTestId("zoom-in").click();
    await expect.poll(zoomOf).toBeGreaterThan(z0 - 1);

    // On clique une autre wilaya (Oran) directement sur la carte, sans repasser par le pays entier
    await centerOn(map, -0.64, 35.7, 7);
    const box = (await map.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(map).toHaveAttribute("data-wilaya", "DZ-31");
    expect(first).not.toBe("DZ-31");

    // Précédent ramène à la wilaya d'avant
    await page.goBack();
    await expect(map).toHaveAttribute("data-wilaya", first!);

    // Fil d'Ariane et bouton « tout le pays »
    await page.getByTestId("breadcrumb").getByRole("button", { name: "Algérie" }).click();
    await expect(map).toHaveAttribute("data-wilaya", "");
    await page.getByTestId("rank-list").locator("button").first().click();
    await page.getByTestId("zoom-reset").click();
    await expect(map).toHaveAttribute("data-wilaya", "");
  });

  test("le site est en français par défaut, même avec un navigateur anglais", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "en-US" });
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(page.getByTestId("app")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByTestId("zoom-in")).toHaveAttribute("aria-label", "Zoom avant");
    await ctx.close();
  });

  test("la recherche (/, clavier) sélectionne une wilaya", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.keyboard.press("/");
    await expect(page.getByTestId("search-input")).toBeFocused();
    await page.keyboard.type("bejaia");
    await expect(page.getByTestId("search-list")).toContainText("Béjaïa");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("detail-title")).toContainText(/b[ée]ja[iï]a/i);
  });

  test("changer de nature, de zone et de mesure met à jour l'URL et la légende", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("select-nature").selectOption("collectif");
    await page.getByTestId("type-standing").click();
    await page.getByTestId("select-zone").selectOption("centre_ville");
    await page.getByTestId("measure-hi").click();
    await expect(page).toHaveURL(/n=collectif/);
    await expect(page).toHaveURL(/t=standing/);
    await expect(page).toHaveURL(/z=centre_ville/);
    await expect(page).toHaveURL(/m=hi/);
  });

  test("un lien partagé restaure l'état complet", async ({ page }) => {
    await page.goto("/#n=collectif&t=standing&z=residentielle&m=lo&w=DZ-16");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await expect(page.getByTestId("select-nature")).toHaveValue("collectif");
    await expect(page.getByTestId("select-zone")).toHaveValue("residentielle");
    await expect(page.getByTestId("measure-lo")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("detail-title")).toContainText("Alger");
  });

  test("estimateur, comparaison, langue et thème", async ({ page }) => {
    await page.goto("/#w=DZ-16");
    await expect(page.getByTestId("detail")).toBeVisible();
    await page.getByTestId("estimator-input").fill("100");
    await expect(page.getByTestId("estimator-result")).toContainText("DA");
    await page.getByTestId("pin-btn").click();
    await expect(page.getByTestId("compare-item")).toHaveCount(1);

    await page.getByTestId("lang-ar").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId("lang-en").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByTestId("compare")).toContainText("Comparison");

    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", /light|dark/);
    await page.screenshot({ path: "test-results/screens/detail-theme.png" });
  });

  test("à propos affiche l'avertissement et se ferme avec Échap", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("about-open").click();
    await expect(page.getByTestId("about")).toContainText(/valeurs fiscales/i);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("about")).toBeHidden();
  });

  test("export CSV du classement", async ({ page }) => {
    await page.goto("/");
    const download = page.waitForEvent("download");
    await page.getByTestId("export-csv").click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^immoref_algerie_individuel_economique_all\.csv$/);
  });

  test("fond de carte réel : plan, relief, satellite, aucun ; équipements OpenStreetMap", async ({ page }) => {
    await page.goto("/");
    const map = page.getByTestId("map");
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    const vis = (id: string) =>
      map.evaluate((el, layer) => (el as unknown as { __map: { getLayoutProperty: (l: string, p: string) => string } }).__map.getLayoutProperty(layer, "visibility"), id);

    await expect(map).toHaveAttribute("data-basemap", "plan");
    expect(await vis("bm-light")).toBe("visible");
    expect(await vis("bm-sat")).toBe("none");
    await page.getByTestId("attrib-toggle").click();
    await expect(page.getByTestId("map-attrib")).toContainText("OpenStreetMap");

    await page.getByTestId("basemap-satellite").click();
    await expect(map).toHaveAttribute("data-basemap", "satellite");
    expect(await vis("bm-sat")).toBe("visible");
    expect(await vis("bm-light")).toBe("none");
    await expect(page.getByTestId("map-attrib")).toContainText("Esri");

    await page.getByTestId("basemap-none").click();
    expect(await vis("bm-sat")).toBe("none");
    await expect(page.getByTestId("opacity")).toHaveCount(0);

    // le choix est mémorisé
    await page.reload();
    await expect(page.getByTestId("map")).toHaveAttribute("data-basemap", "none");
    await page.getByTestId("basemap-relief").click();

    // équipements : chargement à la demande, calque visible, comptage dans la fiche
    expect(await vis("amenity-sante")).toBe("none");
    const geojson = page.waitForResponse((r) => r.url().endsWith("/data/amenities.geojson"));
    await page.getByTestId("amenity-sante").check();
    expect((await geojson).ok()).toBe(true);
    expect(await vis("amenity-sante")).toBe("visible");
    // l'attribution est réduite au bouton ⓘ et se referme au rechargement : on la rouvre
    await page.getByTestId("attrib-toggle").click();
    await expect(page.getByTestId("map-attrib")).toContainText("ODbL");
    await page.getByTestId("rank-list").locator("button").first().click();
    await expect(page.getByTestId("detail-amenities")).toBeVisible();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "test-results/screens/relief-amenities.png" });
  });

  test.describe("ma position", () => {
    test.use({ permissions: ["geolocation"], geolocation: { latitude: 36.7538, longitude: 3.0588 } });

    test("projette ma position sur la carte et sélectionne ma wilaya", async ({ page }) => {
      await page.goto("/");
      const map = page.getByTestId("map");
      await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
      await page.getByTestId("locate").click();
      await expect(page.getByTestId("locate-toast")).toContainText("Utiliser votre position");
      await page.getByTestId("locate-retry").click();
      await expect(map).toHaveAttribute("data-located", "true");
      await expect(page.getByTestId("locate-toast")).toContainText("Vous êtes ici");
      await expect(map).toHaveAttribute("data-wilaya", "DZ-16");
      await expect(page.getByTestId("detail")).toBeVisible();
      // le point bleu est bien sur la carte, au centre de la vue
      await page.waitForTimeout(1200);
      const px = await map.evaluate((el) => {
        const m = (el as unknown as { __map: { project: (p: number[]) => { x: number; y: number }; querySourceFeatures: (s: string) => unknown[] } }).__map;
        return { n: m.querySourceFeatures("me").length, ...m.project([3.0588, 36.7538]) };
      });
      expect(px.n).toBeGreaterThan(0);
      expect(px.x).toBeGreaterThan(0);
      expect(px.y).toBeGreaterThan(0);
      await page.screenshot({ path: "test-results/screens/located.png" });
    });

    test("stockage indisponible : l'explication n'est donnée qu'une fois", async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          configurable: true,
          get() {
            throw new DOMException("accès refusé", "SecurityError");
          },
        });
        const w = window as unknown as { __geoCalls: number };
        w.__geoCalls = 0;
        const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
        navigator.geolocation.getCurrentPosition = (ok, ko, opts) => {
          w.__geoCalls += 1;
          real(ok, ko, opts);
        };
      });
      await page.goto("/");
      const map = page.getByTestId("map");
      await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
      const geoCalls = () => page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls);
      await page.getByTestId("locate").click();
      await expect(page.getByTestId("locate-toast")).toContainText("Utiliser votre position");
      expect(await geoCalls()).toBe(0);
      await page.getByTestId("locate-retry").click();
      await expect(page.getByTestId("locate-toast")).toContainText("Vous êtes ici");
      expect(await geoCalls()).toBe(1);
      // Deuxième tap : demande directe, sans nouvelle explication.
      await page.getByTestId("locate").click();
      await expect.poll(geoCalls).toBe(2);
      await expect(page.getByTestId("locate-retry")).toHaveCount(0);
    });
  });

  test.describe("ma position hors d'Algérie", () => {
    test.use({ permissions: ["geolocation"], geolocation: { latitude: 48.8566, longitude: 2.3522 } });
    test("prévient sans sélectionner de wilaya", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
      await page.getByTestId("locate").click();
      await page.getByTestId("locate-retry").click();
      await expect(page.getByTestId("locate-toast")).toContainText("hors d'Algérie");
      await expect(page.getByTestId("map")).toHaveAttribute("data-wilaya", "");
    });
  });

  test("localisation refusée : message explicite", async ({ page, context }) => {
    await context.clearPermissions();
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_ok, ko) => ko?.({ code: 1, PERMISSION_DENIED: 1, message: "denied" } as GeolocationPositionError);
    });
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("locate").click();
    await expect(page.getByTestId("locate-toast")).toContainText("Utiliser votre position");
    await page.getByTestId("locate-retry").click();
    await expect(page.getByTestId("locate-toast")).toContainText("Pas de souci");
    await expect(page.getByTestId("locate-retry")).toContainText("Réessayer");
    await page.getByTestId("locate-close").click();
    await expect(page.getByTestId("locate-toast")).toHaveCount(0);
  });

  test("coordonnées GPS collées : marqueur, commune détectée et fiche ouverte", async ({ page }) => {
    await page.goto("/");
    const map = page.getByTestId("map");
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("search-input").fill("https://www.google.com/maps/@36.7538,3.0588,15z");
    await expect(page.getByTestId("coords-hit")).toBeVisible();
    await page.getByTestId("coords-hit").click();
    await expect(map).toHaveAttribute("data-pinned", "true");
    await expect(map).toHaveAttribute("data-wilaya", "DZ-16");
    await expect(page.getByTestId("locate-toast")).toContainText("Coordonnées projetées");
    await expect(page.getByTestId("detail")).toBeVisible();
  });

  test("les données ouvertes sont téléchargeables", async ({ request }) => {
    const res = await request.get("/data/prix_communes.csv");
    expect(res.ok()).toBe(true);
    expect(await res.text()).toContain("wilaya_code");
  });

  test("affiche une erreur avec réessai si les données sont indisponibles", async ({ page }) => {
    await page.route("**/data/meta.json", (r) => r.abort());
    await page.goto("/");
    await expect(page.getByTestId("error")).toBeVisible();
    await page.unroute("**/data/meta.json");
    await page.getByRole("button", { name: /réessayer/i }).click();
    await expect(page.getByTestId("app")).toBeVisible();
  });

  test("@mobile bascule entre carte et classement", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("tab-list").click();
    await expect(page.getByTestId("ranking")).toBeVisible();
    await page.screenshot({ path: "test-results/screens/mobile-list.png" });
    await page.getByTestId("tab-map").click();
    // en mobile la légende vit dans la feuille filtres, fermée par défaut : on l'ouvre
    await expect(page.getByTestId("sheet-handle")).toBeVisible();
    await page.getByTestId("sheet-handle").click();
    await expect(page.getByTestId("legend")).toBeVisible();
    await page.screenshot({ path: "test-results/screens/mobile-map.png" });
  });

  test("@mobile un lieu choisi dans le Classement reste visible au-dessus de sa fiche sur la carte", async ({ page }) => {
    await page.goto("/");
    const map = page.getByTestId("map");
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("intro-explore").click();
    await page.getByTestId("tab-list").click();
    await page.getByTestId("rank-list").locator("button").first().click();
    await expect(map).toHaveAttribute("data-wilaya", /DZ-\d\d/);
    const code = (await map.getAttribute("data-wilaya"))!;
    await page.getByTestId("tab-map").click();
    const card = page.getByTestId("place-card");
    await expect(card).toBeVisible();
    await zoomStable(page, map);
    // Point le plus bas du contour de la wilaya, en pixels écran.
    const placeBottom = await map.evaluate((el, id) => {
      type Coords = number[] | Coords[];
      const m = (el as unknown as {
        __map: { querySourceFeatures: (s: string, o: unknown) => { geometry: { coordinates: Coords } }[]; project: (c: number[]) => { y: number } };
      }).__map;
      let maxY = -Infinity;
      const walk = (c: Coords): void => {
        if (typeof c[0] === "number") maxY = Math.max(maxY, m.project(c as number[]).y);
        else (c as Coords[]).forEach(walk);
      };
      for (const f of m.querySourceFeatures("wilayas", { filter: ["==", ["get", "id"], id] })) walk(f.geometry.coordinates);
      return maxY;
    }, code);
    const cardTop = (await card.boundingBox())!.y;
    expect(placeBottom).toBeGreaterThan(0);
    expect(placeBottom).toBeLessThanOrEqual(cardTop);
  });

  test("@mobile feuille filtres : fermée par défaut, ouverture, réglage, fermeture", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("intro-explore").click();
    const handle = page.getByTestId("sheet-handle");
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect(handle).toContainText("Filtres");
    await expect(page.getByTestId("select-nature")).toBeHidden();

    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("select-nature")).toBeVisible();
    await page.getByTestId("select-nature").selectOption("collectif");
    await expect(page).toHaveURL(/n=collectif/);
    await page.screenshot({ path: "test-results/screens/mobile-filters.png" });

    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("select-nature")).toBeHidden();
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(handle).toHaveAttribute("aria-expanded", "false");
  });

  test("@mobile tap sur la carte : fiche du lieu en carte du bas, réduite au pan, fermée par ✕ et Échap", async ({ page }) => {
    await page.goto("/");
    const map = page.getByTestId("map");
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
    await page.getByTestId("intro-explore").click();
    const card = page.getByTestId("place-card");
    await expect(card).toHaveCount(0);

    // Tap sur Alger, à un zoom où seules les wilayas sont cliquables.
    await centerOn(map, 3.06, 36.7, 5.5);
    const box = (await map.boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.touchscreen.tap(center.x, center.y);
    await expect(map).toHaveAttribute("data-wilaya", "DZ-16");
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("data-state", "open");
    await expect(card.getByTestId("detail-title")).toContainText("Alger");
    await expect(card.getByTestId("detail-headline")).toBeVisible();
    await zoomStable(page, map);
    // La fiche laisse la carte visible et ne masque ni la feuille filtres ni les onglets.
    const cardBox = (await card.boundingBox())!;
    expect(cardBox.height).toBeLessThan(box.height * 0.45);
    const handleBox = (await page.getByTestId("sheet-handle").boundingBox())!;
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(handleBox.y);
    await page.screenshot({ path: "test-results/screens/mobile-place-card.png" });

    // Pan de la carte : la fiche se réduit et les widgets du haut s'effacent (PR #6).
    await page.mouse.move(center.x, center.y - 100);
    await page.mouse.down();
    await page.mouse.move(center.x + 60, center.y - 40, { steps: 8 });
    await page.mouse.up();
    await expect(card).toHaveAttribute("data-state", "peek");
    await expect(page.getByTestId("app")).toHaveClass(/chrome-hidden/);
    await expect(card.getByTestId("detail-title")).toBeVisible();
    await page.screenshot({ path: "test-results/screens/mobile-place-card-peek.png" });
    await page.getByTestId("place-card-toggle").click();
    await expect(card).toHaveAttribute("data-state", "open");

    // ✕ : la fiche se ferme, la wilaya reste sélectionnée.
    await card.getByTestId("detail-close").click();
    await expect(card).toHaveCount(0);
    await expect(map).toHaveAttribute("data-wilaya", "DZ-16");
    await expect(page).toHaveURL(/w=DZ-16/);

    // Nouveau tap (une commune d'Alger) : la fiche revient ; Échap la ferme sans changer de lieu.
    await zoomStable(page, map);
    await page.touchscreen.tap(center.x, center.y - 60);
    await expect(page).toHaveURL(/c=/);
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(page).toHaveURL(/c=/);
  });
});
