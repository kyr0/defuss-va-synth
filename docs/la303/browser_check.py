"""Drive the built LA-303 through Chromium, the real AudioWorklet, its local storage and its offline WASM worker."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import time
import wave
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / 'demo'))
from browser_check import MIDI, TAP


def wait_value(page, predicate, timeout=8000):
    # Evaluate in the main world through CDP. Playwright's polling helper evaluates strings inside the page,
    # which a static deployment's script-src deliberately blocks.
    deadline = time.monotonic() + timeout / 1000
    while time.monotonic() < deadline:
        if page.evaluate(predicate):
            return
        page.wait_for_timeout(40)
    raise AssertionError('Timed out waiting for ' + predicate)


def assert_pitch_ram(page, pattern, buffer=None):
    """Read the real board or its power-off battery snapshot through the public backup control."""
    was_playing_view = page.locator('[data-view=play]').is_visible()
    page.locator('[data-route=setup]').click()
    deadline = time.monotonic() + 4
    while True:
        with page.expect_download() as downloaded:
            page.locator('#export-memory').click()
        packed = bytes.fromhex(json.loads(downloaded.value.path().read_text())['data'])
        assert len(packed) == 1536
        def nibble(address):
            return packed[address // 2] >> (4 * (address % 2)) & 15
        actual = {'pattern':[nibble(0x400), nibble(0x401)],
                  'buffer':[nibble(0x27f), nibble(0x27e)]}
        if actual['pattern'] == pattern and (buffer is None or actual['buffer'] == buffer):
            break
        assert time.monotonic() < deadline, actual
        page.wait_for_timeout(30)
    if was_playing_view:
        page.locator('[data-route=play]').click()
    return actual


def assert_first_two_steps(page, label):
    for i in range(2):
        expect(page.locator(f'[data-step="{i}"] strong')).to_have_text(label)


def layout(page, width, height):
    page.set_viewport_size({'width': width, 'height': height})
    box = page.evaluate('''() => ({
      width:document.documentElement.scrollWidth, height:document.documentElement.scrollHeight,
      panel:document.querySelector('.la-face').getBoundingClientRect().toJSON()
    })''')
    assert box['width'] <= width and box['height'] < height + 1100, box
    assert 0 <= box['panel']['x'] and box['panel']['right'] <= width, box
    for selector in ('.la-black .la-contact', '.la-black .la-lamp'):
        tops = page.locator(selector).evaluate_all('(nodes) => nodes.map(n => n.getBoundingClientRect().top)')
        assert len(tops) == 5 and max(tops) - min(tops) < 1, (width, selector, tops)
    # The upper row of buttons shares one centre line and the lower row one baseline, from PATTERN CLEAR to BACK and
    # from RUN/STOP to WRITE/NEXT, the pattern keys included (a phone stacks the keys above the other columns).
    if box['panel']['width'] > 560:
        rows = page.evaluate('''() => {
          const at = (s) => [...document.querySelectorAll(s)].map(n => n.getBoundingClientRect());
          return {high: at('.la-high > .la-contact, .la-black .la-contact').map(r => r.top + r.height / 2),
                  low: at('.la-low > .la-contact, .la-white > .la-contact').map(r => r.bottom)};
        }''')
        assert len(rows['high']) == 9 and max(rows['high']) - min(rows['high']) < 1.5, (width, rows['high'])
        assert len(rows['low']) == 15 and max(rows['low']) - min(rows['low']) < 1.5, (width, rows['low'])
    return box


def drag(page, name, distance, fine=False):
    control = page.locator('#p-' + name)
    dial = control.locator('..').locator('.knob-dial')
    box = dial.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    before = int(control.input_value())
    if fine:
        page.keyboard.down('Shift')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + distance, y, steps=10)
    page.mouse.up()
    if fine:
        page.keyboard.up('Shift')
    value = int(control.input_value())
    painted = float(dial.evaluate("el => el.style.getPropertyValue('--knob-p')"))
    assert abs(painted - value / 127) < .001, (painted, value)
    return value - before


def harmonic_ratio(page):
    # Ratio of the second harmonic to the fundamental in 140 ms of actual worklet output.
    return page.evaluate("""() => {
      const t=__tap, n=Math.round(.14*t.rate), hz=__pitch(.16).f0;
      function amplitude(h) {
        let c=0, s=0;
        for (let i=0;i<n;i++) {
          const value=t.buffer[(t.at-n+i+t.buffer.length)%t.buffer.length]*(.5-.5*Math.cos(2*Math.PI*i/n));
          const angle=2*Math.PI*hz*h*i/t.rate;
          c+=value*Math.cos(angle); s+=value*Math.sin(angle);
        }
        return Math.hypot(c,s);
      }
      return amplitude(2)/amplitude(1);
    }""")


def exercise(page, url, out, image):
    page.goto(url)
    assert page.evaluate('crossOriginIsolated')
    expect(page.locator('.knob-dial')).to_have_count(10)
    expect(page.locator('[data-contact]')).to_have_count(23)
    expect(page.locator('[data-led]')).to_have_count(21)
    expect(page.locator('[data-lit]')).to_have_count(0)
    expect(page.locator('#step-grid button')).to_have_count(16)
    groups = page.locator('#patch optgroup').evaluate_all("groups => groups.map(g => [g.label,g.children.length])")
    assert groups == [[g,6] for g in ['Trance','Techno','Eurodance','Industrial']], groups
    styles = page.locator('#pattern optgroup').evaluate_all("groups => groups.map(g => g.label)")
    assert {'Trance · Goa', 'Techno · Acid Techno', 'House · Acid House', 'Eurodance · Classic Eurodance'} <= set(styles), styles
    assert page.locator('#pattern option:not([disabled])').count() >= 200
    expect(page.locator('#pattern option:checked')).to_have_text('Glass Meridian')
    # The jack legends are gone: the power and waveform switches and the logotype on the left, the two selectors on the right.
    assert page.locator('.la-maker').evaluate('(n) => [...n.querySelectorAll("span, strong")].map(e => e.textContent).filter(Boolean)') == ['Power', 'Off', 'On', 'Waveform', 'defuss']
    assert page.locator('.la-bass label').all_text_contents() == ['Sound', 'Pattern']
    desktop = layout(page, 1550, 920)
    page.locator('.la-face').screenshot(path=str(out/'la303-face.png'))
    layout(page, 769, 920)
    mobile = layout(page, 390, 844)
    expect(page.locator('#wave')).to_be_visible()
    # The power switch sits on the panel, left of the waveform switch, off until audio runs.
    power, wave_box = page.locator('.la-maker #power').bounding_box(), page.locator('#wave').bounding_box()
    assert power['x'] + power['width'] < wave_box['x'], (power, wave_box)
    expect(page.locator('#power')).to_have_attribute('aria-checked','false')
    page.locator('.la-face').screenshot(path=str(out/'la303-mobile.png'))
    layout(page, 320, 740)
    layout(page, 1360, 960)

    # Drag across many real pointermove events. The LS regression fed each move back to the driver.
    assert 30 <= drag(page, 'tune', 30) <= 34
    assert 2 <= drag(page, 'tune', 30, fine=True) <= 4
    page.locator('.la-tune .knob-dial').dblclick()
    expect(page.locator('#p-tune')).to_have_value('64')
    page.locator('#p-tune').focus()
    page.keyboard.press('ArrowUp')
    expect(page.locator('#p-tune')).to_have_value('65')
    page.locator('#patch').select_option('f1')
    expect(page.locator('#p-tune')).to_have_value('64')
    page.locator('#patch').select_option('f0')
    page.locator('#wave').click()
    expect(page.locator('#wave')).to_have_attribute('aria-checked','true')
    page.locator('#wave').click()
    expect(page.locator('#wave')).to_have_attribute('aria-checked','false')
    # The arrows step through each list and wrap; a sound keeps the pattern, a pattern keeps the sound. From an
    # edited sound the next one is the first.
    expect(page.locator('#patch')).to_have_value('edited')
    page.locator('#patch-next').click()
    expect(page.locator('#patch')).to_have_value('f0')
    page.locator('#patch-next').click()
    expect(page.locator('#patch')).to_have_value('f1')
    expect(page.locator('#wave')).to_have_attribute('aria-checked','true')
    page.locator('#patch-prev').click()
    page.locator('#patch-prev').click()
    expect(page.locator('#patch')).to_have_value('f23')
    page.locator('#patch-next').click()
    expect(page.locator('#patch')).to_have_value('f0')
    first = page.locator('#step-grid strong').all_text_contents()
    page.locator('#pattern-next').click()
    expect(page.locator('#patch')).to_have_value('f0')
    assert page.locator('#step-grid strong').all_text_contents() != first
    page.locator('#pattern-prev').click()
    expect(page.locator('#pattern option:checked')).to_have_text('Glass Meridian')
    expect(page.locator('.la-tempo .knob-value')).to_have_text('138 BPM')
    assert page.locator('#step-grid strong').all_text_contents() == first
    # A double click on the readout under a knob types its value.
    page.locator('.la-resonance .knob-value').dblclick()
    page.locator('.la-resonance .knob-editor input').fill('33')
    page.locator('.la-resonance .knob-editor input').press('Enter')
    expect(page.locator('#p-resonance')).to_have_value('33')
    expect(page.locator('#patch')).to_have_value('edited')
    expect(page.locator('.la-mode .knob-value')).to_have_text('Pattern play')
    page.locator('#patch').select_option('f0')

    # A panel press while audio is off switches it on and then reaches the board: pattern key 2, then 1.
    page.locator('[data-contact="2"]').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','true', timeout=20000)
    expect(page.locator('#pattern-location')).to_contain_text('A2')
    page.locator('[data-contact="0"]').click()
    expect(page.locator('#pattern-location')).to_contain_text('A1')

    page.locator('#run').click()  # A single user gesture starts audio and the transport.
    expect(page.locator('#power')).to_have_attribute('aria-checked','true')
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='true' && __midiAsked===1")
    wait_value(page, "globalThis.__tap.at > 8192 && __pitch(.18).peak>.02", timeout=10000)
    loop = page.evaluate('__pitch(.18)')
    assert page.locator('[data-lit]').count() > 0
    page.locator('#run').click()
    expect(page.locator('#run')).to_have_attribute('aria-pressed','false')
    page.evaluate('__midiSend([144,57,110])')
    wait_value(page, "__pitch(.16).f0 > 210 && __pitch(.16).f0 < 230")
    dry = page.evaluate('__pitch(.16)')
    knob_delta = drag(page,'tune', 45)
    wait_value(page, '__pitch(.16).f0 > 231')
    bent = page.evaluate('__pitch(.16)')
    page.evaluate('__midiSend([128,57,0])')
    page.locator('.la-tune .knob-dial').dblclick()
    page.evaluate('__midiSend([176,74,89])')
    expect(page.locator('#p-cutoff')).to_have_value('89')
    page.evaluate('__midiSend([176,74,122]); __midiSend([176,71,22]); __midiSend([176,12,1]); __midiSend([144,57,90])')
    page.wait_for_timeout(450)
    saw = harmonic_ratio(page)
    page.locator('#wave').click()
    page.wait_for_timeout(450)
    square = harmonic_ratio(page)
    assert saw > square + .08, (saw, square)
    page.evaluate('__midiSend([128,57,0])')
    # MIDI CC 7 is volume, as CC 11: the knob follows.
    page.evaluate('__midiSend([176,7,90])')
    expect(page.locator('#p-volume')).to_have_value('90')

    # Tempo and the stepped track selector, the computer keyboard and Space for transport.
    page.locator('#p-tempo').focus()
    tempo = int(page.locator('#p-tempo').input_value())
    page.keyboard.press('ArrowUp')
    expect(page.locator('.la-tempo .knob-value')).to_have_text(f'{tempo + 1} BPM')
    page.locator('#p-track').focus()
    page.keyboard.press('ArrowUp')
    page.keyboard.press('ArrowUp')
    expect(page.locator('#pattern-location')).to_contain_text('Group II')
    page.keyboard.press('ArrowDown')
    page.keyboard.press('ArrowDown')
    expect(page.locator('#pattern-location')).to_contain_text('Group I ·')
    page.evaluate('document.activeElement.blur(); __tap.buffer.fill(0); void 0')
    page.keyboard.down('a')
    wait_value(page, '__pitch(.16).peak > .02')
    page.keyboard.up('a')
    page.keyboard.press('Space')
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='true'")
    page.keyboard.press('Space')
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='false'")

    # All panel switches keep separate owners. A quick genuine click must span a firmware scan.
    page.locator('button[data-mode="3"]').click()
    page.locator('[data-contact="19"]').click()
    wait_value(page, "!!document.querySelector('[data-led=\"17\"][data-lit]')", timeout=5000)
    page.locator('[data-contact="18"]').click()
    expect(page.locator('[data-contact="18"]')).to_have_attribute('aria-pressed','false')
    page.locator('button[data-mode="2"]').click()
    page.locator('[data-contact="2"]').click()
    expect(page.locator('#pattern-location')).to_contain_text('A2')
    page.locator('[data-contact="0"]').click()
    expect(page.locator('#pattern-location')).to_contain_text('A1')
    page.locator('#patch').select_option('f6')
    page.locator('#pattern').select_option(label='Switchyard')
    page.locator('[data-step="2"]').click()
    page.locator('#step-note').select_option('11')
    page.locator('#step-accent').check()
    page.locator('#step-slide').check()
    page.locator('#step-length').select_option('12')
    expect(page.locator('#step-grid button')).to_have_count(12)
    page.locator('[data-step="3"]').click()
    page.locator('#step-octave').select_option('up')
    expect(page.locator('[data-step="3"] span')).to_contain_text('↑')
    page.locator('#step-time').select_option('tie')
    expect(page.locator('[data-step="3"] strong')).to_have_text('⌒')
    page.locator('[data-step="4"]').click()
    page.locator('#step-time').select_option('rest')
    expect(page.locator('[data-step="4"]')).to_have_attribute('data-rest', '')
    page.locator('#step-triplet').check()
    wait_value(page, "document.querySelector('#step-length option[value=\"16\"]').disabled")
    page.locator('#step-triplet').uncheck()
    expect(page.locator('#step-grid button')).to_have_count(12)
    page.locator('#save-preset').click()
    page.locator('#patch-dialog button', has_text='Cancel').click()
    expect(page.locator('#patch-dialog')).not_to_be_visible()
    expect(page.locator('#patch option[value^="u:"]')).to_have_count(0)
    page.locator('#save-preset').click()
    page.locator('#patch-name').fill('Browser Acid')
    page.locator('#patch-confirm').click()
    expect(page.locator('#patch option:checked')).to_have_text('Browser Acid')
    expect(page.locator('#pattern option:checked')).to_have_text('Browser Acid')
    page.locator('#patch').select_option('f22')
    page.locator('#pattern').select_option(label='Glass Meridian')
    expect(page.locator('#step-grid button')).to_have_count(16)
    page.locator('#patch').select_option(label='Browser Acid')
    expect(page.locator('#step-grid button')).to_have_count(16)
    page.locator('#pattern').select_option(label='Browser Acid')
    expect(page.locator('#step-grid button')).to_have_count(12)
    page.locator('[data-step="2"]').click()
    expect(page.locator('#step-note')).to_have_value('11')
    expect(page.locator('#step-slide')).to_be_checked()

    page.locator('[data-route=setup]').click()
    # Overlapping MIDI notes retrigger by default (docs/la303/src/overlap.test.ts measures both modes offline).
    expect(page.locator('#midi-overlap')).to_have_value('retrigger')
    page.locator('#midi-overlap').select_option('slide')
    page.locator('#midi-channel').select_option('2')
    page.evaluate('__midiSend([176,74,7])')
    assert page.locator('#p-cutoff').input_value() != '7'
    page.evaluate('__midiSend([177,74,7])')
    expect(page.locator('#p-cutoff')).to_have_value('7')
    page.locator('#midi-channel').select_option('0')
    page.locator('#midi-input').select_option('off')
    page.evaluate('__midiSend([176,74,33])')
    page.wait_for_timeout(150)
    assert page.locator('#p-cutoff').input_value() != '33'
    page.locator('#midi-input').select_option('')
    # VERIFIED: the sequencer follows external MIDI clock (la303Midi): Start, 24 clocks per quarter, then Stop.
    page.locator('#patch').select_option(label='Browser Acid')
    page.locator('#external-sync').check()
    page.evaluate('__tap.buffer.fill(0); __midiSend([250]); globalThis.__clock = setInterval(() => __midiSend([248]), 20); void 0')
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='true' && __pitch(.18).peak > .02")
    page.evaluate('clearInterval(__clock); __midiSend([252]); void 0')
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='false'")
    page.locator('#external-sync').uncheck()

    # The Presets view: export, a refused bank, then store, rename, load, export and delete a second preset.
    page.locator('[data-route=presets]').click()
    expect(page.locator('#preset-list tr')).to_have_count(1)
    with page.expect_download() as downloaded:
        page.locator('#preset-export-all').click()
    bank_path = out/'la303-browser-bank.json'
    downloaded.value.save_as(bank_path)
    bank = json.loads(bank_path.read_text())
    assert len(bank['presets']) == 1 and len(bank['presets'][0]['steps']) == 12, bank
    page.locator('#preset-import').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{}'})
    expect(page.locator('#preset-message')).to_contain_text('version 1 LA-303')
    page.locator('#preset-name').fill('Second Acid')
    page.locator('#preset-store').click()
    expect(page.locator('#preset-list tr')).to_have_count(2)
    second = page.locator('#preset-list tr').nth(1)
    second.locator('input').fill('Renamed Acid')
    second.locator('input').blur()
    expect(page.locator('#patch optgroup[label="User presets"] option')).to_have_text(['Browser Acid', 'Renamed Acid'])
    second.locator('[data-action=load]').click()
    expect(page.locator('#preset-message')).to_have_text('Loaded Renamed Acid')
    with page.expect_download() as downloaded:
        second.locator('[data-action=export]').click()
    assert json.loads(downloaded.value.path().read_text())['presets'][0]['name'] == 'Renamed Acid'
    second.locator('[data-action=delete]').click()
    expect(page.locator('#preset-list tr')).to_have_count(1)
    expect(page.locator('#patch option[value^="u:"]')).to_have_count(1)
    page.locator('[data-route=setup]').click()
    page.locator('#patch').select_option(label='Browser Acid')
    page.locator('#pattern').select_option(label='Browser Acid')
    page.locator('#render-bars').select_option('2')
    page.locator('#render-rate').select_option('48000')
    page.locator('#render-wav').click()
    expect(page.locator('#wav-file')).to_be_visible(timeout=30000)
    with page.expect_download() as downloaded:
        page.locator('#wav-file').click()
    wav_path = out/'la303-browser.wav'
    downloaded.value.save_as(wav_path)
    with wave.open(str(wav_path),'rb') as w:
        frames, rate = w.getnframes(), w.getframerate()
        assert w.getnchannels() == 2 and w.getsampwidth() == 2 and rate == 48000
        assert abs(frames - round(2 * 4 * 60 / bank['presets'][0]['bpm'] * rate) - round(.35 * rate)) <= 1
        peak = max(abs(x[0]) for x in struct.iter_unpack('<h',w.readframes(frames))) / 32768
        assert .02 < peak <= 1, peak
    with page.expect_download() as downloaded:
        page.locator('#export-memory').click()
    ram_path = out/'la303-browser-memory.json'
    downloaded.value.save_as(ram_path)
    assert len(json.loads(ram_path.read_text())['data']) == 3072
    # PITCH writes the reversed IC5 pitch buffer. FUNCTION commits it to the active pattern.
    # Check both physical locations, then carry the result across power, firmware and page reloads.
    page.locator('[data-route=play]').click()
    page.locator('#patch').select_option('f0')
    page.locator('#pattern').select_option(label='Glass Meridian')
    page.locator('button[data-mode="3"]').click()
    page.locator('[data-contact="19"]').click()
    wait_value(page, "!!document.querySelector('[data-led=\"17\"][data-lit]')")
    page.locator('[data-contact="8"]').dblclick(delay=5)
    staged = assert_pitch_ram(page, [2, 2], [8, 8])
    assert_first_two_steps(page, 'D')
    page.locator('[data-contact="18"]').click()
    expect(page.locator('[data-contact="18"]')).to_have_attribute('aria-pressed','false')
    committed = assert_pitch_ram(page, [8, 8], [8, 8])
    assert_first_two_steps(page, 'G♯')
    page.locator('button[data-mode="2"]').click()
    page.locator('[data-route=setup]').click()
    page.locator('#power').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','false')
    expect(page.locator('[data-lit]')).to_have_count(0)
    page.locator('#firmware-file').set_input_files({'name':'bad.bin','mimeType':'application/octet-stream','buffer':b'bad'})
    expect(page.locator('#status')).to_contain_text('2,048')
    page.locator('#firmware-file').set_input_files(image)
    expect(page.locator('#firmware-name')).to_have_text(image.name)
    page.locator('#power').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','true')
    page.locator('[data-route=play]').click()
    assert_pitch_ram(page, [8, 8])
    assert_first_two_steps(page, 'G♯')
    page.evaluate('__tap.buffer.fill(0); void 0')
    page.locator('#run').click()
    wait_value(page, "document.querySelector('#run').getAttribute('aria-pressed')==='true' && __pitch(.18).peak>.02")
    supplied_peak = page.evaluate('__pitch(.18).peak')
    page.locator('#run').click()
    page.locator('#power').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','false')
    page.locator('[data-route=setup]').click()
    page.locator('#firmware-forget').click()
    expect(page.locator('#firmware-name')).to_have_text('Built-in libre firmware')

    page.reload()
    page.locator('[data-route=setup]').click()
    expect(page.locator('#midi-overlap')).to_have_value('slide')
    page.locator('#midi-overlap').select_option('retrigger')
    page.locator('[data-route=play]').click()
    assert_pitch_ram(page, [8, 8])
    assert_first_two_steps(page, 'G♯')
    page.locator('#power').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','true')
    page.wait_for_timeout(300)
    assert_pitch_ram(page, [8, 8])
    assert_first_two_steps(page, 'G♯')
    page.locator('#power').click()
    expect(page.locator('#power')).to_have_attribute('aria-checked','false')
    page.locator('[data-route=presets]').click()
    page.locator('#preset-list [data-action=delete]').click()
    expect(page.locator('#patch option[value^="u:"]')).to_have_count(0)
    expect(page.locator('#pattern option[value^="u:"]')).to_have_count(0)
    page.locator('#preset-import').set_input_files(bank_path)
    expect(page.locator('#patch option:checked')).to_have_text('Browser Acid')
    page.locator('[data-route=setup]').click()
    page.locator('#import-memory').set_input_files(ram_path)
    expect(page.locator('#status')).to_have_text('Restored controller memory')
    page.locator('[data-route=guide]').click()
    expect(page.locator('[data-view=guide]')).to_be_visible()
    page.goto(url + '#/missing')
    expect(page.locator('[data-view=missing]')).to_be_visible()
    return {'controls':10,'contacts':23,'lamps':21,'factoryPresets':sum(g[1] for g in groups),'desktop':desktop,
        'mobile':mobile,'dragDelta':knob_delta,'tuningHz':[dry['f0'],bent['f0']],'livePeak':loop['peak'],'secondHarmonicRatio':[saw,square],
        'savedSteps':len(bank['presets'][0]['steps']),'suppliedFirmwareSha256':hashlib.sha256(image.read_bytes()).hexdigest(),
        'pitchEntry':{'staged':staged, 'committed':committed},'suppliedFirmwarePeak':supplied_peak,'offline':{'frames':frames,'rate':rate,'peak':peak}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--firmware',type=Path,default=root/'firmware/la303.bin',help='optional local 2,048-byte controller image')
    args = parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    with subprocess.Popen(['node','scripts/serve.mjs','--port','0'],cwd=root,text=True,stdout=subprocess.PIPE) as server:
        try:
            url = next(s[4:] for s in server.stdout.readline().split() if s.startswith('url=')).replace('/demo/','/docs/la303/')
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=args.chromium)
                page = browser.new_page(viewport={'width':1360,'height':960},accept_downloads=True)
                page.add_init_script(TAP)
                page.add_init_script(MIDI)
                errors = []
                page.on('pageerror',lambda e: errors.append(str(e)))
                result = exercise(page, url, args.out, args.firmware.resolve())
                assert not errors, errors
                result['chromium'] = browser.version
                (args.out/'la303-site.json').write_text(json.dumps(result, indent=2)+'\n')
                print(json.dumps(result))
                browser.close()
        finally:
            server.terminate()


if __name__ == '__main__':
    main()
