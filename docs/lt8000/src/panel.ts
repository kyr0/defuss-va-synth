/**
 * The LT-8000 front panel as markup: every section, knob, slider, button and LED of the owner's manual's panel
 * drawing (p.10-11), in the instrument's own arrangement. Each control names what drives the emulated board:
 *  - data-switch: the switch code the panel scan reads (vendor/gearmulator jeLib/je8086devices.h SwitchType);
 *  - data-fader: the A/D channel of a pot (FaderType), sent as 0-1023;
 *  - data-param: where the pot's value lives in the temporary performance, so the page can show it
 *    (p.122-123: "p:<offset>" in the panel-selected part's patch, "tempo", "lfo2" for the depth LFO 2 DEPTH edits);
 *  - data-led: the LED numbers a lamp shows (protocol.ts LED_PLACE); several numbers light it in steps.
 * Knobs are defuss-shadcn knobs (a native range input under a drawn dial), sliders defuss-shadcn sliders.
 * VERIFIED: browser_check.py counts 23 knobs, 16 sliders, 43 buttons and 62 lamps; the lamps cover LED numbers 0-69
 * (number 70 has no known lamp).
 */

type Pot = { id: string; label: string; fader: number; param: string; min?: number; max?: number; origin?: number; marks?: [string, string]; aria?: string };

/** Text for markup: an attribute value or element content. */
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const attr = escapeHtml;
const text = (s: string) => attr(s).replace(/\n/g, '<br>');

export function knob(p: Pot, size = 'sm'): string {
  const min = p.min ?? 0, max = p.max ?? 127, origin = p.origin ?? min;
  return `<div class="knob jp-knob" data-size="${size}" data-origin="${origin}" data-default="${origin}"${p.marks ? ` data-marks="${attr(p.marks.join('|'))}"` : ''}>
  <input class="knob-input" type="range" id="pot-${p.id}" name="${p.id}" min="${min}" max="${max}" step="1" value="${origin}" data-fader="${p.fader}" data-param="${p.param}" aria-label="${attr(p.aria ?? p.label.replace(/\n/g, ' '))}" />
  <label class="knob-label" for="pot-${p.id}">${text(p.label)}</label>
  <output class="knob-value" for="pot-${p.id}">${origin}</output>${p.marks ? `<span class="jp-marks" aria-hidden="true"><span>${text(p.marks[0])}</span><span>${text(p.marks[1])}</span></span>` : ''}
</div>`;
}
export function slider(p: Pot): string {
  return `<div class="jp-fader">
  <label class="jp-label" for="pot-${p.id}">${text(p.label)}</label>
  <div class="jp-slot"><input class="slider" type="range" data-orientation="vertical" id="pot-${p.id}" name="${p.id}" min="0" max="127" step="1" value="0" data-fader="${p.fader}" data-param="${p.param}" aria-label="${attr(p.aria ?? p.label.replace(/\n/g, ' '))}" /></div>
</div>`;
}
type Btn = { code: number; label?: string; aria: string; led?: number[]; shift?: string; sub?: string; wide?: boolean };
export function btn(b: Btn): string {
  return `<div class="jp-control${b.wide ? ' jp-wide' : ''}">${b.shift ? `<span class="jp-shift">${text(b.shift)}</span>` : ''}${b.label ? `<span class="jp-label">${text(b.label)}</span>` : ''}
  <button type="button" class="jp-btn" data-switch="${b.code}" aria-label="${attr(b.aria)}">${b.led ? `<span class="jp-lamp" data-led="${b.led.join(' ')}"></span>` : ''}</button>${b.sub ? `<span class="jp-sub">${text(b.sub)}</span>` : ''}
</div>`;
}
/** A column of LEDs beside a selector button, each with its label or waveform. */
export const leds = (items: [number[], string][], cls = '') =>
  `<ul class="jp-leds ${cls}">${items.map(([n, label]) => `<li><span class="jp-led" data-led="${n.join(' ')}"></span>${label}</li>`).join('')}</ul>`;
