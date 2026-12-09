import { Button, DRAG_RADIUS, DRAG_TRAVEL, Envelope, Fader, Group, Knob, Leds, Pair, Row, Section, Wave } from './controls.tsx';

/**
 * The JL8000 front panel: every section, knob, slider, button and LED of the owner's manual's panel drawing
 * (p.10-11), in the instrument's own arrangement, and the face that hands their events to the page.
 * VERIFIED: browser_check.py counts 23 knobs, 16 sliders, 43 buttons and 62 lamps; the lamps cover LED numbers 0-69
 * (number 70 has no known lamp).
 */

const p = (offset: number) => `p:${offset}`;
const BI = { origin: 64 };

export const SWITCH = { exit: 67, write: 75, perform: 72, upper: 128, lower: 136, valueUp: 80, valueDown: 88 } as const;
/** Number buttons 1-8 by their switch codes. */
export const NUMBERS = [89, 81, 73, 90, 82, 74, 91, 83];

const Lfo1 = () => (
  <Section area="lfo1" title="LFO 1">
    <Row><Button code={142} label="WAVEFORM" aria="LFO 1 waveform" /><Leds items={[[[0], <Wave.tri />], [[1], <Wave.saw />], [[2], <Wave.sqr />], [[3], <Wave.sh />]]} /></Row>
    <Row>
      <Knob id="lfo1-rate" label="RATE" fader={56} param={p(0x11)} aria="LFO 1 rate" />
      <Knob id="lfo1-fade" label="FADE" fader={57} param={p(0x12)} aria="LFO 1 fade" />
    </Row>
  </Section>
);

const OscCommon = () => (
  <Section area="osccommon" title="OSC COMMON">
    <div class="jp-grid jp-osccommon">
      <Button code={141} label="RING" aria="Ring modulation" led={[4]} />
      <Pair>
        <Button code={140} label={'LFO 1 & ENV\nDESTINATION'} aria="LFO 1 and envelope destination" />
        <Leds class="jp-bracket" items={[[[5], 'OSC 1+2'], [[6], 'OSC 2']]} />
        <span class="jp-bracket-label">X-MOD<br />DEPTH</span>
      </Pair>
      <Knob id="osc-env-depth" label="ENV DEPTH" fader={61} param={p(0x1b)} {...BI} aria="Pitch envelope depth" />
      <Knob id="osc-balance" label={'OSC\nBALANCE'} fader={58} param={p(0x17)} {...BI} marks={['OSC 1', 'OSC 2']} aria="Oscillator balance" />
      <Knob id="xmod-depth" label={'X-MOD\nDEPTH'} fader={59} param={p(0x16)} aria="Cross modulation depth" />
      <Knob id="osc-lfo1-depth" label="LFO 1 DEPTH" fader={60} param={p(0x19)} {...BI} marks={['−', '+']} aria="Pitch LFO 1 depth" />
      <Envelope pots={[
        { id: 'pitch-a', label: 'A', fader: 62, param: p(0x1c), aria: 'Pitch envelope attack' },
        { id: 'pitch-d', label: 'D', fader: 63, param: p(0x1d), aria: 'Pitch envelope decay' },
      ]} />
    </div>
  </Section>
);

