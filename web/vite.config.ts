import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Writes a small .br and .gz copy beside each script and stylesheet. The server sends the one a browser accepts. */
const compress: Plugin = {
  name: "compress",
  apply: "build",
  writeBundle({ dir }, files) {
    for (const name of Object.keys(files).filter((n) => /\.(js|css)$/.test(n))) {
      const path = join(dir!, name);
      const content = readFileSync(path);
      writeFileSync(`${path}.br`, brotliCompressSync(content));
      writeFileSync(`${path}.gz`, gzipSync(content, { level: 9 }));
    }
  },
};

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), compress],
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    assetsInlineLimit: 0, // the page may load only real files, not inlined ones
  },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