const wave = (d: string, name: string) => `<svg class="jp-wave" viewBox="0 0 14 8" role="img" aria-label="${name}"><path d="${d}" /></svg>`;
const W = {
  tri: wave('M0 6 3.5 1 7 6 10.5 1 14 6', 'triangle'),
  saw: wave('M0 7 6 1V7L12 1V7', 'sawtooth'),
  sqr: wave('M0 7V1H6V7H12V1H14', 'square'),
  sh: wave('M0 5H2V2H4V6H6V3H8V5H10V1H12V4H14', 'sample and hold'),
  pulse: wave('M0 7V1H3V7H8V1H11V7H14', 'pulse'),
};
const sec = (area: string, title: string, body: string, cls = '') =>
  `<section class="jp-sec ${cls}" style="grid-area:${area}" aria-label="${attr(title)}"><h2 class="jp-tab">${attr(title)}</h2><div class="jp-body">${body}</div></section>`;
const row = (body: string, cls = '') => `<div class="jp-row ${cls}">${body}</div>`;
const group = (title: string, body: string, cls = '') => `<div class="jp-group ${cls}"><span class="jp-group-title">${attr(title)}</span>${row(body)}</div>`;
const env = (letters: string) => `<svg class="jp-env" viewBox="0 0 100 14" aria-hidden="true"><path d="${letters.length === 2 ? 'M2 13 30 2 98 13' : 'M2 13 18 2 40 8H70L98 13'}" /></svg>`;

const p = (offset: number) => `p:${offset}`;
const BI = { origin: 64 };

export const SWITCH = { exit: 67, write: 75, perform: 72, upper: 128, lower: 136, valueUp: 80, valueDown: 88 } as const;
/** Number buttons 1-8 by their switch codes. */
export const NUMBERS = [89, 81, 73, 90, 82, 74, 91, 83];

const lfo1 = sec('lfo1', 'LFO 1',
  row(btn({ code: 142, label: 'WAVEFORM', aria: 'LFO 1 waveform' }) + leds([[[0], W.tri], [[1], W.saw], [[2], W.sqr], [[3], W.sh]])) +
  row(knob({ id: 'lfo1-rate', label: 'RATE', fader: 56, param: p(0x11), aria: 'LFO 1 rate' }) + knob({ id: 'lfo1-fade', label: 'FADE', fader: 57, param: p(0x12), aria: 'LFO 1 fade' })));

const oscCommon = sec('osccommon', 'OSC COMMON',
  `<div class="jp-grid jp-osccommon">` +
  btn({ code: 141, label: 'RING', aria: 'Ring modulation', led: [4] }) +
  `<div class="jp-pair">${btn({ code: 140, label: 'LFO 1 & ENV\nDESTINATION', aria: 'LFO 1 and envelope destination' })}${leds([[[5], 'OSC 1+2'], [[6], 'OSC 2']], 'jp-bracket')}<span class="jp-bracket-label">X-MOD<br>DEPTH</span></div>` +
  knob({ id: 'osc-env-depth', label: 'ENV DEPTH', fader: 61, param: p(0x1b), ...BI, aria: 'Pitch envelope depth' }) +
  knob({ id: 'osc-balance', label: 'OSC\nBALANCE', fader: 58, param: p(0x17), ...BI, marks: ['OSC 1', 'OSC 2'], aria: 'Oscillator balance' }) +
  knob({ id: 'xmod-depth', label: 'X-MOD\nDEPTH', fader: 59, param: p(0x16), aria: 'Cross modulation depth' }) +
  knob({ id: 'osc-lfo1-depth', label: 'LFO 1 DEPTH', fader: 60, param: p(0x19), ...BI, marks: ['−', '+'], aria: 'Pitch LFO 1 depth' }) +
  `<div class="jp-env-pair">${env('AD')}${row(slider({ id: 'pitch-a', label: 'A', fader: 62, param: p(0x1c), aria: 'Pitch envelope attack' }) + slider({ id: 'pitch-d', label: 'D', fader: 63, param: p(0x1d), aria: 'Pitch envelope decay' }))}</div>` +
  `</div>`);

const OSC1_WAVES: [string, string, string][] = [
  ['SUPER SAW', 'DETUNE', 'MIX'], ['TRIANGLE MOD', 'OFFSET', 'LFO 1 DEPTH'], ['NOISE', 'CUTOFF FREQ', 'RESONANCE'],
  ['FEEDBACK OSC', 'HARMONICS', 'FEEDBACK AMOUNT'], [W.pulse, 'PW', 'PWM DEPTH'], [W.saw, 'SHAPE', 'LFO 1 DEPTH'], [W.tri, '', ''],
];
const osc1 = sec('osc1', 'OSC 1',
  `<table class="jp-wavetable"><thead><tr><th></th><th>CTRL 1</th><th>CTRL 2</th></tr></thead><tbody>${OSC1_WAVES.map(([w, c1, c2], i) =>
    `<tr><td><span class="jp-led" data-led="${7 + i}"></span>${w}</td><td>${c1}</td><td>${c2}</td></tr>`).join('')}</tbody></table>` +
  row(btn({ code: 139, label: 'WAVEFORM', aria: 'Oscillator 1 waveform' }) +
    slider({ id: 'osc1-ctrl1', label: '', fader: 44, param: p(0x1f), aria: 'Oscillator 1 control 1' }) +
    slider({ id: 'osc1-ctrl2', label: '', fader: 40, param: p(0x20), aria: 'Oscillator 1 control 2' }), 'jp-osc1-controls'));

