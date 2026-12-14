"""Drive the built Vaccine B site (make docs) in Chromium: every route and the panel's controls; on the bundled free
firmware, the display, knobs, buttons and LEDs, the patch list, the keys, MIDI input, presets with .syx export and
import, and a recorded take rendered to WAV; with the user's own image (--firmware), that image booting in place of
the free one and a note on it, then the free one again once it is forgotten. Writes the rendered take and a summary
to the output folder given. VERIFIED: it passes under make e2e, whose summary is output/e2e/vaccine-b-site.json."""
import argparse
import json
from pathlib import Path
import struct
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'demo'))
from browser_check import MIDI, TAP  # noqa: E402  the demo check's audio tap and Web MIDI stand-in


def until(page, check, what, seconds=20):
    for _ in range(int(seconds * 10)):
        if check():
            return
        page.wait_for_timeout(100)
    raise AssertionError(f'timed out: {what}')


def lcd(page):
    return page.evaluate("document.getElementById('lcd-text').value")


def lit(page, spec):
    return page.evaluate("s => [...document.querySelectorAll('[data-lamp]')].find((e) => e.dataset.lamp === s).className", spec)


def knob(page, element_id):
    """Where a knob's dial stands (defuss-shadcn's own value), not only its input."""
    return page.evaluate("id => globalThis.df$.shadcn.knob.value(document.getElementById(id).closest('.knob'))", element_id)


def click(page, action):
    page.click(f'button[data-action="{action}"]')
    page.wait_for_timeout(150)


def level(page, seconds=0.4):
    return page.evaluate(f'globalThis.__pitch({seconds})')


def take_messages(page, play):
    """Records while `play` runs and returns how many messages the take holds."""
    page.click('a[href="#/render"]')
    page.click('#record')
    expect(page.locator('#record')).to_have_attribute('aria-pressed', 'true')
    play()
    page.click('#record')
    expect(page.locator('#take-info')).to_contain_text('Take:')
    return int(page.inner_text('#take-info').split(', ')[1].split(' ')[0])


