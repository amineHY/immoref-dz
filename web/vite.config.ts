/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `base` relatif : le site fonctionne aussi bien à la racine qu'en sous-chemin (GitHub Pages).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { maplibre: ["maplibre-gl"] } },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    coverage: { provider: "v8", include: ["src/lib/**", "src/hooks/**", "src/components/**", "src/App.tsx"], exclude: ["src/components/MapView.tsx"] },
  },
});