const osc2 = sec('osc2', 'OSC 2',
  `<div class="jp-grid jp-osc2">` +
  knob({ id: 'osc2-range', label: 'RANGE', fader: 16, param: p(0x23), min: 0, max: 50, origin: 25, marks: ['−WIDE', '+WIDE'], aria: 'Oscillator 2 range' }) +
  btn({ code: 64, label: 'SYNC', aria: 'Oscillator sync', led: [14] }) +
  `<div class="jp-pair">${btn({ code: 65, label: 'WAVEFORM', aria: 'Oscillator 2 waveform' })}${leds([[[15], W.pulse], [[16], W.saw], [[17], W.tri]])}</div>` +
  knob({ id: 'osc2-fine', label: 'FINE/\nWIDE', fader: 46, param: p(0x24), min: 0, max: 100, origin: 50, aria: 'Oscillator 2 fine or wide tune' }) +
  slider({ id: 'osc2-pw', label: 'PULSE\nWIDTH', fader: 19, param: p(0x25), aria: 'Oscillator 2 pulse width' }) +
  slider({ id: 'osc2-pwm', label: 'PWM\nDEPTH', fader: 17, param: p(0x26), aria: 'Oscillator 2 PWM depth' }) +
  `</div>`);

const filter = sec('filter', 'FILTER',
  `<div class="jp-grid jp-filter">` +
  btn({ code: 84, label: '−12dB\n−24dB', aria: 'Filter slope', led: [18] }) +
  `<div class="jp-pair">${btn({ code: 92, label: 'TYPE', aria: 'Filter type' })}${leds([[[19], 'HPF'], [[20], 'BPF'], [[21], 'LPF']])}</div>` +
  knob({ id: 'key-follow', label: 'KEY FOLLOW', fader: 34, param: p(0x2b), ...BI, marks: ['−', '+'], aria: 'Cutoff key follow' }) +
  knob({ id: 'filter-lfo1', label: 'LFO 1 DEPTH', fader: 33, param: p(0x2c), ...BI, marks: ['−', '+'], aria: 'Filter LFO 1 depth' }) +
  knob({ id: 'filter-env-depth', label: 'ENV DEPTH', fader: 32, param: p(0x2e), ...BI, aria: 'Filter envelope depth' }) +
  `<div class="jp-cutres">${row(slider({ id: 'cutoff', label: 'CUTOFF\nFREQ', fader: 21, param: p(0x29), aria: 'Cutoff frequency' }) + slider({ id: 'resonance', label: 'RESONANCE', fader: 18, param: p(0x2a), aria: 'Resonance' }))}</div>` +
  `<div class="jp-env-pair">${env('ADSR')}${row(['A', 'D', 'S', 'R'].map((l, i) => slider({ id: `filter-${l.toLowerCase()}`, label: l, fader: [23, 27, 25, 26][i]!, param: p(0x2f + i), aria: `Filter envelope ${['attack', 'decay', 'sustain', 'release'][i]}` })).join(''))}</div>` +
  `</div>`);

const amp = sec('amp', 'AMP',
  `<div class="jp-grid jp-amp">` +
  knob({ id: 'amp-lfo1', label: 'LFO 1 DEPTH\n/PAN', fader: 37, param: p(0x34), ...BI, marks: ['L−', '+R'], aria: 'Amplifier LFO 1 depth or pan' }) +
  btn({ code: 66, label: 'AUTO/\nMANUAL', aria: 'Pan mode', led: [22, 23, 24] }) +
  knob({ id: 'amp-level', label: 'LEVEL', fader: 35, param: p(0x33), aria: 'Amplifier level' }) +
  `<div class="jp-env-pair">${env('ADSR')}${row(['A', 'D', 'S', 'R'].map((l, i) => slider({ id: `amp-${l.toLowerCase()}`, label: l, fader: [29, 36, 38, 39][i]!, param: p(0x36 + i), aria: `Amplifier envelope ${['attack', 'decay', 'sustain', 'release'][i]}` })).join(''))}</div>` +
  `</div>`);

