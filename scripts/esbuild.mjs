import { build } from 'esbuild';
import { cp, mkdir, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const common={bundle:true,format:'esm',target:'es2022',platform:'neutral',mainFields:['module','main'],external:['node:*'],logLevel:'warning'};
await mkdir('dist',{recursive:true});
await build({...common,entryPoints:{'firmware-host':'src/firmware-host.ts',worker:'src/transport/worker.ts',worklet:'src/transport/worklet.ts'},outdir:'dist'});
// The firmware host remains a separate module so existing PCM qualification receipts still cover its exact bytes.
// VERIFIED: scripts/check-release.mjs hashes dist/firmware-host.js against the receipts.
await build({...common,entryPoints:{index:'src/index.ts'},outdir:'dist',external:['node:*','./firmware-host.js']});
await build({...common,entryPoints:{offline:'src/offline.ts'},outdir:'dist',external:['node:*','./index.js']});
await cp('engines','dist',{recursive:true});
if (!process.argv.includes('--core-only')) {
  await access('demo/app.ts');
  await build({...common,external:['node:*','./assets/*.woff2'],platform:'browser',entryPoints:{app:'demo/app.ts','render-worker':'demo/render-worker.ts'},outdir:'demo',allowOverwrite:true});
}
execFileSync(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.build.json'],{stdio:'inherit'});
