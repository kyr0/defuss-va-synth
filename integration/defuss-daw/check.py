"""Verify the assembled 0.2.2 studio, portable project workflow, FluidSynth drums and stereo stems."""
import argparse
from array import array
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from playwright.sync_api import sync_playwright, expect


def inspect_wav(path, bars):
    with wave.open(str(path)) as f:
        rate, frames = f.getframerate(), f.getnframes()
        assert f.getnchannels() == 2 and f.getsampwidth() == 2
        samples = array('h', f.readframes(frames))
        if sys.byteorder != 'little':
            samples.byteswap()
        cutoff = round(bars*4*60/136*rate)
        peaks = [max(abs(x) for x in samples[i::2]) for i in [0,1]]
        tail = max(abs(x) for x in samples[2*cutoff:])
        assert min(peaks)>0 and tail>0 and frames-cutoff >= 2.25*rate-1
        return {'sampleRate':rate,'frames':frames,'stereoPeaksPCM16':peaks,'tailFrames':frames-cutoff,
                'tailPeakPCM16':tail,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}


def load(page,path):
    page.locator('#import-file').set_input_files(path)
    name = json.loads(path.read_text())['name']
    page.wait_for_function('name => defussDAW.snapshot().name===name',arg=name)
    page.locator('[data-tab=note]').click()
    page.locator('.ng-note[data-id=l0]').first.click()
    page.locator('#va-firmware').wait_for(state='attached')


def link(page,firmware):
    page.locator('#va-firmware').set_input_files(firmware)
    page.wait_for_function("DAW.VA.has('jp8000')")


