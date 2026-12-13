"""Exercise the built demo with Playwright. Optional firmware runs the live and offline instruments."""
import argparse
from array import array
import hashlib
import json
import re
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
# Test-side stand-in for a MIDI keyboard: headless Chromium has no MIDI ports. The page asks for access through the
# real Web MIDI API shape; the test sends raw bytes into the input's onmidimessage.
MIDI = '''
(() => {
  const input = { id: 'test-in', name: 'Test keyboard', state: 'connected', type: 'input', onmidimessage: null };
  const access = { inputs: new Map([['test-in', input]]), outputs: new Map(), onstatechange: null, sysexEnabled: false };
  globalThis.__midiAsked = 0;
  navigator.requestMIDIAccess = async () => { globalThis.__midiAsked++; return access; };
  globalThis.__midiSend = bytes => input.onmidimessage?.({ data: Uint8Array.from(bytes) });
})();
'''


def program(page, suffix=''):
    """The program dropdown's chosen entry, e.g. "001 Spit'n Slide Bs"."""
    return page.locator(f'#program{suffix} option:checked').inner_text()


def baseline(page):
    assert page.evaluate('crossOriginIsolated')
    assert page.locator('#keys .white').count() == 15
    assert page.locator('#keys .black').count() == 10
    assert page.locator('#steps .step').count() == 32
    # Split is the default mode: bass steps show and the keyboard starts an octave below the split point.
    assert page.locator('#mode-split').is_checked() and page.locator('#mode-split').is_enabled()
    assert page.locator('#bass-steps .step').count() == 32 and page.locator('#bass-steps').is_visible()
    assert page.locator('#octave-range').inner_text() == 'C3 – C5'
    assert page.locator('.knob input[type=range]').count() == 6
    # The bundled free firmware loads at page start: the JL8000 plays without a file, its 128 programs listed.
    page.wait_for_selector('#power:enabled')
    assert page.locator('#firmware-source').input_value() == 'Free firmware (bundled)'
    assert page.locator('#program option').count() == 128 and page.locator('#program').is_enabled()
    assert page.locator('#browse').inner_text().strip().endswith('Load .bin')
    assert page.locator('#firmware').get_attribute('accept') == '.bin'
    # Its best-of: two demo songs and the patterns, by category; Play waits for audio.
    assert page.locator('#best-of').is_visible()
    assert page.locator('#best-of-take optgroup').first.get_attribute('label') == 'Demo songs'
    assert page.locator('#best-of-take option').count() == 47
    assert page.locator('#best-of-play').is_disabled()
    assert page.locator('#song option').count() == 5 and page.locator('#song').input_value() == 'night-transit'
    assert page.locator('#song-info').inner_text() == 'Synthwave · F minor'
    assert page.locator('.envelope[aria-disabled=true]').count() == 2
    assert page.locator('#midi-channel option').count() == 17
    page.get_by_role('button', name='Octave up').click()
    assert page.locator('#octave-range').inner_text() == 'C4 – C6'
    page.keyboard.press('z')
    assert page.locator('#octave-range').inner_text() == 'C3 – C5'
    page.locator('#model').select_option('virus-b')
    assert 'Osirus' in page.locator('#model-info').inner_text()
    # The Virus B boots its own bundled free image, whose presets the phrase chooses in split mode (demo/score.ts
    # 'virus-b-free'); the best-of belongs to the JL8000.
    assert page.locator('#firmware-source').input_value() == 'Free firmware (bundled)'
    assert page.locator('#power').is_enabled() and page.locator('#best-of').is_hidden()
    assert (program(page), program(page, '-2')) == ('100 BS SawUni', '024 PD SoftSaw')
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
    # One instrument on the whole keyboard: the pitch and level references are single-mode measurements.
    page.locator('#mode-single').check()
    assert page.locator('#bass-steps').is_hidden() and page.locator('#octave-range').inner_text() == 'C4 – C6'
    page.locator('#firmware').set_input_files(firmware)
    page.wait_for_selector('#power:enabled')
    model = page.locator('#model').input_value()
    lookahead = int(page.locator('#lookahead').input_value())
    page.locator('details.telemetry').evaluate('el => el.open=true')
    if model=='jp8000':
        page.locator('#jp-timing').select_option(timing)
    # The program dropdown lists the image's 128 names and works before power-on; power-on sends the chosen program.
    # Loading the image selects the phrase's lead preset (demo/score.ts songs).
    assert page.locator('#program option').count() == 128 and page.locator('#program').is_enabled()
    assert program(page) == {'jp8000': "030 Bread'n Butter", 'virus-b': '003 CalliopeJS'}[model]
    page.locator('#program').select_option('3')
    assert program(page) == '003 ' + {'jp8000': 'Wall Bob', 'virus-b': 'CalliopeJS'}[model]
    page.locator('#program-down').click()
    page.locator('#program-down').click()
    assert page.locator('#program').input_value() == '1' and page.locator('#program-down').is_disabled()
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=200000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    assert page.locator('#connection-title').inner_text() == 'Instrument ready'
    assert page.locator('details.telemetry').get_attribute('open') is not None
    # VERIFIED (offline renders): program change 0 selects the first entry of each image's program table.
    assert program(page) == '001 ' + {'jp8000': "Spit'n Slide Bs", 'virus-b': 'Taurus JS'}[model]
    page.locator('#program-up').click()
    assert page.locator('#program').input_value() == '2'
    page.locator('#program-down').click()
    page.locator('#modulation').focus()
    page.keyboard.press('ArrowRight')
    assert page.locator('#mod-value').inner_text() == '001'
    page.locator('#gain').focus()
    page.keyboard.press('ArrowLeft')
    assert page.locator('#gain-value').inner_text() == '−7 dB'
    page.locator('#velocity').focus()
    page.keyboard.press('ArrowUp')
    assert page.locator('#velocity-value').inner_text() == '097'
    key = page.locator('#note-60')
    key.focus()
    page.keyboard.down('a')
    assert key.get_attribute('aria-pressed') == 'true'
    assert page.locator('#env').get_attribute('data-state-name') == 'playing'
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
    # After the reference measurement: program 1 of the JL8000 is a mono slide bass, so an earlier note bends it.
    # MIDI input: asked for at power on; only the chosen channel plays, a zero velocity is a note-off.
    assert page.evaluate('__midiAsked') == 1
    assert 'Test keyboard' in page.locator('#midi-input').inner_text()
    page.locator('#midi-channel').select_option('2')
    page.evaluate('__midiSend([0x90, 62, 100])')
    assert page.locator('#note-62').get_attribute('aria-pressed') == 'false'
    page.evaluate('__midiSend([0x91, 62, 100])')
    assert page.locator('#note-62').get_attribute('aria-pressed') == 'true'
    assert page.locator('#midi-led').get_attribute('data-on') is not None
    page.evaluate('__midiSend([0x91, 62, 0])')
    assert page.locator('#note-62').get_attribute('aria-pressed') == 'false'
    page.evaluate('__midiSend([0xb1, 1, 5])')
    assert page.locator('#mod-value').inner_text() == '005'
    # Back to modulation 1, as the steps below ran before the MIDI checks existed.
    page.evaluate('__midiSend([0xb1, 1, 1])')
    assert page.locator('#mod-value').inner_text() == '001'
    # The amp envelope is live: a handle edit reaches the engine (its value text changes) without an error.
    handle = page.locator('#env .envelope-handle[data-handle=release]')
    before = handle.get_attribute('aria-valuetext')
    handle.focus()
    page.keyboard.press('ArrowRight')
    assert handle.get_attribute('aria-valuetext') != before
    key.hover()
    page.mouse.down()
    assert key.get_attribute('aria-pressed') == 'true'
    page.mouse.up()
    assert key.get_attribute('aria-pressed') == 'false'
    page.locator('#phrase-play').click()
    page.wait_for_selector('#steps [data-current]')
    expect(page.locator('#phrase-status')).to_have_text('Phrase complete.', timeout=120000)
    # Another phrase brings its tempo and its lead preset for this instrument, and plays while live.
    page.locator('#song').select_option('mountain-king')
    assert page.locator('#tempo').input_value() == '132' and page.locator('#song-info').inner_text() == 'Eurodance · after Grieg · B minor'
    assert program(page) == {'jp8000': '046 Rave 5th', 'virus-b': '065 Prodigy JS'}[model]
    page.locator('#phrase-play').click()
    expect(page.locator('#phrase-status')).to_have_text('Playing two bars · B minor · 132 BPM')
    expect(page.locator('#phrase-status')).to_have_text('Phrase complete.', timeout=120000)
    page.locator('#song').select_option('night-transit')
    assert page.locator('#tempo').input_value() == '136'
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


