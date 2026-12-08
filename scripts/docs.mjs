// Builds the LT-8000 site in docs/lt8000/: its bundle (app.js, app.css, render-worker.js) from docs/lt8000/src/, and
// lib/ with the library's worker, worklet and LT-8000 engine and the bundled free firmware, so the folder serves as a
// static site. Run after `bun run build` (make docs does both). The outputs are gitignored. VERIFIED: make e2e builds
// the site with this script and docs/lt8000/browser_check.py drives the result.
import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const site = 'docs/lt8000';
await build({
  bundle: true, format: 'esm', target: 'es2022', platform: 'browser', external: ['node:*'], logLevel: 'warning',
  entryPoints: { app: `${site}/src/main.ts`, 'render-worker': `${site}/src/render-worker.ts` }, outdir: site,
});
await rm(`${site}/lib`, { recursive: true, force: true });
await mkdir(`${site}/lib`, { recursive: true });
for (const file of ['worker.js', 'worklet.js', 'je8086_engine.mjs', 'je8086_engine.wasm']) await copyFile(`dist/${file}`, `${site}/lib/${file}`);
await copyFile('firmware/jp8000-free.bin', `${site}/lib/jp8000-free.bin`);
console.log(`${site}: app.js, app.css, render-worker.js and lib/ built`);
