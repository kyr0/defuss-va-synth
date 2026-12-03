"""Exercise the shipped AudioWorklet with an actual cross-origin-isolated worker producer."""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright


WORKER = '''import {AudioPipe,CTRL} from './pipe.js';
self.onmessage=({data:{storage,armed}})=>{
  const pipe=new AudioPipe(storage);
  const left=Float32Array.from({length:2050},(_,i)=>(i+1)/4096);
  const right=Float32Array.from(left,x=>-x);
  pipe.write(left,right,left.length);
  if(armed) Atomics.store(pipe.control,CTRL.active,1);
  postMessage('ready');
};'''

EXPERIMENT = '''async (armed)=>{
  const {AudioPipe,allocatePipe,CTRL}=await import('/pipe.js');
  const frames=2304;
  const ctx=new OfflineAudioContext(2,frames,48000);
  const storage=allocatePipe(2050);
  const pipe=new AudioPipe(storage);
  await ctx.audioWorklet.addModule('/worklet.js');
  const node=new AudioWorkletNode(ctx,'defuss-va-output-v1',{
    numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:storage
  });
  node.connect(ctx.destination);
  const producer=new Worker('/producer.js',{type:'module'});
  try {
    await new Promise((resolve,reject)=>{
      producer.onmessage=resolve; producer.onerror=e=>reject(new Error(e.message));
      producer.postMessage({storage,armed});
    });
    const audio=await ctx.startRendering();
    const a=audio.getChannelData(0),b=audio.getChannelData(1);
    for(let i=0;i<frames;i++) {
      const x=armed && i<2050 ? (i+1)/4096 : 0;
      if(a[i]!==x || b[i]!==-x) throw new Error('PCM differs at '+i+': '+a[i]+','+b[i]);
    }
    return {checkedStereoFrames:frames,armed,rendered:pipe.outputFrames,contextFrameOffset:pipe.contextFrameOffset ?? null,
      underruns:Atomics.load(pipe.control,CTRL.underruns),missing:Atomics.load(pipe.control,CTRL.missingFrames),
      timedWorkletQuanta:pipe.timing('worklet').samples};
  } finally { producer.terminate(); }
}'''


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'")
        super().end_headers()

    def do_GET(self):
        if self.path=='/stall/worklet.js':
            self.server.release_module.wait(10)
            self.path='/worklet.js'
        if self.path=='/release-module':
            self.server.release_module.set()
            self.send_response(204)
            self.end_headers()
            return
        try: super().do_GET()
        except (BrokenPipeError,ConnectionResetError): pass

    def log_message(self, fmt, *values):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--worklet', type=Path, help='Previously built worklet.js to test')
    parser.add_argument('--chromium', help='Chromium executable path')
    args = parser.parse_args()
    root = args.repo.resolve()
    with tempfile.TemporaryDirectory() as directory:
        public = Path(directory)
        for name in ('pipe','live','worklet'):
            out = public / (name + '.js')
            if name == 'worklet' and args.worklet:
                out.write_bytes(args.worklet.read_bytes())
                continue
            subprocess.run([str(root/'node_modules/esbuild/bin/esbuild'), str(root/f'src/transport/{name}.ts'),
                            '--bundle','--format=esm',f'--outfile={out}'],check=True,capture_output=True)
        (public/'producer.js').write_text(WORKER)
        (public/'index.html').write_text('<!doctype html><title>Stereo worklet test</title>')
        handler = functools.partial(Handler, directory=directory)
        with ThreadingHTTPServer(('127.0.0.1',0),handler) as server, sync_playwright() as pw:
            server.release_module=threading.Event()
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                browser=pw.chromium.launch(executable_path=args.chromium)
                page=browser.new_page()
                page.goto(f'http://127.0.0.1:{server.server_port}/')
                assert page.evaluate('crossOriginIsolated')
                values=[page.evaluate(EXPERIMENT,armed) for armed in (False,True)]
                assert [(v['rendered'],v['underruns'],v['missing']) for v in values] == [(0,0,0),(2304,2,254)], values
                assert [v['contextFrameOffset'] for v in values] == [None,254], values
                startup=page.evaluate("""async()=>{
                  const {VaSynth}=await import('/live.js');
                  const context=new AudioContext(),cancel=new AbortController();
                  const options={context,model:'jp8000',firmware:new Uint8Array(),assetBase:new URL('/stall/',location.href)};
                  try {
                    const aborted=VaSynth.open({...options,signal:cancel.signal}).then(()=>null,e=>e.name);
                    const timed=VaSynth.open({...options,bootTimeoutMs:20}).then(()=>null,e=>e.message);
                    cancel.abort();
                    return await Promise.race([Promise.all([aborted,timed]),new Promise((_,reject)=>setTimeout(()=>reject(new Error('stalled worklet ignored startup cancellation')),3000))]);
                  } finally { await fetch('/release-module');await context.close(); }
                }""")
                assert startup==['AbortError','Firmware boot timed out'],startup
                print(json.dumps({'chromium':browser.version,'runs':values,'stalledModule':startup},indent=2))
                browser.close()
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    main()