def held_note(page):
    """Holds C4 from the computer keyboard until the level meter moves, and returns the tap's pitch and level."""
    page.locator('#note-60').focus()
    page.keyboard.down('a')
    expect(page.locator('#level')).not_to_have_text('−∞ dBFS', timeout=30000)
    page.wait_for_timeout(1500)
    sound = page.evaluate('__pitch(0.5)')
    page.keyboard.up('a')
    return sound


def free_firmware(page, original_vendor, free_image, original_virus=None):
    """The bundled free firmware is the JL8000's image from page start and sounds; its best-of plays a pattern to its
    end and a demo song until Stop. A 512 KiB image no release lists (here the free image with one byte changed, as a
    rebuilt OSS firmware would be) loads as an unverified JL8000 image and sounds. With the user's JL8000 image
    loaded as well, the Firmware select switches between them while live: each switch restarts the modules with the
    other image, the program list follows it, and each sounds. Then the same for the Virus B (free_virus)."""
    page.locator('#mode-single').check()
    page.wait_for_selector('#power:enabled')
    assert page.locator('#model').input_value() == 'jp8000'
    assert page.locator('#firmware-source-control').is_visible()
    assert page.locator('#firmware-source').input_value() == 'Free firmware (bundled)'
    free_names = page.locator('#program option').all_inner_texts()
    assert len(free_names) == 128, free_names[:4]
    result = {'freePrograms': free_names[:3]}
    if original_vendor:
        page.locator('#firmware').set_input_files(original_vendor)
        page.wait_for_selector('#power:enabled')
        assert page.locator('#firmware-source option').count() == 2
        result['originalVendorPrograms'] = page.locator('#program option').all_inner_texts()[:3]
        assert result['originalVendorPrograms'] != result['freePrograms']
        page.locator('#firmware-source').select_option('Free firmware (bundled)')
        assert page.locator('#program option').all_inner_texts()[:3] == result['freePrograms']
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=200000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    result['free'] = held_note(page)
    assert 0 < result['free']['peak'] < 1, result
    # The best-of: the shortest pattern plays to its end on a module of its own; a song stops on request.
    takes = page.locator('#best-of-take option').evaluate_all('o => o.map(x => x.value)')
    pattern = next(t for t in takes if t.startswith('DR-'))
    page.locator('#best-of-take').select_option(pattern)
    assert page.locator('#best-of-info').inner_text().startswith('Drums')
    page.locator('#best-of-play').click()
    expect(page.locator('#best-of-status')).to_contain_text('Playing', timeout=200000)
    # The module boots for 3.5 s before the take (demo/best-of.ts BOOT); then its sound reaches the output.
    for _ in range(60):
        result['bestOf'] = page.evaluate('__pitch(1)')
        if result['bestOf']['peak'] > 0.01:
            break
        page.wait_for_timeout(500)
    assert result['bestOf']['peak'] > 0.01, result
    expect(page.locator('#best-of-status')).to_have_text(re.compile(r'complete\.$'), timeout=120000)
    page.locator('#best-of-take').select_option(takes[0])
    assert page.locator('#best-of-info').inner_text().startswith('Demo song')
    page.locator('#best-of-play').click()
    expect(page.locator('#best-of-play')).to_contain_text('Stop', timeout=30000)
    page.locator('#best-of-play').click()
    expect(page.locator('#best-of-status')).to_have_text('Stopped.')
    if original_vendor:
        for label, key in ((Path(original_vendor).name, 'original_vendor'), ('Free firmware (bundled)', 'freeAgain')):
            page.locator('#firmware-source').select_option(label)
            page.wait_for_selector('#status-led[data-state=booting]', timeout=20000)   # the restart began
            page.wait_for_selector('#status-led[data-state=live]', timeout=200000)
            result[key] = held_note(page)
            assert 0 < result[key]['peak'] < 1, result
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    rebuilt = bytearray(free_image.read_bytes())
    rebuilt[-1] ^= 1
    page.locator('#firmware').set_input_files({'name': 'rebuilt.bin', 'mimeType': 'application/octet-stream', 'buffer': bytes(rebuilt)})
    page.wait_for_selector('#power:enabled')
    assert page.locator('#firmware-source').input_value() == 'rebuilt.bin (unverified)'
    assert 'unverified JL8000 image' in page.locator('#status').inner_text()
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=200000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    result['unverified'] = held_note(page)
    assert 0 < result['unverified']['peak'] < 1, result
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    result['virusB'] = free_virus(page, original_virus)
    return result