const OSC1_WAVES: [unknown, string, string][] = [
  ['SUPER SAW', 'DETUNE', 'MIX'], ['TRIANGLE MOD', 'OFFSET', 'LFO 1 DEPTH'], ['NOISE', 'CUTOFF FREQ', 'RESONANCE'],
  ['FEEDBACK OSC', 'HARMONICS', 'FEEDBACK AMOUNT'], [<Wave.pulse />, 'PW', 'PWM DEPTH'], [<Wave.saw />, 'SHAPE', 'LFO 1 DEPTH'], [<Wave.tri />, '', ''],
];
const Osc1 = () => (
  <Section area="osc1" title="OSC 1">
    <table class="jp-wavetable">
      <thead><tr><th /><th>CTRL 1</th><th>CTRL 2</th></tr></thead>
      <tbody>{OSC1_WAVES.map(([wave, c1, c2], i) => <tr><td><span class="jp-led" data-led={7 + i} />{wave}</td><td>{c1}</td><td>{c2}</td></tr>)}</tbody>
    </table>
    <Row class="jp-osc1-controls">
      <Button code={139} label="WAVEFORM" aria="Oscillator 1 waveform" />
      <Fader id="osc1-ctrl1" label="" fader={44} param={p(0x1f)} aria="Oscillator 1 control 1" />
      <Fader id="osc1-ctrl2" label="" fader={40} param={p(0x20)} aria="Oscillator 1 control 2" />
    </Row>
  </Section>
);

const Osc2 = () => (
  <Section area="osc2" title="OSC 2">
    <div class="jp-grid jp-osc2">
      <Knob id="osc2-range" label="RANGE" fader={16} param={p(0x23)} min={0} max={50} origin={25} marks={['−WIDE', '+WIDE']} aria="Oscillator 2 range" />
      <Button code={64} label="SYNC" aria="Oscillator sync" led={[14]} />
      <Pair><Button code={65} label="WAVEFORM" aria="Oscillator 2 waveform" /><Leds items={[[[15], <Wave.pulse />], [[16], <Wave.saw />], [[17], <Wave.tri />]]} /></Pair>
      <Knob id="osc2-fine" label={'FINE/\nWIDE'} fader={46} param={p(0x24)} min={0} max={100} origin={50} aria="Oscillator 2 fine or wide tune" />
      <Fader id="osc2-pw" label={'PULSE\nWIDTH'} fader={19} param={p(0x25)} aria="Oscillator 2 pulse width" />
      <Fader id="osc2-pwm" label={'PWM\nDEPTH'} fader={17} param={p(0x26)} aria="Oscillator 2 PWM depth" />
    </div>
  </Section>
);

const adsr = (part: string, faders: number[], first: number, aria: string) =>
  ['A', 'D', 'S', 'R'].map((l, i) => ({ id: `${part}-${l.toLowerCase()}`, label: l, fader: faders[i]!, param: p(first + i), aria: `${aria} ${['attack', 'decay', 'sustain', 'release'][i]}` }));

const Filter = () => (
  <Section area="filter" title="FILTER">
    <div class="jp-grid jp-filter">
      <Button code={84} label={'−12dB\n−24dB'} aria="Filter slope" led={[18]} />
      <Pair><Button code={92} label="TYPE" aria="Filter type" /><Leds items={[[[19], 'HPF'], [[20], 'BPF'], [[21], 'LPF']]} /></Pair>
      <Knob id="key-follow" label="KEY FOLLOW" fader={34} param={p(0x2b)} {...BI} marks={['−', '+']} aria="Cutoff key follow" />
      <Knob id="filter-lfo1" label="LFO 1 DEPTH" fader={33} param={p(0x2c)} {...BI} marks={['−', '+']} aria="Filter LFO 1 depth" />
      <Knob id="filter-env-depth" label="ENV DEPTH" fader={32} param={p(0x2e)} {...BI} aria="Filter envelope depth" />
      <div class="jp-cutres"><Row>
        <Fader id="cutoff" label={'CUTOFF\nFREQ'} fader={21} param={p(0x29)} aria="Cutoff frequency" />
        <Fader id="resonance" label="RESONANCE" fader={18} param={p(0x2a)} aria="Resonance" />
      </Row></div>
      <Envelope pots={adsr('filter', [23, 27, 25, 26], 0x2f, 'Filter envelope')} />
    </div>
  </Section>
);