def download(page,selector,path):
    with page.expect_download(timeout=240000) as event:
        page.locator(selector).click()
    event.value.save_as(path)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--daw',required=True,type=Path,help='Patched and built DAW checkout')
    parser.add_argument('--jp-bin',required=True,type=Path,help='Private raw JP flash, used in memory')
    parser.add_argument('--chromium',help='Chromium executable path')
    parser.add_argument('--artifacts',type=Path,help='Save the authored example mix, lead stem, and exported track here')
    args=parser.parse_args()
    example=Path(__file__).resolve().parent/'examples/lumen-relay-v1.daw.json'
    server=subprocess.Popen(['node','serve.mjs'],cwd=args.daw,stdout=subprocess.PIPE,text=True,env={**os.environ,'PORT':'0'})
    try:
        url=re.search(r'http://\S+',server.stdout.readline()).group()
        with sync_playwright() as pw,tempfile.TemporaryDirectory() as temp:
            tmp=Path(temp)
            browser=pw.chromium.launch(executable_path=args.chromium,args=['--autoplay-policy=no-user-gesture-required'])
            page=browser.new_page(viewport={'width':1500,'height':920},accept_downloads=True)
            errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
            page.goto(url);page.wait_for_function('window.defussDAW?.ready');page.evaluate('defussDAW.ready')
            assert page.evaluate('crossOriginIsolated && DAW.track("Kick").engine==="fluidsynth" && DAW.track("Lead").engine==="fluidsynth"')
            load(page,example)
            assert not page.evaluate("DAW.VA.has('jp8000')")
            page.locator('#va-firmware').set_input_files({'name':'wrong.bin','mimeType':'application/octet-stream','buffer':bytes(524288)})
            page.wait_for_function("defussDAW.diagnostics().lastError.includes('SHA-256')")
            assert not page.evaluate("DAW.VA.has('jp8000')")
            link(page,args.jp_bin)
            page.locator('#va-program').fill('0');page.locator('#va-program').dispatch_event('change')
            portable=tmp/'lumen-lead.daw.json'
            download(page,'#va-save-track',portable)
            exported=json.loads(portable.read_text())
            assert len(exported['tracks'])==1 and exported['tracks'][0]['va']['automation'] and len(portable.read_bytes())<20000
            assert 'sample' not in exported['tracks'][0] and 'firmware' not in exported['tracks'][0]['va']
            assert page.evaluate('p => DAW.isProject(p)',exported)
            wrong=json.loads(portable.read_text()); wrong['tracks'][0]['va']['firmwareSha256']='00'*32
            assert not page.evaluate('p => DAW.isProject(p)',wrong)
            wrong=json.loads(portable.read_text()); wrong['tracks'][0]['va']['firmware']=[1,2,3]
            assert not page.evaluate('p => DAW.isProject(p)',wrong)
            full=tmp/'full-stem.wav'; download(page,'#va-freeze',full)
            before=inspect_wav(full,2)
            page.locator('#play').click()
            expect(page.locator('#play')).to_have_attribute('aria-pressed','true',timeout=120000)
            page.wait_for_function('defussDAW.diagnostics().position>0',timeout=30000)
            page.locator('#stop').click()
            page.locator('#export-menu').evaluate('el => el.open=true')
            mix=tmp/'full-mix.wav'; download(page,'#export',mix)
            mixed=inspect_wav(mix,2)
            assert mixed['sha256']!=before['sha256']
            if args.artifacts:
                args.artifacts.mkdir(parents=True,exist_ok=True)
                for source,name in [(full,'lumen-lead-v1.wav'),(mix,'lumen-relay-v1-136bpm.wav'),(portable,'lumen-lead-v1.daw.json')]:
                    shutil.copyfile(source,args.artifacts/name)
            # Exercise the actual DAW mixer branch with the original packaged FluidSynth bank.
            drums=page.evaluate("""async () => {
                const p=defussDAW.snapshot(),t=p.tracks.find(t=>t.role==='Kick');
                const b=await DAW.renderAudio(p,t.id,44100);
                let peak=0; for(const sample of b.getChannelData(0)) peak=Math.max(peak,Math.abs(sample));
                return {engine:t.engine,peak};
            }""")
            assert drums['engine']=='fluidsynth' and drums['peak']>0
            # A new document must require a relink. A permanent browser store must never retain the firmware.
            page.reload();page.wait_for_function('window.defussDAW?.ready');page.evaluate('defussDAW.ready')
            load(page,portable)
            assert not page.evaluate("DAW.VA.has('jp8000')")
            link(page,args.jp_bin)
            reopened=tmp/'reopened.wav';download(page,'#va-freeze',reopened)
            after=inspect_wav(reopened,2)
            assert before==after,(before,after)
            changed=page.evaluate("""async () => {
                const p=defussDAW.snapshot(),t=p.tracks[0];t.va.automation=[{step:0,cc:74,value:10}];
                const wav=DAW.wav(await DAW.renderAudio(p,t.id));
                return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',wav)),b=>b.toString(16).padStart(2,'0')).join('');
            }""")
            assert changed!=before['sha256']
            # Audition via the same AudioGraph.play branch used by the inspector's note preview.
            preview=page.evaluate("""async () => {
                const p=defussDAW.snapshot(),t=p.tracks[0],n=t.notes[0],ctx=new AudioContext(),g=new DAW.AudioGraph(ctx,p);
                try {
                  await ctx.resume(); await g.load();
                  const monitor=ctx.createAnalyser(),block=new Float32Array(512);
                  monitor.fftSize=512;g.master.connect(monitor);
                  g.play(t,n,ctx.currentTime+.03,.8);await g.flushVA();
                  let peak=0;
                  for(let i=0;i<80&&peak<.0001;i++){await new Promise(r=>setTimeout(r,40));monitor.getFloatTimeDomainData(block);for(const x of block)peak=Math.max(peak,Math.abs(x));}
                  return peak;
                } finally {g.stop();await ctx.close();}
            }""")
            assert preview>0 and not errors,(preview,errors)
            print(json.dumps({'version':'0.2.2','chromium':browser.version,'originalBpm':136,'stem':before,'mix':mixed,'scheduledPlayback':True,'alternateCutoffSha256':changed,
                'portableTrackBytes':portable.stat().st_size,'reopenSampleExact':True,'firmwareRelinkChecked':True,
                'livePreviewPeak':preview,'defaultDrum':drums,'pageErrors':errors},indent=2))
    finally:
        server.terminate();server.wait(timeout=10)


if __name__=='__main__':main()
