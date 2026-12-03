"""Exercise the built demo with Playwright. Optional firmware runs the live and offline instruments."""
import argparse
from array import array
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

# VERIFIED: test-side tap; it records the last 4 s of whatever reaches an AudioContext destination (what the user hears), with
# the YIN estimator of the package's pitch check.
TAP = (Path(__file__).resolve().parents[1] / 'tests/e2e/yin.mjs').read_text().replace('export ', '') + '''
(() => {
  const connect = AudioNode.prototype.connect, tapped = new WeakSet();
  globalThis.__tap = { rate: 0, buffer: new Float32Array(0), at: 0 };
  AudioNode.prototype.connect = function (target, ...rest) {
    if (target instanceof AudioDestinationNode && !tapped.has(this)) {
      tapped.add(this);
      const tap = this.context.createScriptProcessor(4096, 1, 1), size = this.context.sampleRate * 4;
      Object.assign(globalThis.__tap, { rate: this.context.sampleRate, buffer: new Float32Array(size), at: 0 });
      tap.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0), t = globalThis.__tap; for (const v of x) t.buffer[t.at++ % size] = v; };
      connect.call(this, tap); connect.call(tap, target);
    }
    return connect.call(this, target, ...rest);
  };
  globalThis.__pitch = seconds => {
    const t = globalThis.__tap, n = Math.round(seconds * t.rate), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = t.buffer[(t.at - n + i + t.buffer.length * 4) % t.buffer.length];
    let peak = 0, power = 0; for (const v of x) { peak = Math.max(peak, Math.abs(v)); power += v * v; }
    return { rate: t.rate, ...yin(x, t.rate), peak, rms: Math.sqrt(power / n) };
  };
})();
'''


def baseline(page):
    assert page.evaluate('crossOriginIsolated')
    assert page.locator('#keys .white').count() == 15
    assert page.locator('#keys .black').count() == 10
    assert page.locator('#steps .step').count() == 32
    assert page.locator('#power').is_disabled()
    page.get_by_role('button', name='Octave up').click()
    assert 'C5' in page.locator('#octave-range').inner_text()
    page.keyboard.press('z')
    assert 'C4' in page.locator('#octave-range').inner_text()
    page.locator('#model').select_option('virus-b')
    assert 'Osirus' in page.locator('#model-info').inner_text()
    page.locator('#firmware').set_input_files({
        'name': 'bad.bin', 'mimeType': 'application/octet-stream', 'buffer': b'invalid',
    })
    page.wait_for_selector('#status-led[data-state=error]')
    assert page.locator('#power').is_disabled()
    page.set_viewport_size({'width': 375, 'height': 812})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.locator('.key-window').evaluate('el => el.scrollWidth > el.clientWidth')
    page.set_viewport_size({'width': 1360, 'height': 1000})


def instrument(page, firmware, directory, timing, expected):
    page.locator('#firmware').set_input_files(firmware)
    page.wait_for_selector('#power:enabled')
    model = page.locator('#model').input_value()
    lookahead = int(page.locator('#lookahead').input_value())
    page.locator('details.telemetry').evaluate('el => el.open=true')
    if model=='jp8000':
        page.locator('#jp-timing').select_option(timing)
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=200000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    assert page.locator('details.telemetry').get_attribute('open') is not None
    page.locator('#program-up').click()
    assert page.locator('#patch-number').inner_text() == '002'
    page.locator('#program-down').click()
    page.locator('#modulation').focus()
    page.keyboard.press('ArrowRight')
    assert page.locator('#mod-value').inner_text() == '001'
    page.locator('#gain').focus()
    page.keyboard.press('ArrowLeft')
    assert page.locator('#gain-value').inner_text() == '−7'
    page.locator('#velocity').focus()
    page.keyboard.press('ArrowUp')
    assert page.locator('#velocity-value').inner_text() == '097'
    key = page.locator('#note-60')
    key.focus()
    page.keyboard.down('a')
    assert key.get_attribute('aria-pressed') == 'true'
    expect(page.locator('#level')).not_to_have_text('−∞ dBFS', timeout=30000)
    page.wait_for_timeout(1500)
    live = page.evaluate('__pitch(0.5)')
    page.keyboard.up('a')
    if model in expected:
        # The same note through the package offline at 48 kHz: the live chain must keep its pitch and, after the
        # demo's -7 dB master gain, its level.
        f0, rms = expected[model]
        live['cents'] = 1200 * math.log2(live['f0'] / f0)
        live['levelDb'] = 20 * math.log10(live['rms']) - (rms - 7)
        assert abs(live['cents']) <= 15 and live['aperiodicity'] < 0.2, live
        assert live['peak'] < 1 and abs(live['levelDb']) <= 3, live
    assert key.get_attribute('aria-pressed') == 'false'
    key.hover()
    page.mouse.down()
    assert key.get_attribute('aria-pressed') == 'true'
    page.mouse.up()
    assert key.get_attribute('aria-pressed') == 'false'
    page.locator('#phrase-play').click()
    page.wait_for_selector('#steps [data-current]')
    expect(page.locator('#phrase-status')).to_have_text('Phrase complete.', timeout=120000)
    page.locator('#phrase-play').click()
    page.locator('#panic').click()
    assert 'Play phrase' in page.locator('#phrase-play').inner_text()
    metric = 'JIT frames' if model == 'jp8000' else 'JIT guest instructions'
    metrics = page.locator('#metrics').evaluate(
        "el => Object.fromEntries([...el.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent === '—' ? null : Number(dt.nextElementSibling.textContent)]))"
    )
    assert metrics[metric] > 0
    if model=='jp8000':
        assert metrics['Desktop timing enabled'] == int(timing=='desktop-jit')
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    with page.expect_download(timeout=600000) as download_info:
        page.locator('#export').click()
    filename = Path(directory) / (model + '.wav')
    download_info.value.save_as(filename)
    with wave.open(str(filename)) as wav:
        assert wav.getframerate() == 48000 and wav.getnchannels() == 2 and wav.getsampwidth() == 2
        samples = array('h', wav.readframes(wav.getnframes()))
        if sys.byteorder != 'little':
            samples.byteswap()
        peak = max(abs(n) for n in samples)
        assert peak > 0
        return {'model': model, 'livePitch': live, 'lookaheadFrames': lookahead, 'liveStats': metrics, 'wavFrames': wav.getnframes(), 'wavPcm16Peak': peak,
                'wavRate': wav.getframerate(), 'wavChannels': wav.getnchannels(),
                'wavSha256': hashlib.sha256(filename.read_bytes()).hexdigest()}


