"""Private-firmware E2E and real-time smoke. Serve only whitelisted in-memory assets on loopback."""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

CAPTURE = '''class Capture extends AudioWorkletProcessor {
  constructor(o){super();const p=o.processorOptions;this.data=new Float32Array(p.storage);this.capture=p.captureFrames;this.end=p.wallFrames;this.frame=0;}
  process(inputs){
    const input=inputs[0]; const frames=input?.[0]?.length ?? 128;
    const count=Math.max(0,Math.min(frames,this.capture-this.frame));
    for(let i=0;i<count;i++){this.data[2*(this.frame+i)]=input?.[0]?.[i]??0;this.data[2*(this.frame+i)+1]=input?.[1]?.[i]??0;}
    this.frame+=frames;
    if(this.frame>=this.end){this.port.postMessage(this.frame);return false;}return true;
  }
} registerProcessor('va-qualified-capture',Capture);'''
ORACLE = '''import { OfflineVaSynth } from '/dist/index.js';
onmessage=async({data:d})=>{let synth;try {
  synth=await OfflineVaSynth.open({model:d.model,firmware:d.firmware,assetBase:new URL(d.base),sampleRate:d.rate,mode:'jit',prerollFrames:d.prerollFrames});
  let left,right;
  if (d.pattern) {
    synth.scheduleTimed(d.events.map(e=>({time:e.frame/d.rate,bytes:e.bytes})));
    left=new Float32Array(d.frames);right=new Float32Array(d.frames);
    for(let i=0,offset=0;offset<d.frames;i++) {
      const n=Math.min(d.pattern[i%d.pattern.length],d.frames-offset);
      synth.renderInto(left.subarray(offset,offset+n),right.subarray(offset,offset+n));offset+=n;
    }
  } else { synth.schedule(d.events);({left,right}=synth.render(d.frames)); }
  postMessage({left,right,stats:synth.stats()},[left.buffer,right.buffer]);
} catch(e){postMessage({error:String(e)});} finally{synth?.close();}};'''


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dist',type=Path,required=True)
    p.add_argument('--firmware',type=Path,required=True)
    p.add_argument('--model',choices=['jp8000','virus-b'],required=True)
    p.add_argument('--chromium')
    p.add_argument('--rate',type=int,default=48000)
    p.add_argument('--seconds',type=int,default=9)
    p.add_argument('--lead',type=int,default=512)
    p.add_argument('--preroll',type=int)
    p.add_argument('--qualify-only',action='store_true')
    p.add_argument('--trace-graph',action='store_true',help='Use Chromium tracing to measure the full realtime graph under test')
    p.add_argument('--output',type=Path)
    args=p.parse_args()
    if not 6<=args.seconds<=3600: p.error('seconds must be 6 through 3600')
    instrument={'jp8000':'je8086','virus-b':'osirus'}[args.model]
    routes={'/':('text/html',b'<!doctype html><title>Firmware E2E</title>'),'/fixture':('application/octet-stream',args.firmware.read_bytes()),'/run.js':('text/javascript',Path(__file__).with_name('live_board.mjs').read_bytes()),'/oracle.js':('text/javascript',ORACLE.encode()),'/capture.js':('text/javascript',CAPTURE.encode())}
    hashes={}
    for name in ['index.js','worker.js','worklet.js',instrument+'_engine.mjs',instrument+'_engine.wasm']:
        data=(args.dist/name).read_bytes();hashes[name]=hashlib.sha256(data).hexdigest()
        routes['/dist/'+name]=('application/wasm' if name.endswith('.wasm') else 'text/javascript',data)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,fmt,*values): pass
        def do_GET(self):
            if self.path not in routes: self.send_error(404);return
            mime,data=routes[self.path]; self.send_response(200)
            self.send_header('Content-type',mime)
            self.send_header('Cross-Origin-Opener-Policy','same-origin')
            self.send_header('Cross-Origin-Embedder-Policy','require-corp')
            self.send_header('Content-Security-Policy',"default-src 'self';script-src 'self' 'wasm-unsafe-eval'")
            self.end_headers();self.wfile.write(data)
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw:
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            browser=pw.chromium.launch(executable_path=args.chromium,args=['--autoplay-policy=no-user-gesture-required'])
            page=browser.new_page();page.goto(f'http://127.0.0.1:{server.server_port}/'); assert page.evaluate('crossOriginIsolated')
            config=dict(model=args.model,rate=args.rate,seconds=args.seconds,lead=args.lead,preroll=args.preroll,qualifyOnly=args.qualify_only)
            if args.trace_graph:
                trace=browser.new_browser_cdp_session();events=[];complete=[]
                wanted={'va-replay-begin','va-replay-end','RealtimeAudioDestinationHandler::Render','thread_name'}
                trace.on('Tracing.dataCollected',lambda batch:events.extend(e for e in batch['value'] if e['name'] in wanted))
                trace.on('Tracing.tracingComplete',lambda _:complete.append(True))
                trace.send('Tracing.start',{'categories':'webaudio,blink.user_timing','options':'record-as-much-as-possible'})
            result=page.evaluate("async options=>(await import('/run.js')).run(options)",config)
            if args.trace_graph:
                trace.send('Tracing.end')
                while not complete:page.wait_for_timeout(30)
                timing={e['name']:e['ts'] for e in events if e['name'].startswith('va-replay-')}
                threads={(e['pid'],e['tid']) for e in events if e['name']=='thread_name' and e['args'].get('name')=='Realtime AudioWorklet thread'}
                callbacks=[e for e in events if e['name']=='RealtimeAudioDestinationHandler::Render' and e['ph']=='X' and
                           (e['pid'],e['tid']) in threads and timing['va-replay-begin']<=e['ts']<=timing['va-replay-end']]
                durations=sorted(e['dur'] for e in callbacks)
                quanta=sorted(set(e['args']['frames'] for e in callbacks))
                if not durations or quanta!=[128]:raise RuntimeError('Expected marked realtime AudioWorklet graph render spans with 128-frame quanta')
                budget=128/args.rate*1e6
                p99=durations[math.ceil(.99*len(durations))-1]
                result['graphTrace']={'event':'RealtimeAudioDestinationHandler::Render','thread':'Realtime AudioWorklet thread',
                    'includes':'playback processor, capture processor and Web Audio graph','callbacks':len(durations),
                    'quantumFrames':128,'quantumBudgetUs':budget,'medianUs':durations[len(durations)//2],
                    'p99Us':p99,'p99QuantumFraction':p99/budget,'maxUs':durations[-1],
                    'aboveHalfQuantum':sum(value>budget*.5 for value in durations),'aboveQuantum':sum(value>budget for value in durations)}
            browser.close()
            result.update(chromium=browser.version,distHashes=hashes,firmwareSha256=hashlib.sha256(routes['/fixture'][1]).hexdigest(),headless=True)
        finally:server.shutdown();thread.join()
    output=json.dumps(result,indent=2)+'\n'
    if args.output:args.output.write_text(output)
    else:print(output,end='')
    assert result['invalidBatchRejected'] and result['afterCloseRejected'] and not result['workerFailure'], result
    if not args.qualify_only:
        pcm=result['pcm']
        assert pcm['firstDifference']==-1 and pcm['livePeak']>0.001 and pcm['matchedThroughFirstRelease'],pcm
        assert pcm['insertedZeros']<=result['final']['underrunFrames'],pcm
        assert result['partition']['firstDifference']==-1, result['partition']
        assert pcm['identicalUntilFirstOff'] and pcm['heldVsReleasedPeakDifference']>0.001,pcm

if __name__=='__main__':main()
