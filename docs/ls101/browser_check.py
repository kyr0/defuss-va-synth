"""Exercise the published LS-101 panel, the audio worklet, MIDI input routing and WAV export."""
import argparse
import json
from pathlib import Path
import struct
import subprocess
import sys
import wave
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / 'demo'))
from browser_check import TAP, MIDI


def check(page, url, out):
    page.goto(url)
    assert page.evaluate('crossOriginIsolated')
    expect(page.locator('.jp-key')).to_have_count(32)
    assert page.locator('.jp-key').first.get_attribute('data-note') == '53'
    assert page.locator('[id^="p-"]').count() == 30
    expect(page.locator('#instrument-name')).to_have_text('LS-101')
    assert [v.upper() for v in page.locator('.ls-module h2').all_text_contents()] == ['TUNE','MODULATOR','VCO','SOURCE MIXER','VCF','VCA','ENV']
    assert page.locator('.jp-knob .knob-dial').count() == 5
    page.locator('.ls-shell').screenshot(path=str(out/'ls101-face.png'))
    # The render worker replays a bare take with the public site's asset directory.
    replay = page.evaluate('''() => new Promise((resolve, reject) => {
      const worker = new Worker(new URL('render-worker.js', document.baseURI), {type:'module'});
      worker.onerror = e => { worker.terminate(); reject(Error(e.message)); };
      worker.onmessage = ({data}) => {
        if (data.error) { worker.terminate(); reject(Error(data.error)); }
        if (data.wav) {
          const pcm = new Int16Array(data.wav, 44);
          worker.terminate();
          resolve({frames:pcm.length / 2, peak:pcm.reduce((m, x) => Math.max(m, Math.abs(x)), 0)});
        }
      };
      worker.postMessage({take:{rate:48000,start:0,end:4800,seconds:.1,events:[[0,[144,69,100]]]},
        sampleRate:48000,tail:0,assetBase:new URL('lib/', document.baseURI).href});
    })''')
    assert replay['frames'] == 4800 and replay['peak'] > 100, replay
    initial=page.locator('#p-cutoff').input_value()
    page.locator('#p-cutoff').focus()
    page.keyboard.press('ArrowUp')
    assert page.locator('#p-cutoff').input_value() != initial
    page.locator('.ls-pwm .ls-choices button').first.click()
    expect(page.locator('#p-pwm')).to_have_value('0')
    # A knob turns as on the other sites: its range over 120 px of travel (docs/jl8000/src/controls.tsx), so 30 px
    # sideways adds a quarter. The page used to write each value back into the knob in the hand, which restarted the
    # drag: 60 px gave 5 steps.
    tune = page.locator('#p-tune'); start = int(tune.input_value()); dial = page.locator('.ls-tune .knob-dial').bounding_box()
    page.mouse.move(dial['x'] + dial['width'] / 2, dial['y'] + dial['height'] / 2)
    page.mouse.down(); page.mouse.move(dial['x'] + dial['width'] / 2 + 30, dial['y'] + dial['height'] / 2, steps=8); page.mouse.up()
    knob_drag = int(tune.input_value()) - start
    assert abs(knob_drag - 32) <= 2, knob_drag
    # The PATCH selector sits on the line between SOURCE MIXER and VCF, level with the "defuss" lettering.
    place = page.evaluate('''() => { const r = s => document.querySelector(s).getBoundingClientRect();
      const p = r('.ls-patch'), m = r('.ls-module-mixer'), d = r('.ls-signature span'), sel = r('#patch');
      return {x: (p.left + p.right) / 2 - m.right, y: (sel.top + sel.bottom) / 2 - (d.top + d.bottom) / 2}; }''')
    assert abs(place['x']) <= 1 and abs(place['y']) <= 4, place
    # It stays clear of the LEGATO / REST keys and the logo down to the narrowest panel that keeps one rail (it touched
    # the keys at a 900 px window before its minimum width came down).
    page.set_viewport_size({'width': 900, 'height': 960})
    clear = page.evaluate('''() => { const b = s => document.querySelector(s).getBoundingClientRect(), p = b('.ls-patch');
      return [p.left - [...document.querySelectorAll('.ls-keygroup')].at(-1).getBoundingClientRect().right, b('.ls-signature').left - p.right]; }''')
    assert min(clear) >= 0, clear
    page.set_viewport_size({'width': 1360, 'height': 960})
    factory = page.locator('#patch optgroup option').count()
    assert factory == 47, factory
    # The arrows step through the list and wrap around: from the first patch back to the last.
    first = page.locator('#patch option:not([disabled])').first.get_attribute('value')
    last = page.locator('#patch option:not([disabled])').last.get_attribute('value')
    page.select_option('#patch', first)
    page.click('#patch-next')
    second = page.locator('#patch').input_value()
    assert second not in (first, last), second
    page.click('#patch-prev')
    expect(page.locator('#patch')).to_have_value(first)
    page.click('#patch-prev')
    expect(page.locator('#patch')).to_have_value(last)
    page.select_option('#patch', 'Sub foundation')
    page.locator('#bassline-demo').evaluate('async a => { await a.play(); a.pause(); }')
    assert 15 < page.locator('#bassline-demo').evaluate('a=>a.duration') < 16
    page.click('#power')
    expect(page.locator('#status')).to_contain_text('Audio on')
    page.wait_for_function('globalThis.__midiAsked === 1')
    page.keyboard.down('a')
    page.wait_for_timeout(650)
    sound = page.evaluate('globalThis.__pitch(0.25)')
    page.keyboard.up('a')
    assert sound['peak'] > 0.02, sound

    # Physical panel entry and clocked playback, independent of the animation timer.
    # VERIFIED: a key the controller still sees held when LOAD starts becomes the first step (probe 2026-12-11: it left a
    # 1-step sequence). The gate output closes once the controller has scanned the release, so wait for it before LOAD.
    expect(page.locator('#voice-status')).to_have_text('Gate closed')
    page.click('#load')
    expect(page.locator('#load')).to_have_attribute('aria-pressed', 'true')
    # Hold the physical note until the running controller acknowledges its scan.
    # A synthetic down/up within one frame can miss a matrix scan on a loaded host.
    status = page.locator('#sequence-status')
    page.keyboard.down('a')
    expect(status).to_have_text('Load · 1 / 100')
    page.keyboard.up('a')
    page.click('#tie')
    expect(status).to_have_text('Load · 2 / 100')
    page.click('#rest')
    expect(status).to_have_text('Load · 3 / 100')
    page.click('#legato')
    page.keyboard.down('d')
    expect(status).to_have_text('Load · 4 / 100')
    page.keyboard.up('d')
    page.click('#load')
    page.click('#play')
    expect(page.locator('#sequence-status')).to_contain_text('Step')
    page.click('#play')
    page.click('#updown')
    expect(page.locator('#updown')).to_have_attribute('aria-pressed', 'true')
    page.click('#hold')
    page.keyboard.down('a')
    page.keyboard.down('d')
    page.keyboard.up('d')
    page.keyboard.up('a')
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'true')
    page.click('#hold')
    page.click('#updown')
    page.click('#transpose-key')
    page.evaluate('globalThis.__midiSend([0x90,67,100])')
    expect(page.locator('#transpose-status')).to_have_text('Transpose 7 st')
    page.evaluate('globalThis.__midiSend([0x80,67,0])')
    expect(page.locator('#voice-status')).to_have_text('Gate closed')
    # Legato is the HOLD contact held while loading: ending entry with it pending leaves HOLD off. Load clears HOLD, so
    # each Hold click toggles the device's own state.
    page.click('#load')
    page.click('#legato')
    page.click('#load')
    expect(page.locator('#load')).to_have_attribute('aria-pressed', 'false')
    expect(page.locator('#legato')).to_have_attribute('aria-pressed', 'false')
    page.wait_for_timeout(300)
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'false')
    page.click('#hold')
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'true')
    page.click('#load')
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'false')
    page.click('#load')
    page.wait_for_timeout(300)
    page.click('#hold')
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'true')
    page.click('#hold')
    expect(page.locator('#hold')).to_have_attribute('aria-pressed', 'false')

    # The hardware CC and panel are one patch. Store, export, delete, import, recall and persist it.
    page.select_option('#patch', 'Hollow reed')
    page.evaluate('globalThis.__midiSend([0xb0,74,89])')
    expect(page.locator('#p-cutoff')).to_have_value('89')
    page.click('a[href="#/presets"]')
    page.fill('#preset-name','Pulse study')
    page.click('#preset-store')
    expect(page.locator('#preset-list input')).to_have_value('Pulse study')
    with page.expect_download() as job:
        page.click('#preset-export-all')
    bank = out / 'ls101-test-bank.json'
    job.value.save_as(bank)
    assert json.loads(bank.read_text())['presets'][0]['patch']['cutoff'] == 89
    page.click('[data-action="delete"]')
    page.set_input_files('#preset-import', str(bank))
    page.select_option('#patch','Sub foundation')
    page.click('[data-action="load"]')
    expect(page.locator('#p-cutoff')).to_have_value('89')

    page.click('a[href="#/setup"]')
    page.select_option('#clock-source','1')
    page.click('#play')
    expect(page.locator('#sequence-status')).to_have_text('Step 0 / 4')
    page.click('#clock-pulse')
    expect(page.locator('#sequence-status')).to_have_text('Step 1 / 4')
    page.click('#play')
    page.check('#cv-connected')
    page.select_option('#gate-input','1')
    expect(page.locator('#voice-status')).to_have_text('Gate open')
    page.select_option('#gate-input','2')
    page.uncheck('#cv-connected')
    page.select_option('#midi-input','off')
    page.evaluate('globalThis.__midiSend([0xb0,74,10])')
    expect(page.locator('#p-cutoff')).to_have_value('89')
    page.select_option('#midi-input','')

    # SAVE stores the panel under a name and selects it; moving a control makes it "Edited patch"; DELETE asks, then
    # removes the user patch. Factory patches move the whole panel.
    page.select_option('#patch', 'Acid squelch')
    expect(page.locator('#p-resonance')).to_have_value('110')
    page.click('#patch-save')
    page.fill('#patch-name', 'Rail test')
    page.click('#patch-confirm')
    expect(page.locator('#patch option:checked')).to_have_text('Rail test')
    expect(page.locator('#patch-delete')).to_be_enabled()
    page.locator('#p-cutoff').focus()
    page.keyboard.press('ArrowUp')
    expect(page.locator('#patch')).to_have_value('')
    page.select_option('#patch', label='Rail test')
    expect(page.locator('#p-cutoff')).to_have_value('45')
    page.click('#patch-delete')
    expect(page.locator('#patch-dialog-title')).to_have_text('Delete “Rail test”?')
    page.click('#patch-confirm')
    expect(page.locator('#patch option', has_text='Rail test')).to_have_count(0)
    expect(page.locator('#patch-delete')).to_be_disabled()
    page.select_option('#patch', 'Sub foundation')

    page.click('a[href="#/render"]')
    page.click('#record')
    expect(page.locator('#record')).to_have_attribute('aria-pressed','true')
    page.keyboard.down('a')
    page.wait_for_timeout(300)
    page.keyboard.up('a')
    page.keyboard.down('d')
    page.wait_for_timeout(300)
    page.keyboard.up('d')
    page.click('#record')
    expect(page.locator('#take-info')).to_contain_text('Take:')
    page.select_option('#sample-rate','44100')
    page.fill('#tail','1')
    page.locator('#tail').dispatch_event('change')
    page.click('#render-wav')
    expect(page.locator('#render-result')).to_be_visible(timeout=30000)
    with page.expect_download() as job:
        page.click('#render-download')
    path = out / 'ls101-take.wav'
    job.value.save_as(path)
    with wave.open(str(path)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (44100,2,2)
        frames = w.getnframes()
        assert 44100 < frames < 441000
        peak = max(abs(x[0]) for x in struct.iter_unpack('<h',w.readframes(frames))) / 32768
        assert peak > .02, peak
    page.click('a[href="#/guide"]')
    expect(page.locator('[data-view="guide"]')).to_be_visible()
    page.goto(url+'#/missing')
    expect(page.locator('[data-view="missing"]')).to_be_visible()
    page.click('a[href="#/"]')
    page.screenshot(path=str(out/'ls101-panel.png'), full_page=True)
    page.set_viewport_size({'width':390,'height':844})
    page.locator('.ls-shell').screenshot(path=str(out/'ls101-face-mobile.png'))
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'mobile horizontal overflow'
    page.click('#power')
    expect(page.locator('#status')).to_have_text('Audio off')
    page.reload()
    page.click('a[href="#/presets"]')
    expect(page.locator('#preset-list input')).to_have_value('Pulse study')
    return {'controls':30,'keys':32,'factoryPatches':factory,'knobDrag':knob_drag,'patchPlace':place,'sequenceSteps':4,'workerTake':replay,'live':sound,'wav':{'frames':frames,'rate':44100,'peak':peak}}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium')
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    with subprocess.Popen(['node','scripts/serve.mjs','--port','0'],cwd=root,text=True,stdout=subprocess.PIPE) as server:
        try:
            url=next(s[4:] for s in server.stdout.readline().split() if s.startswith('url=')).replace('/demo/','/docs/ls101/')
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=args.chromium)
                page=browser.new_page(viewport={'width':1360,'height':960},accept_downloads=True)
                page.add_init_script(TAP)
                page.add_init_script(MIDI)
                errors=[]
                page.on('pageerror',lambda e: errors.append(str(e)))
                page.goto(url + '#/guide')
                expect(page.locator('[data-view="guide"]')).to_be_visible()
                result=check(page,url,args.out)
                assert not errors,errors
                result['chromium']=browser.version
                (args.out/'ls101-site.json').write_text(json.dumps(result,indent=2)+'\n')
                print(json.dumps(result))
                browser.close()
        finally:
            server.terminate()

if __name__=='__main__':
    main()