def rack(page, firmware):
    """Load every image, power an 8-module rack and hold a note: all modules play from their own workers."""
    for image in firmware:
        page.locator('#firmware').set_input_files(image)
        page.wait_for_selector('#power:enabled')
    page.locator('details.telemetry').evaluate('el => el.open=true')
    page.locator('#rack').select_option('8')
    info = page.locator('#rack-info').inner_text()
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=300000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    read = lambda: page.locator('#metrics').evaluate(
        "el => Object.fromEntries([...el.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent === '—' ? null : Number(dt.nextElementSibling.textContent)]))")
    page.locator('#note-60').focus()
    page.keyboard.down('a')
    expect(page.locator('#level')).not_to_have_text('−∞ dBFS', timeout=30000)
    page.wait_for_timeout(1000)
    before = read()
    loads = []
    for _ in range(6):
        page.wait_for_timeout(600)
        loads.append(read()['Rack render load (cores)'])
    after = read()
    sound = page.evaluate('__pitch(0.5)')
    page.keyboard.up('a')
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    result = {'rackInfo': info, 'modules': after['Rack modules'], 'renderLoadCores': loads,
              'underrunsWhileHeld': after['Rack underruns'] - before['Rack underruns'], 'peak': sound['peak'], 'rms': sound['rms']}
    assert result['modules'] == 8 and result['underrunsWhileHeld'] == 0 and 0 < sound['peak'] < 1, result
    # More than one core's worth of render time per wall second is only possible on several threads at once.
    assert max(loads) > 1, result
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--chromium', help='Chromium executable path')
    parser.add_argument('--timing', choices=['jit','desktop-jit'], default='jit')
    parser.add_argument('--firmware', action='append', type=Path, default=[], help='Local ZIP or raw flash')
    parser.add_argument('--expect', action='append', default=[], help='MODEL=F0,RMS_DBFS of C4 on program 1, from tests/e2e/pitch.mjs')
    args = parser.parse_args()
    proc = subprocess.Popen(['node', 'scripts/serve.mjs', '--port', '0'], cwd=args.repo, text=True, stdout=subprocess.PIPE)
    try:
        url = next((f[4:] for f in proc.stdout.readline().split() if f.startswith('url=')), '')
        if not url.startswith('http://127.0.0.1:'):
            raise RuntimeError('Demo server failed to start')
        with sync_playwright() as pw, tempfile.TemporaryDirectory() as directory:
            browser = pw.chromium.launch(executable_path=args.chromium)
            errors = []
            page = browser.new_page(viewport={'width': 1360, 'height': 1000})
            page.add_init_script(TAP)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(url)
            page.wait_for_selector('#note-60', state='attached')
            baseline(page)
            runs = []
            expected = {m: tuple(map(float, v.split(','))) for m, v in (e.split('=') for e in args.expect)}
            for firmware in args.firmware:
                page.reload()
                page.wait_for_selector('#note-60', state='attached')
                runs.append(instrument(page, firmware, directory, args.timing, expected))
            racked = None
            if len(args.firmware) > 1:
                page.reload()
                page.wait_for_selector('#note-60', state='attached')
                racked = rack(page, args.firmware)
            assert not errors, errors
            print(json.dumps({'chromium': browser.version, 'baselinePassed': True, 'instrumentRuns': runs, 'rack': racked}))
            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)


if __name__ == '__main__':
    main()
