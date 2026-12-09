import { param } from './params.ts';

/**
 * The Vaccine B panel's controls as function components: knob, button, a group of buttons set edge to edge, LED
 * column, section and row. They only render; panel.tsx arranges them and the face handles their events in one place.
 * What a control edits and when a lamp lights are the data-params, data-by, data-action and data-lamp rules.ts reads.
 * VERIFIED: site.test.ts counts 32 knobs and 30 buttons and checks every rule they name.
 */

/** A label's lines, as the panel prints them. */
export const lines = (s: string) => s.split('\n').flatMap((line, i) => (i ? [<br />, line] : [line]));

/** A knob: `params` (with `by`) is what it edits; `data` other attributes instead (the definable and VALUE knobs);
 *  `legend` a label with the panel's inverted "pill" legend; `marks` and `mid` its scale's end and middle labels. */
export type KnobSpec = { id: string; label: string; params?: string; by?: string; data?: Record<string, string>; origin?: number; legend?: unknown; marks?: [string, string]; mid?: string; aria?: string };
export const Knob = (k: KnobSpec) => {
  const first = k.params ? param(k.params.split('|')[0]!) : undefined;
  const origin = k.origin ?? (first && (first.bipolar || first.list === 'signed') ? 64 : 0);
  const id = k.id === 'volume' ? 'volume' : `knob-${k.id}`;
  return (
    <div class="knob vb-knob" data-size="md" data-origin={origin} data-default={origin}>
      <input class="knob-input" type="range" id={id} name={k.id} min="0" max="127" step="1" value={origin} data-params={k.params} data-by={k.by} {...k.data} aria-label={k.aria ?? k.label} />
      <span class="vb-scale" aria-hidden="true"><span>{lines(k.marks?.[0] ?? '0')}</span>{k.mid && <span class="vb-mid">{lines(k.mid)}</span>}<span>{lines(k.marks?.[1] ?? '12')}</span></span>
      <label class="knob-label" for={id}>{k.legend ?? lines(k.label)}</label>
      <output class="knob-value" for={id} />
    </div>
  );
};
/** A bipolar knob's scale. */
export const BI: Pick<KnobSpec, 'marks' | 'mid'> = { marks: ['-6', '+6'], mid: '0' };

/** A button: `action` is what it does (main.tsx), `lamp` its LED above it (an unlit spacer without one). */
export type ButtonSpec = { label?: string; aria: string; action: string; lamp?: string; params?: string; by?: string; values?: number[]; id?: string };
export const Button = (b: ButtonSpec) => (
  <div class="vb-control">
    {b.lamp ? <span class="vb-led" data-lamp={b.lamp} /> : <span class="vb-led vb-none" />}
    <button type="button" class="vb-btn" id={b.id} data-action={b.action} data-params={b.params} data-by={b.by} data-values={b.values?.join(',')} aria-label={b.aria} />
    {b.label ? <span class="vb-label">{lines(b.label)}</span> : null}
  </div>
);
/** Buttons set edge to edge, as the hardware groups them, with an optional legend under the group. */
export const Buttons = ({ items, legend }: { items: ButtonSpec[]; legend?: unknown }) => (
  <div class="vb-buttons">{items.map((b) => <Button {...b} />)}{legend && <span class="vb-legend">{legend}</span>}</div>
);
/** A legend's ruled second line, as PANIC under TRANSPOSE. */
export const Rule = ({ class: cls = '', children }: { class?: string; children?: unknown }) => <span class={`vb-rule ${cls}`.trim()}>{children}</span>;
export const Pill = ({ children }: { children?: unknown }) => <span class="vb-pill">{children}</span>;

/** A column of labelled LEDs. */
export const Leds = ({ items, class: cls = '' }: { items: [string, unknown][]; class?: string }) => (
  <ul class={`vb-leds ${cls}`.trim()}>{items.map(([spec, label]) => <li><span class="vb-led" data-lamp={spec} /><span>{label}</span></li>)}</ul>
);

const wave = (d: string, name: string) => <svg class="vb-wave" viewBox="0 0 16 8" role="img" aria-label={name}><path d={d} /></svg>;
/** The waveforms printed beside the LFO shape LEDs. */
export const Wave = {
  sine: () => wave('M0 4C2 -1 6 -1 8 4S14 9 16 4', 'sine'),
  tri: () => wave('M0 7 4 1 8 7 12 1 16 7', 'triangle'),
  saw: () => wave('M0 1 8 7V1L16 7', 'sawtooth'),
  sqr: () => wave('M0 7V1H8V7H16V1', 'square'),
};

export const Section = ({ area, title, children }: { area: string; title: string; children?: unknown }) => (
  <section class="vb-sec" style={`grid-area:${area}`} aria-label={title}>
    <h2 class="vb-tab">{title}</h2>
    <div class="vb-body">{children}</div>
  </section>
);
export const Row = ({ class: cls = '', children }: { class?: string; children?: unknown }) => <div class={`vb-row ${cls}`.trim()}>{children}</div>;
