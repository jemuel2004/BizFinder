import { defineConfig } from "tsup";

// Bundles the API, the worker, the database CLIs and the data loaders into dist/.
// npm dependencies stay external; the shared workspace package is bundled in.
export default defineConfig({
  entry: {
    server: "src/server.ts",
    worker: "src/worker.ts",
    migrate: "src/database/migrate.ts",
    seed: "src/database/seed.ts",
    "load-geography": "src/database/loaders/load-geography.ts",
    "import-osm": "src/database/loaders/import-osm.ts",
    "import-files": "src/database/loaders/import-files.ts",
  },
  format: "esm",
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  noExternal: ["@bizfinder/shared"],
});
