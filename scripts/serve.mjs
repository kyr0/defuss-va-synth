import { createServer } from 'node:http';
import { open, realpath } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.woff2':'font/woff2','.json':'application/json','.mp3':'audio/mpeg'};
const args=process.argv.slice(2);
const where=args.indexOf('--port');
const port=where===-1?4173:Number(args[where+1]);
if (!Number.isSafeInteger(port)||port<0||port>65535) throw new RangeError('Bad port');
const server=createServer(async(req,res)=>{
  const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
  try {
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405,headers).end();return;}
    let pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname==='/'){res.writeHead(302,{...headers,Location:'/demo/'}).end();return;}
    if(pathname==='/demo/'||pathname==='/demo')pathname='/demo/index.html';
    // A site's folder without its slash redirects to it: the page's relative links (./app.js) resolve against the slash.
    // VERIFIED: tests/serve.test.ts; served as the page itself, /docs/jl8000 loaded /docs/app.js, a 404.
    if(pathname==='/docs'||/^\/docs\/[\w-]+$/.test(pathname)){res.writeHead(301,{...headers,Location:`${pathname}/`}).end();return;}
    if(pathname.endsWith('/'))pathname+='index.html';
    const area=pathname.split('/')[1];
    if(!['demo','dist','firmware','docs'].includes(area))throw Error();
    const file=await realpath(resolve(root,'.'+pathname));
    // Only the bundled open firmware images and their static-site copies are public.
    const images = ['firmware/jp8000-free.bin', 'docs/jl8000/lib/jp8000-free.bin', 'firmware/vaccine-b-free.bin', 'docs/vaccine_b/lib/vaccine-b-free.bin', 'firmware/ls101.bin', 'docs/ls101/lib/ls101.bin', 'firmware/la303.bin', 'docs/la303/lib/la303.bin'];
    const image = images.some(path => file === resolve(root, path));
    const type=image?'application/octet-stream':area==='firmware'?undefined:mime[extname(file)];
    if(!file.startsWith(resolve(root,area)+sep)||!type)throw Error();
    const handle=await open(file,'r');
    // One byte range (RFC 9110), so a media element fetches the part it seeks to. VERIFIED: tests/serve.test.ts reads
    // ranges of a demo recording; docs/jl8000/browser_check.py seeks 40 s into one.
    const size=(await handle.stat()).size;
    const [,from,to]=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range??'')??[];
    const ranged=Boolean(from||to);
    const start=from?Number(from):to?Math.max(0,size-Number(to)):0, end=from&&to?Math.min(Number(to),size-1):size-1;
    if(ranged&&start>end){await handle.close();res.writeHead(416,{...headers,'Content-Range':`bytes */${size}`}).end();return;}
    res.writeHead(ranged?206:200,{...headers,'Content-Type':type,'Accept-Ranges':'bytes','Content-Length':Math.max(0,end-start+1),...(ranged&&{'Content-Range':`bytes ${start}-${end}/${size}`})});
    if (req.method==='HEAD'){await handle.close();res.end();} else handle.createReadStream(ranged?{start,end}:{}).on('error',()=>res.destroy()).pipe(res);
  } catch {res.writeHead(404,headers).end();}
});
// VERIFIED: one line per event: ISO-8601 UTC time, level, message, key=value.
const log=(level,message,fields={})=>console.log([new Date().toISOString(),level,message,...Object.entries(fields).map(([k,v])=>`${k}=${v}`)].join(' '));
server.listen(port,'127.0.0.1',()=>log('INFO','listening',{url:`http://127.0.0.1:${server.address().port}/demo/`,site:`http://127.0.0.1:${server.address().port}/docs/jl8000/`,docs:`http://127.0.0.1:${server.address().port}/docs/`}));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{
  log('INFO','stopping',{signal});
  server.close(()=>process.exit(0));
  server.closeAllConnections();
});