const volume = sec('volume', 'VOLUME',
  `<div class="knob jp-knob" data-size="sm" data-origin="0" data-default="96"><input class="knob-input" type="range" id="volume" name="volume" min="0" max="127" step="1" value="96" aria-label="Volume" /><output class="knob-value" for="volume">96</output></div>`);

const arp = sec('arp', 'ARPEGGIATOR/RPS',
  `<div class="jp-grid jp-arp">` +
  knob({ id: 'tempo', label: 'TEMPO', fader: 48, param: 'tempo', min: 20, max: 250, origin: 120, marks: ['20', '250'], aria: 'Tempo' }) +
  `<div class="jp-pair">${btn({ code: 134, label: 'MODE', aria: 'Arpeggio mode' })}${leds([[[25], 'UP'], [[26], 'DOWN'], [[27], 'RND']], 'jp-rps')}<span class="jp-bracket-label">RPS</span></div>` +
  btn({ code: 133, label: 'ON/OFF', aria: 'Arpeggiator on or off', led: [28] }) +
  `<div class="jp-pair">${btn({ code: 132, label: 'RANGE', aria: 'Arpeggio octave range' })}${leds([[[29], '1 OCT'], [[30], '2 OCT'], [[31], '3 OCT'], [[32], '4 OCT']])}</div>` +
  `<div class="jp-rom-play">${row(btn({ code: 131, label: 'ARP HOLD', aria: 'Arpeggio hold', led: [33] }) + btn({ code: 130, label: '● REC', aria: 'Pattern record', led: [34] }))}<span class="jp-under">ROM PLAY</span></div>` +
  `</div>`);

const motion = sec('motion', 'MOTION\nCONTROL',
  btn({ code: 138, label: '1', aria: 'Motion control 1', led: [35] }) + btn({ code: 137, label: '2', aria: 'Motion control 2', led: [36] }), 'jp-dashed');

const keyPanel = sec('keypanel', 'KEY & PANEL',
  `<div class="jp-pair">${btn({ code: 129, label: 'KEY MODE', aria: 'Key mode' })}${leds([[[37], 'SINGLE'], [[38], 'DUAL'], [[39], 'SPLIT']])}</div>` +
  group('PANEL SELECT', btn({ code: 136, label: 'LOWER', aria: 'Panel select lower', led: [41] }) + btn({ code: 128, label: 'UPPER', aria: 'Panel select upper', led: [40] })));

const NUMBER_LABELS: [string, string][] = [
  ['PFM COMMON', 'LOOP LENGTH'], ['PFM PART', 'QUANTIZE'], ['INDIV TRIG', 'GATE TIME'], ['MIDI PRM', 'METRONOME'],
  ['MIDI SW', 'ERASE'], ['SETUP', 'CLEAR'], ['INIT/UTIL', ''], ['EFFECTS', ''],
];
const display = sec('display', '',
  `<div class="jp-display">` +
  `<div class="jp-dashbox">${group('BANK/VALUE', btn({ code: 88, label: 'DOWN', aria: 'Bank or value down' }) + btn({ code: 80, label: 'UP', aria: 'Bank or value up' }))}</div>` +
  btn({ code: 72, label: 'PERFORM\n/PATCH', aria: 'Perform or patch', led: [42], sub: 'NAME' }) +
  `<div class="jp-lcd-frame"><canvas id="lcd" class="jp-lcd" width="398" height="104" role="img" aria-label="Display"></canvas><output id="lcd-text" class="sr-only" aria-live="polite"></output></div>` +
  `<div class="jp-manual">${row(btn({ code: 67, label: 'EXIT', shift: 'SHIFT', aria: 'Shift or exit' }) + btn({ code: 75, label: 'WRITE', aria: 'Write' }))}<span class="jp-under">MANUAL</span></div>` +
  `<div class="jp-numbers">${NUMBERS.map((code, i) => btn({ code, shift: NUMBER_LABELS[i]![0], label: NUMBER_LABELS[i]![1], aria: `Number ${i + 1}`, led: [43 + i], sub: String(i + 1) })).join('')}</div>` +
  `</div>`, 'jp-bare');

