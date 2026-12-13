// Builds the instrument sites in docs/: each one's bundle (app.js, app.css and, where it renders offline,
// render-worker.js) from its src/, and lib/ with the library's worker, worklet and that instrument's engine, so each
// folder serves as a static site. The JL8000 and Vaccine B sites also get their bundled free firmware, which each page
// boots unless the user loaded an image of their own. Run after `bun run build` (make docs does both). The outputs are gitignored.
// VERIFIED: make e2e builds the sites with this script and each site's browser_check.py drives the result.
import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const sites = [
  { dir: 'docs/la303', engine: 'la303', workers: ['render-worker'], extra: ['firmware/la303.bin'] },
  { dir: 'docs/ls101', engine: 'ls101', workers: ['render-worker'], extra: ['firmware/ls101.bin'] },
  { dir: 'docs/jl8000', engine: 'je8086', workers: ['render-worker'], extra: ['firmware/jp8000-free.bin'] },
  { dir: 'docs/vaccine_b', engine: 'osirus', workers: ['render-worker'], extra: ['firmware/vaccine-b-free.bin'] },
];
for (const { dir, engine, workers, extra } of sites) {
  await build({
    bundle: true, format: 'esm', target: 'es2022', platform: 'browser', external: ['node:*'], logLevel: 'warning',
    entryPoints: Object.fromEntries([['app', `${dir}/src/main.tsx`], ...workers.map((w) => [w, `${dir}/src/${w}.ts`])]), outdir: dir,
  });
  await rm(`${dir}/lib`, { recursive: true, force: true });
  await mkdir(`${dir}/lib`, { recursive: true });
  for (const file of ['worker.js', 'worklet.js', ...(['ls101', 'la303'].includes(engine) ? [] : [`${engine}_engine.mjs`]), `${engine}_engine.wasm`]) await copyFile(`dist/${file}`, `${dir}/lib/${file}`);
  for (const file of extra) await copyFile(file, `${dir}/lib/${file.split('/').pop()}`);
  console.log(`${dir}: ${['app.js', 'app.css', ...workers.map((w) => `${w}.js`)].join(', ')} and lib/ built`);
}
