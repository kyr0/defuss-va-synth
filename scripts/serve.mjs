import { createServer } from 'node:http';
import { open, realpath } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.woff2':'font/woff2'};
const args=process.argv.slice(2);
const where=args.indexOf('--port');
const port=where===-1?4173:Number(args[where+1]);
if (!Number.isSafeInteger(port)||port<0||port>65535) throw new RangeError('Bad port');
const server=createServer(async(req,res)=>{
  const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
  try {
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405,headers).end();return;}
    let pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname==='/'){res.writeHead(302,{...headers,Location:'/demo/'}).end();return;}
    if(pathname==='/demo/'||pathname==='/demo')pathname='/demo/index.html';
    const area=pathname.split('/')[1];
    if(!['demo','dist'].includes(area))throw Error();
    const file=await realpath(resolve(root,'.'+pathname));
    if(!file.startsWith(resolve(root,area)+sep)||!Object.hasOwn(mime,extname(file)))throw Error();
    const handle=await open(file,'r');
    res.writeHead(200,{...headers,'Content-Type':mime[extname(file)]});
    if (req.method==='HEAD'){await handle.close();res.end();} else handle.createReadStream().on('error',()=>res.destroy()).pipe(res);
  } catch {res.writeHead(404,headers).end();}
});
// VERIFIED: one line per event: ISO-8601 UTC time, level, message, key=value.
const log=(level,message,fields={})=>console.log([new Date().toISOString(),level,message,...Object.entries(fields).map(([k,v])=>`${k}=${v}`)].join(' '));
server.listen(port,'127.0.0.1',()=>log('INFO','listening',{url:`http://127.0.0.1:${server.address().port}/demo/`}));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{
  log('INFO','stopping',{signal});
  server.close(()=>process.exit(0));
  server.closeAllConnections();
});