const Amp = () => (
  <Section area="amp" title="AMP">
    <div class="jp-grid jp-amp">
      <Knob id="amp-lfo1" label={'LFO 1 DEPTH\n/PAN'} fader={37} param={p(0x34)} {...BI} marks={['L−', '+R']} aria="Amplifier LFO 1 depth or pan" />
      <Button code={66} label={'AUTO/\nMANUAL'} aria="Pan mode" led={[22, 23, 24]} />
      <Knob id="amp-level" label="LEVEL" fader={35} param={p(0x33)} aria="Amplifier level" />
      <Envelope pots={adsr('amp', [29, 36, 38, 39], 0x36, 'Amplifier envelope')} />
    </div>
  </Section>
);

/** VOLUME is the analog level after the instrument: the page's gain, not a pot the firmware reads. */
const Volume = () => (
  <Section area="volume" title="VOLUME">
    <div class="knob jp-knob" data-size="sm" data-origin="0" data-default="96" data-radius={DRAG_RADIUS} data-travel={DRAG_TRAVEL}>
      <input class="knob-input" type="range" id="volume" name="volume" min="0" max="127" step="1" value="96" aria-label="Volume" />
      <output class="knob-value" for="volume">96</output>
    </div>
  </Section>
);

const Arpeggiator = () => (
  <Section area="arp" title="ARPEGGIATOR/RPS">
    <div class="jp-grid jp-arp">
      <Knob id="tempo" label="TEMPO" fader={48} param="tempo" min={20} max={250} origin={120} marks={['20', '250']} aria="Tempo" />
      <Pair>
        <Button code={134} label="MODE" aria="Arpeggio mode" />
        <Leds class="jp-rps" items={[[[25], 'UP'], [[26], 'DOWN'], [[27], 'RND']]} />
        <span class="jp-bracket-label">RPS</span>
      </Pair>
      <Button code={133} label="ON/OFF" aria="Arpeggiator on or off" led={[28]} />
      <Pair><Button code={132} label="RANGE" aria="Arpeggio octave range" /><Leds items={[[[29], '1 OCT'], [[30], '2 OCT'], [[31], '3 OCT'], [[32], '4 OCT']]} /></Pair>
      <div class="jp-rom-play">
        <Row><Button code={131} label="ARP HOLD" aria="Arpeggio hold" led={[33]} /><Button code={130} label="● REC" aria="Pattern record" led={[34]} /></Row>
        <span class="jp-under">ROM PLAY</span>
      </div>
      {/* MOTION CONTROL is printed as a column of this section, under its own orange heading. */}
      <div class="jp-motion"><h3 class="jp-subtitle">MOTION<br />CONTROL</h3><Button code={138} label="1" aria="Motion control 1" led={[35]} /></div>
      <Button code={137} label="2" aria="Motion control 2" led={[36]} />
    </div>
  </Section>
);

const KeyPanel = () => (
  <Section area="keypanel" title="KEY & PANEL">
    <Pair><Button code={129} label="KEY MODE" aria="Key mode" /><Leds items={[[[37], 'SINGLE'], [[38], 'DUAL'], [[39], 'SPLIT']]} /></Pair>
    <Group title="PANEL SELECT">
      <Button code={136} label="LOWER" aria="Panel select lower" led={[41]} />
      <Button code={128} label="UPPER" aria="Panel select upper" led={[40]} />
    </Group>
  </Section>
);