# The panel's alignments as the user specified them, each an offset in px that must be 0 (the CSS reaches some through
# measured paddings and row heights, which a change elsewhere can break).
LAYOUT = """() => {
  const box = (e) => e.getBoundingClientRect(), q = (s) => document.querySelector(s), cx = (r) => r.left + r.width / 2, cy = (r) => r.top + r.height / 2;
  const btn = (a) => box(q(`[data-action="${a}"]`)), sec = (l) => box(q(`[aria-label='${l}']`));
  const dial = (id) => box(document.getElementById(id).closest('.knob').querySelector('.knob-dial'));
  const env = (p) => ['a', 'd', 's', 't', 'r'].map((k) => cx(dial(`knob-${p}-${k}`)));
  const f = env('filter-env'), a = env('amp-env'), step = (f[4] - f[0]) / 4;
  const left = [...q('.vb-left').children].map(box), leftGaps = left.slice(1).map((b, i) => b.top - left[i].bottom);
  const tops = [...document.querySelectorAll('.vb-filter-buttons .vb-btn')].map((b) => box(b).top);
  const o = (id) => dial(`knob-osc${id}`);
  const out = {
    'LFO SHAPE above AMOUNT': [1, 2].map((n) => btn(`amount:lfo${n}`).left - btn(`shape:lfo${n}`).left),
    'LFO rate LED level with the sine LED': [1, 2].map((n) => box(q(`[aria-label='LFO ${n}'] .vb-rate-led`)).top - box(q(`[aria-label='LFO ${n}'] .vb-shapes .vb-led`)).top),
    'MASTER VOLUME level with RATE': dial('volume').top - dial('knob-lfo1-rate').top,
    'TRANSPOSE level with the LFO 2 buttons': btn('transpose:-1').top - btn('menu:lfo2').top,
    'left column on equal gaps': Math.max(...leftGaps) - Math.min(...leftGaps),
    'oscillator WAVE SEL knobs under the SHAPE knobs': [o('1-wave').left - o('1-shape').left, o('2-wave').left - o('2-shape').left],
    'oscillator rows and LFO 1 RATE level with OSC BAL and SUB OSC': [...['1-shape', '2-shape', '2-semitone', '2-detune'].map((k) => o(k).top - dial('knob-osc-balance').top),
      dial('knob-lfo1-rate').top - dial('knob-osc-balance').top, ...['1-wave', '2-wave', '2-fm'].map((k) => o(k).top - dial('knob-sub-osc').top)],
    'SEMITONE above EDIT and SYNC, DETUNE above FM AMOUNT': [cx(o('2-semitone')) - (btn('menu:osc').left + box(q('[data-params="Osc2 Sync"]')).right) / 2, cx(o('2-detune')) - cx(o('2-fm'))],
    'gap LFO 1 to OSCILLATORS as MIX to FILTERS, MIX against OSCILLATORS': [(sec('OSCILLATORS').left - sec('LFO 1').right) - (sec('FILTERS').left - sec('MIX').right), sec('MIX').left - sec('OSCILLATORS').right],
    'ON/OFF centred above the power button': cx(box(q('.vb-power .vb-legend'))) - cx(box(q('#power'))),
    'PART buttons level with the LCD glass': btn('part:-1').top - box(q('.vb-lcd')).top,
    'PARAMETER buttons start where the LCD glass ends': btn('parameter:-1').top - box(q('.vb-lcd')).bottom,
    'MIX and FILTERS end at the PARAMETER buttons': [sec('MIX').bottom - btn('parameter:-1').top, sec('FILTERS').bottom - btn('parameter:-1').top],
    'FILTERS buttons level': Math.max(...tops) - Math.min(...tops),
    'VALUE knob level with the AMPLIFIER knobs': cy(box(q('.vb-value .knob-dial'))) - cy(dial('knob-amp-env-a')),
    'LFO 2 and AMPLIFIER end level': sec('LFO 2').bottom - sec('AMPLIFIER').bottom,
    'LFO, TRANSPOSE, STORE to SINGLE and VALUE / PROGRAM buttons level': ['menu:lfo2', 'store', 'single', 'value:-1'].map((a) => btn(a).top - btn('transpose:-1').top),
    'AMOUNT label ends with the ASSIGN LED': [1, 2].map((n) => box(q(`[aria-label='LFO ${n}'] [data-action^="amount"]`).closest('.vb-control').querySelector('.vb-label')).bottom - box([...document.querySelectorAll(`[aria-label='LFO ${n}'] .vb-dests .vb-led`)].at(-1)).bottom),
    'rate LEDs clear of the tick ring (overlap)': [1, 2].map((n) => { const l = box(q(`[aria-label='LFO ${n}'] .vb-rate-led`)), d = dial(`knob-lfo${n}-rate`); return Math.max(0, d.width / 2 + 5 + 3 - Math.hypot(cx(l) - cx(d), cy(l) - cy(d))); }),
    'mid marks above the tick ring (overlap)': [...document.querySelectorAll('.vb-mid')].map((m) => Math.max(0, box(m).bottom - (box(m.closest('.knob').querySelector('.knob-dial')).top - 5))),
    'section titles centred in their tabs': [...document.querySelectorAll('.vb-tab')].map((t) => { const r = document.createRange(); r.selectNodeContents(t); const tr = r.getBoundingClientRect(), b = box(t); return (tr.left - b.left) - (b.right - tr.right); }),
    'VALUE line from 2px past the VALUE buttons to 2px before the knob ring': [box(q('.vb-value-line')).left - btn('value:1').right - 2, box(q('.vb-value .knob-dial')).left - 5 - box(q('.vb-value-line')).right - 2],
    'AMPLIFIER as wide as FILTERS': sec('AMPLIFIER').width - sec('FILTERS').width,
    'filter ATTACK under CUTOFF 2, RELEASE under SELECT': [f[0] - cx(dial('knob-cutoff2')), f[4] - (btn('select:0').left + btn('select:1').right) / 2],
    'envelope knobs on equal steps': f.slice(1).map((x, i) => x - f[i] - step),
    'AMPLIFIER knobs under the filter envelope': a.map((x, i) => x - f[i]),
  };
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [v].flat().map((x) => Math.round(x * 10) / 10)]));
}"""


