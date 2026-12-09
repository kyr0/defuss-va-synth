import { BI, Buttons, Knob, Leds, Pill, Row, Rule, Section, Wave, type KnobSpec } from './controls.tsx';

/**
 * The Vaccine B front panel: the desktop model's sections in its own arrangement (the owner's manual's panel drawings
 * and a photograph of the 1999 desktop unit): the left column (master volume, two definable knobs, transpose), LFO 1
 * and 2, the oscillators, the mix, the display with its buttons and the value knob, the filters and the amplifier.
 * 32 knobs and 30 buttons, as the hardware has. VERIFIED: site.test.ts counts the controls and checks their rules;
 * browser_check.py drives the panel.
 */

const Lfo = ({ n }: { n: 1 | 2 }) => {
  const id = `lfo${n}` as const, L = `Lfo${n}`;
  const dests = n === 1 ? ['OSC 1', 'OSC 2', 'PW 1+2', 'RESO 1+2', 'ASSIGN'] : ['SHAPE 1+2', 'FILTER 1', 'FILTER 2', 'PAN', 'ASSIGN'];
  return (
    <Section area={id} title={`LFO ${n}`}>
      {/* A two-column grid: the buttons end on one line, SHAPE above AMOUNT, with the LEDs beside them. */}
      <div class="vb-lfo-top">
        <div class="vb-rate">
          <Knob id={`${id}-rate`} label="RATE" params={`${L} Rate`} aria={`LFO ${n} rate`} />
          <span class="vb-led vb-rate-led" data-lamp={`rate:${id}`} />
        </div>
        <Buttons items={[{ label: 'SHAPE', aria: `LFO ${n} shape`, action: `shape:${id}`, params: `${L} Shape` }]} />
      </div>
      <Leds class="vb-shapes" items={[[`is:${L} Shape:0`, <Wave.sine />], [`is:${L} Shape:1`, <Wave.tri />], [`is:${L} Shape:2`, <Wave.saw />], [`is:${L} Shape:3`, <Wave.sqr />], [`from:${L} Shape:4`, <Pill>WAVE</Pill>]]} />
      <Buttons items={[
        { label: 'EDIT', aria: `LFO ${n} edit`, action: `menu:${id}`, lamp: `menu:${id}` },
        { label: 'MODE', aria: `LFO ${n} envelope mode`, action: 'toggle', params: `${L} Env Mode`, lamp: `flag:${L} Env Mode` },
        { label: 'AMOUNT', aria: `LFO ${n} amount`, action: `amount:${id}` },
      ]} />
      <Leds class="vb-dests" items={dests.map((d, i) => [`dest:${id}:${i}`, d])} />
    </Section>
  );
};

const waveSel = (n: 1 | 2): KnobSpec => ({
  id: `osc${n}-wave`, label: 'WAVE SEL / PW', legend: [<Pill>WAVE SEL</Pill>, ' / PW'], params: `Osc${n} Wave Select|Osc${n} Pulsewidth`, by: `Osc${n} Shape>=64`,
  aria: `Oscillator ${n} wave select or pulse width`,
});
/** The oscillators in a grid of equal cells, as printed: each oscillator's SHAPE above its WAVE SEL / PW (the four form
 *  a square), SEMITONE above EDIT and SYNC, DETUNE above FM AMOUNT; a rule between oscillator 1 and 2. */
const Oscillators = () => (
  <Section area="osc" title="OSCILLATORS">
    <div class="vb-osc">
      <span class="vb-num">1</span><span class="vb-num vb-num2">2</span><span class="vb-osc-rule" aria-hidden="true" />
      <Knob id="osc1-shape" label="SHAPE" params="Osc1 Shape" marks={['WAVE', '⊓']} mid="⩘" aria="Oscillator 1 shape" />
      <Knob id="osc2-shape" label="SHAPE" params="Osc2 Shape" marks={['WAVE', '⊓']} mid="⩘" aria="Oscillator 2 shape" />
      <Knob id="osc2-semitone" label="SEMITONE" params="Osc2 Semitone" marks={['-48', '48']} mid="0" aria="Oscillator 2 semitone" />
      <Knob id="osc2-detune" label="DETUNE" params="Osc2 Detune" aria="Oscillator 2 detune" />
      <Knob {...waveSel(1)} />
      <Knob {...waveSel(2)} />
      <Buttons items={[
        { label: 'EDIT', aria: 'Oscillator edit', action: 'menu:osc', lamp: 'menu:osc' },
        { label: 'SYNC', aria: 'Oscillator sync', action: 'toggle', params: 'Osc2 Sync', lamp: 'flag:Osc2 Sync' },
      ]} />
      <Knob id="osc2-fm" label="FM AMOUNT" params="Osc2 FM Amount" aria="FM amount" />
    </div>
  </Section>
);

