import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { parseEnquetes } from "./src/schema.ts";

const GEOJSON = new URL("./data/enquetes.geojson", import.meta.url);

/** Fait échouer build et dev server si data/enquetes.geojson ne respecte pas src/schema.ts. */
const checkEnquetes = (): Plugin => ({
  name: "check-enquetes",
  buildStart() {
    const n = parseEnquetes(JSON.parse(readFileSync(GEOJSON, "utf8"))).length;
    this.info(`enquetes.geojson : ${n} enquêtes conformes`);
  },
});

// Servi sur https://thibaut-l214.github.io/carte-enquetes/
export default defineConfig({
  base: "/carte-enquetes/",
  plugins: [checkEnquetes()],
  build: {
    // MapLibre seul pèse ~1,3 Mo (330 ko gzip) : avertissement attendu.
    chunkSizeWarningLimit: 1500,
  },
});