def free_virus(page, original_virus):
    """The bundled free Vaccine B image is the Virus B's from page start: it lists its own programs, the phrase picks
    its own lead, and a held note sounds. With the user's Virus B image loaded as well, the Firmware select switches
    to it while live, the program list follows, and it sounds as the listed Access Virus B."""
    page.locator('#model').select_option('virus-b')
    page.wait_for_selector('#power:enabled')
    assert page.locator('#firmware-source').input_value() == 'Free firmware (bundled)'
    free_names = page.locator('#program option').all_inner_texts()
    assert len(free_names) == 128 and free_names[0] == '001 PD Narrow', free_names[:4]
    assert program(page) == '024 PD SoftSaw'
    result = {'freePrograms': free_names[:3]}
    if original_virus:
        page.locator('#firmware').set_input_files(original_virus)
        page.wait_for_selector('#power:enabled')
        assert 'Access Virus B' in page.locator('#status').inner_text()
        assert page.locator('#firmware-source option').count() == 2
        result['originalPrograms'] = page.locator('#program option').all_inner_texts()[:3]
        assert result['originalPrograms'] != result['freePrograms']
        page.locator('#firmware-source').select_option('Free firmware (bundled)')
        assert page.locator('#program option').all_inner_texts()[:3] == result['freePrograms']
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=200000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    result['free'] = held_note(page)
    assert 0 < result['free']['peak'] < 1, result
    if original_virus:
        page.locator('#firmware-source').select_option(Path(original_virus).name)
        page.wait_for_selector('#status-led[data-state=booting]', timeout=20000)   # the restart began
        page.wait_for_selector('#status-led[data-state=live]', timeout=200000)
        assert page.locator('#program option').all_inner_texts()[:3] == result['originalPrograms']
        result['original'] = held_note(page)
        assert 0 < result['original']['peak'] < 1, result
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    page.locator('#model').select_option('jp8000')
    return result


