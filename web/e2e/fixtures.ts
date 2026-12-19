import { test as base, expect } from "@playwright/test";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** Les tests restent hermétiques : les tuiles de fond (Esri, AWS) sont remplacées par un pixel. REAL_TILES=1 pour les laisser passer. */
export const test = base.extend<{ tiles: void }>({
  tiles: [
    async ({ page }, use) => {
      if (!process.env.REAL_TILES) {
        await page.route(/(arcgisonline\.com|elevation-tiles-prod)/, (route) =>
          route.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 }),
        );
      }
      await use();
    },
    { auto: true },
  ],
});
export { expect };
