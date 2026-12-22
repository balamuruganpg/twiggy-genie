import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    assetsInlineLimit: 0, // the page may load only real files, not inlined ones
  },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
