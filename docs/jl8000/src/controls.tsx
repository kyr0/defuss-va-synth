/**
 * The JL8000 panel's controls as function components: knob, slider, button, LED column, section and the drawings
 * printed beside them. They only render; panel.tsx arranges them and the face handles their events in one place.
 * Each control names what drives the emulated board:
 *  - data-switch: the switch code the panel scan reads (vendor/gearmulator jeLib/je8086devices.h SwitchType);
 *  - data-fader: the A/D channel of a pot (FaderType), sent as 0-1023;
 *  - data-param: where the pot's value lives in the temporary performance, so the page can show it
 *    (p.122-123: "p:<offset>" in the panel-selected part's patch, "tempo", "lfo2" for the depth LFO 2 DEPTH edits);
 *  - data-led: the LED numbers a lamp shows (protocol.ts LED_PLACE); several numbers light it in steps.
 * Knobs are defuss-shadcn knobs (a native range input under a drawn dial), sliders defuss-shadcn sliders.
 * VERIFIED: browser_check.py moves a slider with SHIFT/EXIT held and reads its value on the firmware's display.
 */

/** A label's lines, as the panel prints them. */
export const lines = (s: string) => s.split('\n').flatMap((line, i) => (i ? [<br />, line] : [line]));

/** A drag at full speed wherever the pointer goes (defuss-shadcn slows a drag beyond data-radius px from the knob,
 *  by default its own small width), the whole range over 120px of sideways travel (its default: 200px); Shift still
 *  drags at a tenth of that. VERIFIED: browser_check.py drags 60px sideways, 150px below a knob, and gets half its range. */
export const DRAG_RADIUS = 10000, DRAG_TRAVEL = 120;

/** `format` and `unit` name the readout's defuss-shadcn knob format (its registry, or number, percent, time) and unit. */
export type Pot = { elementId?: string; initial?: number; id: string; label: string; fader: number; param: string; min?: number; max?: number; origin?: number; marks?: [string, string]; aria?: string; format?: string; unit?: string };
const ariaOf = (p: { label: string; aria?: string }) => p.aria ?? p.label.replace(/\n/g, ' ');

export const Knob = (p: Pot) => {
  const min = p.min ?? 0, max = p.max ?? 127, origin = p.origin ?? min, id = p.elementId ?? `pot-${p.id}`;
  return (
    <div class="knob jp-knob" data-size="sm" data-origin={origin} data-default={origin} data-marks={p.marks?.join('|')} data-radius={DRAG_RADIUS} data-travel={DRAG_TRAVEL} data-format={p.format} data-unit={p.unit}>
      <input class="knob-input" type="range" id={id} name={p.id} min={min} max={max} step="1" value={p.initial ?? origin} data-fader={p.fader} data-param={p.param} aria-label={ariaOf(p)} />
      <label class="knob-label" for={id}>{lines(p.label)}</label>
      <output class="knob-value" for={id}>{origin}</output>
      {p.marks && <span class="jp-marks" aria-hidden="true"><span>{lines(p.marks[0])}</span><span>{lines(p.marks[1])}</span></span>}
    </div>
  );
};

export const Fader = (p: Pot) => (
  <div class="jp-fader">
    <label class="jp-label" for={p.elementId ?? `pot-${p.id}`}>{lines(p.label)}</label>
    <div class="jp-slot">
      <input class="slider" type="range" data-orientation="vertical" id={p.elementId ?? `pot-${p.id}`} name={p.id} min={p.min ?? 0} max={p.max ?? 127} step="1" value={p.initial ?? 0} data-fader={p.fader} data-param={p.param} aria-label={ariaOf(p)} />
    </div>
  </div>
);

/** A panel button: `code` is its switch; `label` above it (an empty one keeps a row of buttons level), `shift` the
 *  inverted legend for its shifted function, `sub` the legend below, `led` the lamp in the key. */
export const Button = ({ code, label, aria, led, shift, sub }: { code: number; label?: string; aria: string; led?: number[]; shift?: string; sub?: string }) => (
  <div class="jp-control">
    {shift && <span class="jp-shift">{lines(shift)}</span>}
    {label !== undefined && <span class="jp-label">{lines(label)}</span>}
    <button type="button" class="jp-btn" data-switch={code} aria-label={aria}>{led && <span class="jp-lamp" data-led={led.join(' ')} />}</button>
    {sub && <span class="jp-sub">{lines(sub)}</span>}
  </div>
);

/** A column of LEDs beside a selector button, each with its label or waveform. */
export const Leds = ({ items, class: cls = '' }: { items: [number[], unknown][]; class?: string }) => (
  <ul class={`jp-leds ${cls}`.trim()}>{items.map(([n, label]) => <li><span class="jp-led" data-led={n.join(' ')} />{label}</li>)}</ul>
);

export const Section = ({ area, title, class: cls = '', children }: { area: string; title: string; class?: string; children?: unknown }) => (
  <section class={`jp-sec ${cls}`.trim()} style={`grid-area:${area}`} aria-label={title}>
    <h2 class="jp-tab">{title}</h2>
    <div class="jp-body">{children}</div>
  </section>
);
export const Row = ({ class: cls = '', children }: { class?: string; children?: unknown }) => <div class={`jp-row ${cls}`.trim()}>{children}</div>;
/** Controls under a title between two rules, as PANEL SELECT or TONE CONTROL. */
export const Group = ({ title, children }: { title: string; children?: unknown }) => (
  <div class="jp-group"><span class="jp-group-title">{title}</span><Row>{children}</Row></div>
);
/** A pair of a selector button and what it selects, side by side. */
export const Pair = ({ children }: { children?: unknown }) => <div class="jp-pair">{children}</div>;

const wave = (d: string, name: string) => <svg class="jp-wave" viewBox="0 0 14 8" role="img" aria-label={name}><path d={d} /></svg>;
/** The waveforms printed beside the LEDs. */
export const Wave = {
  tri: () => wave('M0 6 3.5 1 7 6 10.5 1 14 6', 'triangle'),
  saw: () => wave('M0 7 6 1V7L12 1V7', 'sawtooth'),
  sqr: () => wave('M0 7V1H6V7H12V1H14', 'square'),
  sh: () => wave('M0 5H2V2H4V6H6V3H8V5H10V1H12V4H14', 'sample and hold'),
  pulse: () => wave('M0 7V1H3V7H8V1H11V7H14', 'pulse'),
};

/** An envelope's sliders under its shape: AD for the pitch envelope, ADSR for filter and amplifier. */
export const Envelope = ({ pots }: { pots: Pot[] }) => (
  <div class="jp-env-pair">
    <svg class="jp-env" viewBox="0 0 100 14" aria-hidden="true"><path d={pots.length === 2 ? 'M2 13 30 2 98 13' : 'M2 13 18 2 40 8H70L98 13'} /></svg>
    <Row>{pots.map((p) => <Fader {...p} />)}</Row>
  </div>
);