const Mix = () => (
  <Section area="mix" title="MIX">
    <Knob id="osc-balance" label="OSC BAL" params="Osc Balance" marks={['1', '2']} mid="1+2" aria="Oscillator balance" />
    <Knob id="sub-osc" label="SUB OSC" params="Suboscillator Volume" aria="Sub oscillator volume" />
    <Knob id="osc-volume" label="OSC VOL" params="Osc Mainvolume" {...BI} aria="Oscillator volume and saturation" />
  </Section>
);

/** An envelope's five knobs; SUSTAIN and its TIME joined by a rule, as printed. */
/** One envelope's knobs, as both FILTERS and AMPLIFIER print them: in a row of their own (vb-env), whose layout puts
 *  the two envelopes' knobs at the same places. */
const Envelope = ({ id, prefix, aria }: { id: string; prefix: string; aria: string }) => (
  <Row class="vb-env">
    <Knob id={`${id}-a`} label="ATTACK" params={`${prefix} Attack`} aria={`${aria} attack`} />
    <Knob id={`${id}-d`} label="DECAY" params={`${prefix} Decay`} aria={`${aria} decay`} />
    <div class="vb-joined">
      <Knob id={`${id}-s`} label="SUSTAIN" params={`${prefix} Sustain`} aria={`${aria} sustain`} />
      <Knob id={`${id}-t`} label="TIME" params={`${prefix} Sustain Time`} marks={['FALL', 'RISE']} mid="∞" aria={`${aria} sustain time`} />
    </div>
    <Knob id={`${id}-r`} label="RELEASE" params={`${prefix} Release`} aria={`${aria} release`} />
  </Row>
);

const F = 'Filter Select';
const FILTER_MODES = ['LP', 'HP', 'BP', 'BS'];
const Filters = () => (
  <Section area="filters" title="FILTERS">
    <Row>
      <Knob id="cutoff" label="CUTOFF" params="Cutoff" aria="Cutoff" />
      <div class="vb-selected">
        <Knob id="resonance" label="RESONANCE" params="Filter1 Resonance|Filter2 Resonance" by={F} aria="Resonance" />
        <Knob id="env-amount" label="ENV AMOUNT" params="Filter1 Env Amt|Filter2 Env Amt" by={F} aria="Filter envelope amount" />
        <Knob id="keyfollow" label="KEYFOLLOW" params="Filter1 Keyfollow|Filter2 Keyfollow" by={F} marks={['-100%', '100%']} mid="0" aria="Filter keyfollow" />
      </div>
      <Knob id="filter-balance" label="FILTER BALANCE" params="Filter Balance" marks={['1', '2']} mid="1+2" aria="Filter balance" />
    </Row>
    <Row class="vb-filter-buttons">
      <Knob id="cutoff2" label="CUTOFF 2" params="Cutoff2" {...BI} aria="Cutoff 2" />
      <Buttons items={[
        { label: 'EDIT', aria: 'Filter edit', action: 'menu:filter', lamp: 'menu:filter' },
        { label: 'FILT 1', aria: 'Filter 1 mode', action: 'cycle', params: 'Filter1 Mode', values: [0, 1, 2, 3] },
      ]} />
      <ul class="vb-leds vb-modes">
        {FILTER_MODES.map((m, i) => <li><span class="vb-led" data-lamp={`is:Filter1 Mode:${i}`} /><span>{m}</span><span class="vb-led" data-lamp={`is:Filter2 Mode:${i}`} /></li>)}
      </ul>
      <Buttons items={[
        { label: 'FILT 2', aria: 'Filter 2 mode', action: 'cycle', params: 'Filter2 Mode', values: [0, 1, 2, 3] },
        { label: 'FILTER\nROUTING', aria: 'Filter routing', action: 'cycle', params: 'Filter Routing', values: [0, 1, 2, 3] },
      ]} />
      <Leds items={['SER 4', 'SER 6', 'PAR 4', 'SPLIT'].map((r, i) => [`is:Filter Routing:${i}`, r])} />
      <Buttons legend="SELECT" items={[
        { label: '', aria: 'Select filter 1', action: 'select:0', lamp: 'select:0' },
        { label: '', aria: 'Select filter 2', action: 'select:1', lamp: 'select:1' },
      ]} />
    </Row>
    <Envelope id="filter-env" prefix="Filter Env" aria="Filter envelope" />
  </Section>
);

const Amplifier = () => <Section area="amp" title="AMPLIFIER"><Envelope id="amp-env" prefix="Amp Env" aria="Amplifier envelope" /></Section>;

const Left = () => (
  <div class="vb-left" style="grid-area:left">
    <Knob id="volume" label="MASTER VOLUME" aria="Master volume" />
    <Knob id="definable1" label="DEFINABLE 1" data={{ 'data-definable': 'Soft Knob-1 Single' }} aria="Definable 1" />
    <Knob id="definable2" label="DEFINABLE 2" data={{ 'data-definable': 'Soft Knob-2 Single' }} aria="Definable 2" />
    <Leds class="vb-row-leds" items={[-2, -1, 0, 1, 2].map((o) => [`transpose:${o}`, o > 0 ? `+${o}` : String(o)])} />
    <Buttons legend={['TRANSPOSE', <br />, <Rule>PANIC</Rule>]} items={[
      { label: '', aria: 'Transpose down an octave', action: 'transpose:-1' },
      { label: '', aria: 'Transpose up an octave', action: 'transpose:1' },
    ]} />
  </div>
);

