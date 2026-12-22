// Builds the zip we deploy: npm run package
// Everything goes into one JavaScript file. Azure stalled for 10 minutes on the
// thousands of small files in node_modules; this package has only a few.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { build as buildPage } from "vite";

const out = "dist/package"; // git ignores dist/ and every zip
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/dist`, { recursive: true });

await build({
  entryPoints: ["src/server.ts"],
  // Two folders deep, like src/catalog/, because the catalog loads ../../data.
  outfile: `${out}/dist/bundle/server.js`,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["pg-native", "cloudflare:sockets"], // optional parts of pg that we do not use
  // Some packages still use these older Node names, which ES modules do not have.
  banner: {
    js: `import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;`,
  },
  logLevel: "warning",
});

// The web page. The server looks for it in dist/web.
await buildPage({
  configFile: "web/vite.config.ts",
  build: { outDir: resolve(out, "dist/web") },
  logLevel: "warn",
});

writeFileSync(`${out}/dist/server.js`, 'import "./bundle/server.js";\n'); // the host's start file
writeFileSync(`${out}/package.json`, '{ "name": "twiggy-genie", "private": true, "type": "module" }\n');
cpSync("data", `${out}/data`, { recursive: true });

// The name says which commit is inside, so a rollback is easy to find.
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const changed = git("status", "--porcelain") !== "";
const zip = `twiggy-genie-${git("rev-parse", "--short", "HEAD")}${changed ? "-uncommitted" : ""}.zip`;
rmSync(`dist/${zip}`, { force: true });
const contents = ["dist", "data", "package.json"];
if (process.platform === "win32") {
  // Windows' own tar writes zips; Git Bash has a different tar that cannot.
  const tar = `${process.env.SystemRoot}\\System32\\tar.exe`;
  execFileSync(tar, ["-a", "-cf", `../${zip}`, ...contents], { cwd: out });
} else {
  execFileSync("zip", ["-qr", `../${zip}`, ...contents], { cwd: out });
}
console.log(`dist/${zip}`);