const NUMBER_LABELS: [string, string][] = [
  ['PFM COMMON', 'LOOP LENGTH'], ['PFM PART', 'QUANTIZE'], ['INDIV TRIG', 'GATE TIME'], ['MIDI PRM', 'METRONOME'],
  ['MIDI SW', 'ERASE'], ['SETUP', 'CLEAR'], ['INIT/UTIL', ''], ['EFFECTS', ''],
];
/** The display block: BANK/VALUE, PERFORM/PATCH, the LCD, SHIFT/EXIT and WRITE, and the number buttons. */
const Display = () => (
  <Section area="display" title="" class="jp-bare">
      <div class="jp-display">
        <Group title="BANK/VALUE">
          <Button code={88} label="DOWN" aria="Bank or value down" />
          <Button code={80} label="UP" aria="Bank or value up" />
        </Group>
        <Button code={72} label={'PERFORM\n/PATCH'} aria="Perform or patch" led={[42]} sub="NAME" />
        <div class="jp-lcd-frame">
          <canvas id="lcd" class="jp-lcd" width="398" height="104" role="img" aria-label="Display" />
          <output id="lcd-text" class="sr-only" aria-live="polite" />
        </div>
        <div class="jp-manual">
          <Row><Button code={67} label="EXIT" shift="SHIFT" aria="Shift or exit" /><Button code={75} label="WRITE" aria="Write" /></Row>
          <span class="jp-under">MANUAL</span>
        </div>
        <div class="jp-numbers">
          {NUMBERS.map((code, i) => <Button code={code} shift={NUMBER_LABELS[i]![0]} label={NUMBER_LABELS[i]![1]} aria={`Number ${i + 1}`} led={[43 + i]} sub={String(i + 1)} />)}
        </div>
      </div>
  </Section>
);

const Effects = () => (
  <Section area="effects" title="EFFECTS">
    <Group title="TONE CONTROL">
      <Knob id="bass" label="BASS" fader={20} param={p(0x3b)} {...BI} marks={['−', '+']} aria="Bass" />
      <Knob id="treble" label="TREBLE" fader={22} param={p(0x3c)} {...BI} marks={['−', '+']} aria="Treble" />
    </Group>
    <Group title="CHORUS"><Knob id="chorus" label="LEVEL" fader={24} param={p(0x3e)} aria="Chorus level" /></Group>
    <Group title="DELAY">
      <Knob id="delay-time" label="TIME" fader={28} param={p(0x40)} aria="Delay time" />
      <Knob id="delay-feedback" label="FEEDBACK" fader={30} param={p(0x41)} aria="Delay feedback" />
      <Knob id="delay-level" label="LEVEL" fader={31} param={p(0x42)} aria="Delay level" />
    </Group>
  </Section>
);

const Controller = () => (
  <Section area="controller" title="CONTROLLER" class="jp-light">
    <Button code={162} label={'RIBBON\nASSIGN'} aria="Ribbon assign" led={[51]} />
    <Button code={170} label={'VELOCITY\nASSIGN'} aria="Velocity assign" led={[52]} />
    <Button code={176} label={'BEND\nRANGE'} aria="Bend range" led={[53]} />
  </Section>
);
const Lfo2 = () => (
  <Section area="lfo2" title="LFO 2" class="jp-light">
    <Row>
      <Knob id="lfo2-rate" label="RATE" fader={51} param={p(0x13)} aria="LFO 2 rate" />
      <Knob id="lfo2-depth" label="DEPTH" fader={50} param="lfo2" {...BI} marks={['−', '+']} aria="LFO 2 depth" />
    </Row>
    <Pair><Button code={186} label={'DEPTH\nSELECT'} aria="LFO 2 depth select" /><Leds items={[[[54], 'PITCH'], [[55], 'FILTER'], [[56], 'AMP']]} /></Pair>
  </Section>
);
const Keyboard = () => (
  <Section area="keyboard" title="KEYBOARD" class="jp-light">
    <div class="jp-grid jp-kbd">
      <Knob id="porta-time" label="TIME" fader={49} param={p(0x46)} aria="Portamento time" />
      <Button code={178} label="VELOCITY" aria="Velocity" led={[57]} />
      <Button code={160} label="PORTAMENTO" aria="Portamento" led={[58]} />
      <Button code={168} label="MONO" shift="LEGATO" aria="Mono, shifted legato" led={[59, 60, 61]} />
      <div class="jp-oct">
        <Group title="OSC SHIFT">
          <Button code={169} label="−OCT" aria="Octave down" led={[65, 66, 67]} />
          <Button code={161} label="+OCT" aria="Octave up" led={[62, 63, 64]} />
        </Group>
        <span class="jp-shift jp-shift-wide">KEYBOARD SHIFT</span>
      </div>
    </div>
  </Section>
);