const effects = sec('effects', 'EFFECTS',
  group('TONE CONTROL', knob({ id: 'bass', label: 'BASS', fader: 20, param: p(0x3b), ...BI, marks: ['−', '+'], aria: 'Bass' }) + knob({ id: 'treble', label: 'TREBLE', fader: 22, param: p(0x3c), ...BI, marks: ['−', '+'], aria: 'Treble' })) +
  group('CHORUS', knob({ id: 'chorus', label: 'LEVEL', fader: 24, param: p(0x3e), aria: 'Chorus level' })) +
  group('DELAY', knob({ id: 'delay-time', label: 'TIME', fader: 28, param: p(0x40), aria: 'Delay time' }) + knob({ id: 'delay-feedback', label: 'FEEDBACK', fader: 30, param: p(0x41), aria: 'Delay feedback' }) + knob({ id: 'delay-level', label: 'LEVEL', fader: 31, param: p(0x42), aria: 'Delay level' })));

const controller = sec('controller', 'CONTROLLER',
  btn({ code: 162, label: 'RIBBON\nASSIGN', aria: 'Ribbon assign', led: [51] }) + btn({ code: 170, label: 'VELOCITY\nASSIGN', aria: 'Velocity assign', led: [52] }) + btn({ code: 176, label: 'BEND\nRANGE', aria: 'Bend range', led: [53] }), 'jp-light');
const lfo2 = sec('lfo2', 'LFO 2',
  row(knob({ id: 'lfo2-rate', label: 'RATE', fader: 51, param: p(0x13), aria: 'LFO 2 rate' }) + knob({ id: 'lfo2-depth', label: 'DEPTH', fader: 50, param: 'lfo2', ...BI, marks: ['−', '+'], aria: 'LFO 2 depth' })) +
  `<div class="jp-pair">${btn({ code: 186, label: 'DEPTH\nSELECT', aria: 'LFO 2 depth select' })}${leds([[[54], 'PITCH'], [[55], 'FILTER'], [[56], 'AMP']])}</div>`, 'jp-light');
const keyboard = sec('keyboard', 'KEYBOARD',
  `<div class="jp-grid jp-kbd">` +
  knob({ id: 'porta-time', label: 'TIME', fader: 49, param: p(0x46), aria: 'Portamento time' }) +
  btn({ code: 178, label: 'VELOCITY', aria: 'Velocity', led: [57] }) +
  btn({ code: 160, label: 'PORTAMENTO', aria: 'Portamento', led: [58] }) +
  btn({ code: 168, label: 'MONO', shift: 'LEGATO', aria: 'Mono, shifted legato', led: [59, 60, 61] }) +
  `<div class="jp-oct">${group('OSC SHIFT', btn({ code: 169, label: '−OCT', aria: 'Octave down', led: [65, 66, 67] }) + btn({ code: 161, label: '+OCT', aria: 'Octave up', led: [62, 63, 64] }))}<span class="jp-shift jp-shift-wide">KEYBOARD SHIFT</span></div>` +
  `</div>`, 'jp-light');

/** The whole panel: the left end (controllers, lever, ribbon buttons) and the main panel above the keys. */
export function panelMarkup(): string {
  return `<div class="jp-left">
  <div class="jp-brand"><span class="jp-brand-small">defuss</span><span class="jp-brand-model">LT-8000</span><span class="jp-brand-sub">ANALOG MODELING SYNTHESIZER · emulated</span></div>
  <div class="jp-left-panel">${controller}${lfo2}${keyboard}<p class="jp-mod-caption">MODULATION (LFO 2) ▲</p></div>
  <div class="jp-lever-row">
    <div class="jp-lever" id="lever" role="group" aria-label="Pitch bend and modulation lever">
      <input type="range" id="bend" min="-8192" max="8191" value="0" aria-label="Pitch bend" />
      <input type="range" id="modulation" min="0" max="127" value="0" aria-label="Modulation (LFO 2)" />
      <span class="jp-lever-knob" aria-hidden="true"></span>
    </div>
    <div class="jp-ribbon-buttons">${group('RIBBON CONTROLLER', btn({ code: 177, label: 'RELATIVE', aria: 'Ribbon relative', led: [68] }) + btn({ code: 185, label: 'HOLD', aria: 'Ribbon hold', led: [69] }))}</div>
  </div>
</div>
<div class="jp-main">
  <div class="jp-top">${lfo1}${oscCommon}${osc1}${osc2}${filter}${amp}</div>
  <div class="jp-bottom">${volume}${arp}${motion}${keyPanel}${display}${effects}</div>
</div>`;
}