def check(page, url, out: Path, rom: Path | None):
    result = {}
    page.goto(url)
    result['controls'] = {
        'knobs': page.locator('.vb-knob').count(),
        'buttons': page.locator('button[data-action]').count(),
        'lamps': page.locator('[data-lamp]').count(),
    }
    assert result['controls']['knobs'] == 32 and result['controls']['buttons'] == 30, result['controls']
    layout = page.evaluate(LAYOUT)
    assert all(abs(v) <= 0.5 for vs in layout.values() for v in vs), layout
    result['layout'] = f'{len(layout)} alignments hold'
    for route, title in [('#/patches', 'Patches'), ('#/presets', 'Presets'), ('#/render', 'Record and render'), ('#/setup', 'Firmware and MIDI'),
                         ('#/guide', 'How the Vaccine B is used'), ('#/nowhere', None), ('#/', 'Play it like the hardware')]:
        page.click(f'a[href="{route}"]') if route != '#/nowhere' else page.goto(url + route)
        visible = page.locator('[data-view]:not([hidden])')
        expect(visible).to_have_count(1)
        if title:
            expect(visible.locator('.card-title')).to_have_text(title)
        else:
            expect(visible).to_contain_text('No such page')
    result['routes'] = 7
    # MASTER VOLUME draws the stored volume after a reload (it drew 0 while the gain played the stored 96).
    assert knob(page, 'volume') == 96
    page.locator('#volume').focus()
    page.keyboard.press('Home')
    for _ in range(50):
        page.keyboard.press('ArrowUp')
    page.reload()
    until(page, lambda: knob(page, 'volume') == 50, 'stored volume on the knob')
    page.locator('#volume').focus()
    page.keyboard.press('End')
    for _ in range(31):
        page.keyboard.press('ArrowDown')
    assert knob(page, 'volume') == 96
    # Without an image of the user's, POWER boots the bundled free firmware.
    page.click('a[href="#/setup"]')
    expect(page.locator('#firmware-name')).to_have_text('Bundled free firmware')
    page.click('a[href="#/"]')
    page.click('#power')
    # VERIFIED: the slot shows some 8 ms before the patch's name is read (probe 2026-12-14), so wait for the name too.
    until(page, lambda: page.get_attribute('#instrument', 'data-power') == 'on' and 'SINGLE' in lcd(page) and lcd(page).partition('/')[2].strip(), 'power on', 90)
    expect(page.locator('#status')).to_contain_text('On · Bundled free firmware')
    boot = lcd(page)
    result['display'] = boot
    assert 'vb-lit' in lit(page, 'single'), 'SINGLE LED lit'

    # A knob edits its parameter: the display names it and its value, and the edit buffer holds it (read back below).
    cutoff = page.locator('#knob-cutoff')
    cutoff.focus(); cutoff.press('Home')
    until(page, lambda: lcd(page).startswith('Cutoff') and lcd(page).rstrip().endswith('0'), 'cutoff at 0')
    cutoff.press('End')
    until(page, lambda: lcd(page).rstrip().endswith('127'), 'cutoff at 127')
    result['knobDisplay'] = lcd(page)
    until(page, lambda: lcd(page) == boot, 'the display returns to the patch')

    # Buttons step their LEDs: filter 1 mode, filter routing, LFO 1 shape.
    for action, specs in (('cycle', [f'is:Filter1 Mode:{i}' for i in range(4)]), ('shape:lfo1', [f'is:Lfo1 Shape:{i}' for i in range(4)])):
        before = [('vb-lit' in lit(page, s)) for s in specs]
        page.locator(f'button[data-action="{action}"]').first.click()
        until(page, lambda: [('vb-lit' in lit(page, s)) for s in specs] != before, f'{action} LEDs')
    # FILTER SELECT: filter 2, then both.
    click(page, 'select:1')
    until(page, lambda: 'vb-lit' in lit(page, 'select:1') and 'vb-lit' not in lit(page, 'select:0'), 'filter 2 selected')
    click(page, 'select:1')
    until(page, lambda: 'vb-lit' in lit(page, 'select:0') and 'vb-lit' in lit(page, 'select:1'), 'both filters selected')
    # A menu: the filter EDIT menu opens, PARAMETER steps, VALUE edits, SINGLE leaves.
    click(page, 'menu:filter')
    until(page, lambda: lcd(page).startswith('Saturation Curve') and 'vb-lit' in lit(page, 'menu:filter'), 'filter menu')
    click(page, 'parameter:1')
    until(page, lambda: lcd(page).startswith('Filter1 Env Pol'), 'next menu parameter')
    before = lcd(page)
    click(page, 'value:1' if 'Negative' in before else 'value:-1')
    until(page, lambda: lcd(page) != before, 'VALUE edits the menu parameter')
    click(page, 'single')
    until(page, lambda: 'SINGLE' in lcd(page), 'SINGLE leaves the menu')
    # LFO AMOUNT: the edited destination flashes.
    click(page, 'amount:lfo1')
    until(page, lambda: 'vb-flash' in lit(page, 'dest:lfo1:0'), 'LFO 1 amount destination flashes')
    click(page, 'single')
    # DEFINABLE 1 stands at its destination's value: assign Patch Volume in the CTRL menu with the VALUE knob (which
    # stands at the parameter it edits), then compare with Patch Volume in the EDIT menu.
    click(page, 'menu:ctrl')
    for _ in range(12):
        click(page, 'parameter:1')
    until(page, lambda: lcd(page).startswith('Soft Knob-1'), 'Soft Knob-1 in the CTRL menu')
    value = page.locator('#knob-value')
    value.focus()
    value.press('Home')
    for _ in range(15):
        value.press('ArrowUp')
    until(page, lambda: 'PatchVolume' in lcd(page), 'Soft Knob-1 to Patch Volume')
    assert knob(page, 'knob-value') == 15
    click(page, 'menu:edit')
    until(page, lambda: lcd(page).startswith('Patch Volume'), 'Patch Volume in the EDIT menu')
    patch_volume = int(lcd(page).split()[-1])
    assert knob(page, 'knob-value') == patch_volume
    click(page, 'single')
    until(page, lambda: knob(page, 'knob-definable1') == patch_volume, 'DEFINABLE 1 at Patch Volume')
    # VALUE + selects the next program, PARAMETER > the next bank; the VALUE knob stands at the program.
    assert knob(page, 'knob-value') == 0
    click(page, 'value:1')
    until(page, lambda: 'A001' in lcd(page), 'next program')
    until(page, lambda: knob(page, 'knob-value') == 1, 'VALUE at program 1')
    click(page, 'parameter:1')
    until(page, lambda: 'B001' in lcd(page), 'next bank')
    result['programs'] = lcd(page)
    # STORE: the store page, then the edit buffer into RAM bank B.
    click(page, 'store')
    until(page, lambda: lcd(page).startswith('STORE TO'), 'store page')
    click(page, 'store')
    until(page, lambda: lcd(page).startswith('STORED'), 'stored')
    # TRANSPOSE moves its LEDs.
    leds = lambda: [('vb-lit' in lit(page, f'transpose:{o}')) for o in (-2, -1, 0, 1, 2)]
    before = leds()
    click(page, 'transpose:1')
    until(page, lambda: leds() != before, 'transpose LEDs')

    # Keys: a held key sounds.
    key = page.locator('.jp-key[data-note="60"]')
    box = key.bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] * 0.8)
    page.mouse.down()
    page.wait_for_timeout(700)
    played = level(page)
    page.mouse.up()
    assert played['peak'] > 0.01, played
    page.keyboard.press('KeyX')
    expect(page.locator('#octave')).to_have_text('+1')
    page.keyboard.press('KeyZ')
    expect(page.locator('#octave')).to_have_text('0')
    result['keyPeak'] = round(played['peak'], 4)

    # MIDI input is on by default: note 64 on channel 3 from the stand-in keyboard plays; None ignores it.
    until(page, lambda: page.evaluate('globalThis.__midiAsked') == 1, 'MIDI access asked at power-on')
    note = lambda: (page.evaluate('globalThis.__midiSend([0x92, 64, 100])'), page.wait_for_timeout(500), page.evaluate('globalThis.__midiSend([0x82, 64, 0])'))
    heard = take_messages(page, note)
    page.click('a[href="#/setup"]')
    expect(page.locator('#midi-status')).to_contain_text('1 input')
    page.select_option('#midi-input', 'off')
    ignored = take_messages(page, note)
    page.click('a[href="#/setup"]')
    page.select_option('#midi-input', '')
    assert (heard, ignored) == (2, 0), (heard, ignored)
    result['midi'] = 'on by default: note 64 on channel 3 reached the instrument; None ignores it'

    # The patch list: bank A's names (the free firmware's own singles), and choosing one plays it.
    page.click('a[href="#/patches"]')
    started = page.evaluate('performance.now()')
    page.click('[data-bank="1"]')
    expect(page.locator('#patch-list [data-program="0"]')).to_contain_text('A000', timeout=60000)
    result['bankReadMs'] = round(page.evaluate('performance.now()') - started)
    expect(page.locator('#patch-list [data-program]')).to_have_count(128)
    distinct = len(set(page.locator('#patch-list [data-program]').all_inner_texts()))
    assert distinct == 128, distinct  # each entry carries its own slot number
    names = {(t.split(None, 1) + [''])[1] for t in page.locator('#patch-list [data-program]').all_inner_texts()}
    assert len(names) > 100, len(names)
    result['bankNames'] = len(names)
    name = page.locator('#patch-list [data-program="5"]').inner_text().split(' ', 1)[1].strip()
    page.click('#patch-list [data-program="5"]')
    until(page, lambda: 'A005' in lcd(page) and name in lcd(page), 'patch A005 plays')
    result['patch'] = lcd(page)

    # Presets: the cutoff turned up is in the stored edit buffer; store, change the sound, load back, export, import.
    page.click('a[href="#/"]')
    cutoff.focus(); cutoff.press('End')
    page.wait_for_timeout(300)
    page.click('a[href="#/presets"]')
    page.fill('#preset-name', 'E2E Bass')
    page.click('#preset-store')
    expect(page.locator('#preset-list input[data-id]')).to_have_count(1)
    stored = page.evaluate("JSON.parse(localStorage.getItem('defuss-vaccine-b:presets')).value.presets[0]")
    assert stored['name'] == 'E2E Bass' and len(stored['single']) == 256 and stored['single'][40] == 127, stored['name']
    click(page, 'value:1')
    until(page, lambda: 'A006' in lcd(page), 'another patch')
    page.click('#preset-list [data-action="load"]')
    expect(page.locator('#preset-message')).to_contain_text('Loaded')
    until(page, lambda: 'E2E Bass' in lcd(page), 'the preset plays under its name')
    with page.expect_download() as download:
        page.click('#preset-export-all')
    syx = out / 'vaccine-b-presets.syx'
    download.value.save_as(syx)
    data = syx.read_bytes()
    assert data[0] == 0xF0 and len(data) == 267 and data[6] == 0x10, len(data)
    page.set_input_files('#preset-import', str(syx))
    expect(page.locator('#preset-list input[data-id]')).to_have_count(2)
    result['presets'] = {'stored': 1, 'exportedBytes': len(data), 'imported': 1}

    # Record a take and render it offline to WAV.
    page.click('a[href="#/render"]')
    page.click('#record')
    page.wait_for_timeout(200)
    for n in (60, 64, 67):
        box = page.locator(f'.jp-key[data-note="{n}"]').bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] * 0.85)
        page.mouse.down(); page.wait_for_timeout(350); page.mouse.up(); page.wait_for_timeout(100)
    page.click('#record')
    expect(page.locator('#take-info')).to_contain_text('Take:')
    page.select_option('#sample-rate', '44100')
    page.fill('#tail', '1'); page.locator('#tail').dispatch_event('change')
    page.click('#render-wav')
    expect(page.locator('#render-result')).to_be_visible(timeout=180000)
    with page.expect_download() as download:
        page.click('#render-download')
    wav = out / 'vaccine-b-take.wav'
    download.value.save_as(wav)
    head = wav.read_bytes()
    assert head[:4] == b'RIFF' and head[8:12] == b'WAVE' and struct.unpack('<I', head[24:28])[0] == 44100
    samples = struct.unpack(f'<{(len(head) - 44) // 2}h', head[44:44 + (len(head) - 44) // 2 * 2])
    peak = max(abs(s) for s in samples) / 32768
    assert peak > 0.01, peak
    result['render'] = {'seconds': round((len(head) - 44) / 4 / 44100, 2), 'peak': round(peak, 4)}

    # Your own image: it boots in place of the free firmware, as a listed release (no 'unverified' mark), and plays;
    # forgetting it brings the free one back.
    if rom:
        page.click('a[href="#/setup"]')
        page.set_input_files('#firmware-file', str(rom))
        until(page, lambda: page.inner_text('#firmware-name') == rom.name, 'firmware name')
        until(page, lambda: page.get_attribute('#instrument', 'data-power') == 'on' and 'SINGLE' in lcd(page)
              and page.inner_text('#status').strip() == f'On · {rom.name}', 'reboot on your image', 90)
        page.click('a[href="#/"]')
        key = page.locator('.jp-key[data-note="60"]')
        box = key.bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] * 0.8)
        page.mouse.down()
        page.wait_for_timeout(700)
        played = level(page)
        page.mouse.up()
        assert played['peak'] > 0.01, played
        result['userFirmware'] = {'name': page.inner_text('#firmware-name'), 'display': lcd(page), 'keyPeak': round(played['peak'], 4)}
        page.click('a[href="#/setup"]')
        page.click('#firmware-forget')
        until(page, lambda: page.inner_text('#firmware-name') == 'Bundled free firmware', 'forget firmware')
        until(page, lambda: page.get_attribute('#instrument', 'data-power') == 'on' and 'On · Bundled free firmware' in page.inner_text('#status'),
              'reboot on the free firmware', 90)
    page.click('#power')
    until(page, lambda: page.get_attribute('#instrument', 'data-power') == 'off', 'power off')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--firmware', type=Path, help='your own 512 KiB Virus B flash image, the original release (optional)')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(['node', 'scripts/serve.mjs', '--port', '0'], cwd=ROOT, text=True, stdout=subprocess.PIPE)
    try:
        line = proc.stdout.readline()
        site = next((f[5:] for f in line.split() if f.startswith('site=')), '')
        if not site.startswith('http://127.0.0.1:'):
            raise RuntimeError(f'server failed to start: {line}')
        url = site.removesuffix('jl8000/') + 'vaccine_b/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=args.chromium)
            context = browser.new_context(viewport={'width': 1560, 'height': 1100}, accept_downloads=True)
            page = context.new_page()
            page.add_init_script(TAP)
            page.add_init_script(MIDI)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            result = check(page, url, args.out, args.firmware if args.firmware and args.firmware.exists() else None)
            page.screenshot(path=str(args.out / 'vaccine-b-site.png'), full_page=True)
            assert not errors, errors
            result['chromium'] = browser.version
            (args.out / 'vaccine-b-site.json').write_text(json.dumps(result, indent=2) + '\n')
            print(json.dumps(result))
            browser.close()
    finally:
        proc.terminate()


if __name__ == '__main__':
    main()
