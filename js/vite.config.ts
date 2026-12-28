import { defineConfig } from "vite";
import manifest from "./package.json" with { type: "json" };

const external = Object.keys(manifest.dependencies);

// The dependencies stay imports, so a page that uses three.js itself loads one copy of it.
export default defineConfig({
  build: {
    minify: false,
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "index.js" },
    rollupOptions: {
      external: (id) => external.some((name) => id === name || id.startsWith(`${name}/`)),
    },
  },
});
