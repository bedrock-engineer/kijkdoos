import { defineConfig } from "vite";

// The widget for Python notebooks: one file with everything in it, as anywidget loads one module.
export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "../python/src/kijkdoos/static",
    emptyOutDir: true,
    license: { fileName: "widget-licenses.md" }, // the file has to go along with the widget
    lib: { entry: "src/widget.ts", formats: ["es"], fileName: () => "widget.js" },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
