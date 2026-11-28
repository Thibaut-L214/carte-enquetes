import { defineConfig } from "vite";

// Servi sur https://thibaut-l214.github.io/carte-enquetes/
export default defineConfig({
  base: "/carte-enquetes/",
  build: {
    // MapLibre seul pèse ~1,3 Mo (330 ko gzip) : avertissement attendu.
    chunkSizeWarningLimit: 1500,
  },
});