const Centre = () => (
  <>
    <div class="vb-centre" style="grid-area:centre">
      <div class="vb-screen">
        <div class="vb-display">
          <div class="vb-lcd-frame">
            <canvas class="vb-lcd" id="lcd" width="398" height="104" role="img" aria-label="Display" />
            <output class="sr-only" id="lcd-text" aria-live="polite" />
          </div>
          <div class="vb-maker">defuss <span>sound engineering</span></div>
        </div>
        <div class="vb-modes-row">
          <Buttons items={[{ label: 'STORE', aria: 'Store', action: 'store' }]} />
          <Buttons legend={<Rule class="vb-demo">DEMO</Rule>} items={[
            { label: 'EFFECTS', aria: 'Effects menu', action: 'menu:effects', lamp: 'menu:effects' },
            { label: 'CTRL', aria: 'Control menu', action: 'menu:ctrl', lamp: 'menu:ctrl' },
            { label: 'EDIT', aria: 'Edit menu', action: 'menu:edit', lamp: 'menu:edit' },
          ]} />
          <Buttons legend={<Rule>MULTI SINGLE</Rule>} items={[
            { label: 'MULTI', aria: 'Multi mode', action: 'multi', lamp: 'none' },
            { label: 'SINGLE', aria: 'Single mode', action: 'single', lamp: 'single' },
          ]} />
        </div>
      </div>
      <div class="vb-nav">
        <Buttons legend="− PART +" items={[{ label: '', aria: 'Part down', action: 'part:-1' }, { label: '', aria: 'Part up', action: 'part:1' }]} />
        <Buttons legend={['< PARAMETER >', <br />, <Rule>BANK</Rule>]} items={[{ label: '', aria: 'Parameter or bank down', action: 'parameter:-1' }, { label: '', aria: 'Parameter or bank up', action: 'parameter:1' }]} />
        <Buttons legend={['− VALUE +', <br />, <Rule>PROGRAM</Rule>]} items={[{ label: '', aria: 'Value or program down', action: 'value:-1' }, { label: '', aria: 'Value or program up', action: 'value:1' }]} />
      </div>
    </div>
    <div class="vb-value" style="grid-area:value">
      {/* The printed line from the VALUE / PROGRAM buttons to the knob that does the same. */}
      <span class="vb-value-line" aria-hidden="true" />
      <Knob id="value" label="" data={{ 'data-value-knob': '' }} aria="Value" />
    </div>
  </>
);

/** What the face reports: a knob turned (its input) and a button clicked (the button and the click). */
export type FaceEvents = { onKnob(input: HTMLInputElement): void; onButton(button: HTMLButtonElement, e: MouseEvent): void; onPower(): void };

/** The whole panel between its wooden end cheeks. Its events are handled here, once for all controls. */
export const Face = ({ onKnob, onButton, onPower }: FaceEvents) => (
  <div class="vb-face" id="face"
    onKnob-change={(e: Event) => { const input = (e.target as HTMLElement).querySelector<HTMLInputElement>('.knob-input'); if (input) onKnob(input); }}
    onClick={(e: MouseEvent) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]'); if (b) onButton(b, e); }}>
    <div class="vb-cheek" aria-hidden="true" />
    <div class="vb-panel">
      <div class="vb-top">
        <div class="vb-brand"><span class="vb-logo">VACCINE<span>b</span></span><span class="vb-tagline">VIRTUAL ANALOG SYNTHESIZER · EMULATED</span></div>
        <div class="vb-power">
          <span class="vb-legend">ON/OFF</span>
          <button type="button" class="vb-btn vb-power-btn" id="power" aria-pressed="false" aria-label="Power" onClick={onPower} />
          <span class="vb-led vb-power-led" />
        </div>
      </div>
      <div class="vb-grid"><Left /><Lfo n={1} /><Lfo n={2} /><Oscillators /><Mix /><Centre /><Filters /><Amplifier /></div>
    </div>
    <div class="vb-cheek" aria-hidden="true" />
  </div>
);

/** The instrument: the face, and below it the keys the page adds (the desktop unit has none) with a bend and
 *  modulation stick and the octave. `data-power` (main.tsx) styles the power LED and the buttons. */
export const Instrument = ({ face, lever, keys, octave }: { face: unknown; lever: unknown; keys: unknown; octave: unknown }) => (
  <div class="vb-stage" id="stage">
    <section class="vb-instrument" id="instrument" aria-label="Vaccine B front panel" data-power="off">
      {face}
      <div class="vb-keybed" id="keybed">
        <div class="vb-keybed-side">{lever}<p class="vb-octave">BEND / MOD · OCTAVE {octave} (Z / X)</p></div>
        {keys}
      </div>
    </section>
  </div>
);