def rack(page, firmware):
    """Load every image, power an 8-module rack and hold a note: all modules play from their own workers."""
    for image in firmware:
        page.locator('#firmware').set_input_files(image)
        page.wait_for_selector('#power:enabled')
    page.locator('details.telemetry').evaluate('el => el.open=true')
    page.locator('#mode-single').check()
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


def split(page, firmware):
    """Two layers on a split keyboard: the first image's bass below C4, the other image's lead from C4 up."""
    for image in firmware:
        page.locator('#firmware').set_input_files(image)
        page.wait_for_selector('#power:enabled')
    page.locator('details.telemetry').evaluate('el => el.open=true')
    page.locator('#mode-split').check()
    assert page.locator('#rack').is_disabled()
    names = [program(page), program(page, '-2')]
    assert all(len(n) > 4 for n in names), names
    assert page.locator('#octave-range').inner_text() == 'C3 – C5'
    # Both layers play the selected instrument with the phrase's bass and lead presets, levels balanced by their
    # measured RMS (demo/score.ts songs, demo/presets.ts splitLevels); choosing the other instrument switches both.
    model_names = {'jp8000': 'JL8000', 'virus-b': 'Virus B'}
    voicing = {'jp8000': ("006 Big & Dark", "030 Bread'n Butter", '−3 dB', '0 dB'),
               'virus-b': ('121 SmoothBsBC', '003 CalliopeJS', '−7 dB', '0 dB')}
    first = page.locator('#model').input_value()
    for m in (first, *(m for m in model_names if m != first), first):
        page.locator('#model').select_option(m)
        assert page.locator('#layer-model-2').inner_text() == model_names[m] == page.locator('#layer-model').inner_text()
        assert (program(page), program(page, '-2'), page.locator('#layer-level-value').inner_text(),
                page.locator('#layer-level-value-2').inner_text()) == voicing[m]
        assert page.locator('#rack-info').inner_text() == f'Split · {model_names[m]} bass + lead · 2 render threads'
    assert page.locator('#note-59').get_attribute('data-lower') is not None and page.locator('#note-60').get_attribute('data-lower') is None
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=live], #status-led[data-state=error]', timeout=300000)
    assert page.locator('#status-led').get_attribute('data-state') == 'live', page.locator('#status').inner_text()
    read = lambda: page.locator('#metrics').evaluate(
        "el => Object.fromEntries([...el.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent === '—' ? null : Number(dt.nextElementSibling.textContent)]))")
    page.wait_for_timeout(1500)
    layers = {}
    for note, env, other in (('#note-53', '#env', '#env-2'), ('#note-72', '#env-2', '#env')):
        page.locator(note).hover()
        page.mouse.down()
        assert page.locator(env).get_attribute('data-state-name') == 'playing'
        assert page.locator(other).get_attribute('data-state-name') != 'playing'
        page.wait_for_timeout(1200)
        layers[note] = page.evaluate('__pitch(0.5)')
        page.mouse.up()
        page.wait_for_timeout(800)
    assert all(0.001 < v['rms'] and v['peak'] < 1 for v in layers.values()), layers
    first = program(page, '-2')
    page.locator('#program-up-2').click()
    assert program(page, '-2') != first
    page.locator('#program-down-2').click()
    assert program(page, '-2') == first
    level = page.locator('#layer-level-value-2').inner_text()
    page.locator('#layer-level-2').focus()
    page.keyboard.press('ArrowLeft')
    assert page.locator('#layer-level-value-2').inner_text() != level
    page.locator('#split').focus()
    page.keyboard.press('ArrowLeft')
    assert page.locator('#split-value').inner_text() == 'B3' and page.locator('#layer-1-role').inner_text() == 'Bass · below B3'
    page.keyboard.press('ArrowRight')
    page.locator('#phrase-play').click()
    page.wait_for_selector('#bass-steps [data-current]')
    expect(page.locator('#phrase-status')).to_have_text('Phrase complete.', timeout=120000)
    metrics = read()
    assert metrics['Rack modules'] == 2, metrics
    # Switching the mode while live restarts the instruments in the new mode.
    for mode, modules in (('single', 1), ('split', 2)):
        page.locator(f'#mode-{mode}').check()
        page.wait_for_function(
            "n => document.querySelector('#status-led').dataset.state === 'live' && [...document.querySelectorAll('#metrics dt')]"
            ".some(dt => dt.textContent === 'Rack modules' && dt.nextElementSibling.textContent === String(n))", arg=modules, timeout=300000)
    page.locator('#power').click()
    page.wait_for_selector('#status-led[data-state=ready]')
    with tempfile.TemporaryDirectory() as directory, page.expect_download(timeout=600000) as download_info:
        page.locator('#export').click()
        download = download_info.value
        filename = Path(directory) / download.suggested_filename
        download.save_as(filename)
        with wave.open(str(filename)) as wav:
            samples = array('h', wav.readframes(wav.getnframes()))
            if sys.byteorder != 'little':
                samples.byteswap()
            result = {'names': names, 'layerLevels': {k: {'rms': v['rms'], 'peak': v['peak']} for k, v in layers.items()},
                      'wavName': download.suggested_filename, 'wavFrames': wav.getnframes(), 'wavPcm16Peak': max(abs(n) for n in samples)}
    assert result['wavName'] == 'night-transit-split-136bpm.wav' and 0 < result['wavPcm16Peak'] < 32767, result
    page.locator('#mode-single').check()
    assert page.locator('#bass-steps').is_hidden() and page.locator('#layer-2-role').inner_text() == 'Off · choose Split'
    assert not page.locator('#rack').is_disabled()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--chromium', help='Chromium executable path')
    parser.add_argument('--timing', choices=['jit','desktop-jit'], default='jit')
    parser.add_argument('--firmware', action='append', type=Path, default=[], help='Raw 512 KiB flash image (.bin)')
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
            page.add_init_script(MIDI)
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
            page.reload()
            page.wait_for_selector('#note-60', state='attached')
            original_vendor = next((f for f in args.firmware if f.name.startswith('jp8000')), None)
            original_virus = next((f for f in args.firmware if f.name.startswith('virus-b')), None)
            switched = free_firmware(page, original_vendor, args.repo / 'firmware' / 'jp8000-free.bin', original_virus)
            racked = layered = None
            if len(args.firmware) > 1:
                page.reload()
                page.wait_for_selector('#note-60', state='attached')
                racked = rack(page, args.firmware)
                page.reload()
                page.wait_for_selector('#note-60', state='attached')
                layered = split(page, args.firmware)
            assert not errors, errors
            print(json.dumps({'chromium': browser.version, 'baselinePassed': True, 'instrumentRuns': runs, 'freeFirmware': switched, 'rack': racked, 'split': layered}))
            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)


if __name__ == '__main__':
    main()