/** What the face reports: a button pressed or released, a pot moved (the input), the VOLUME knob, a pot grabbed. */
export type FaceEvents = { onSwitch(code: number, down: boolean): void; onPot(input: HTMLInputElement): void; onVolume(value: number): void; onGrab(): void };

/**
 * The whole face: the left end (controllers, lever, ribbon buttons) and the main panel above the keys. Its events are
 * handled here, once for all controls: a button is held while the pointer or the Space/Enter key is down on it, as
 * the panel scan sees a real key, so a release always follows a press.
 */
export const Face = ({ lever, onSwitch, onPot, onVolume, onGrab }: FaceEvents & { lever: unknown }) => {
  const switchOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-switch]');
  const press = (e: PointerEvent) => {
    const b = switchOf(e);
    if (!b) return;
    const code = Number(b.dataset.switch);
    onSwitch(code, true);
    try { b.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: the release below still ends the press */ }
    const up = () => { onSwitch(code, false); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  };
  const key = (down: boolean) => (e: KeyboardEvent) => {
    const b = switchOf(e);
    if (!b || (e.key !== ' ' && e.key !== 'Enter') || (down && e.repeat)) return;
    if (down) e.preventDefault();
    onSwitch(Number(b.dataset.switch), down);
  };
  const knob = (e: Event) => {
    const el = e.target as HTMLElement, input = el.querySelector<HTMLInputElement>('input[data-fader]');
    if (input) onPot(input);
    else if (el.querySelector('#volume')) onVolume(Number(el.querySelector<HTMLInputElement>('#volume')!.value));
  };
  return (
    <div class="jp-face" id="face" onPointerDown={press} onKeyDown={key(true)} onKeyUp={key(false)} onKnob-change={knob}
      onInput={(e: Event) => { const t = e.target as HTMLInputElement; if (t.matches('.slider[data-fader]')) onPot(t); }}
      onPointerDownCapture={(e: Event) => { if ((e.target as HTMLElement).closest('.knob, .jp-fader')) onGrab(); }}>
      <div class="jp-left">
        <div class="jp-brand"><span class="jp-brand-small">defuss</span><span class="jp-brand-model">JL-8000</span></div>
        <div class="jp-left-panel"><Controller /><Lfo2 /><Keyboard /><p class="jp-mod-caption">MODULATION (LFO 2) ▲</p></div>
        <div class="jp-lever-row">
          {lever}
          <div class="jp-ribbon-buttons"><Group title="RIBBON CONTROLLER">
            <Button code={177} label="RELATIVE" aria="Ribbon relative" led={[68]} />
            <Button code={185} label="HOLD" aria="Ribbon hold" led={[69]} />
          </Group></div>
        </div>
      </div>
      <div class="jp-main">
        <div class="jp-top"><Lfo1 /><OscCommon /><Osc1 /><Osc2 /><Filter /><Amp /></div>
        <div class="jp-bottom"><Volume /><Arpeggiator /><KeyPanel /><Display /><Effects /></div>
      </div>
    </div>
  );
};

/** The instrument: POWER and its lamp, the face and the keys. `data-power` (main.tsx) styles the lamp and buttons. */
export const Instrument = ({ face, keys, onPower }: { face: unknown; keys: unknown; onPower(): void }) => (
  <div class="jp-stage" id="stage">
    <section class="jp-instrument" id="instrument" aria-label="JL8000 front panel">
      <div class="jp-power">
        <button type="button" class="btn" data-size="sm" id="power" aria-pressed="false" onClick={onPower}>Power</button>
        <span class="jp-power-lamp" aria-hidden="true" />
      </div>
      {face}
      <div class="jp-keybed" id="keybed">{keys}</div>
    </section>
  </div>
);
