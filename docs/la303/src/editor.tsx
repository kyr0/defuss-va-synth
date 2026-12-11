/**
 * The step editor: one pattern slot as buttons and fields. Edits go through la303Pattern(), the encoder the offline
 * renderer and the tests use, so the editor cannot drift from the board's nibble format. VERIFIED: browser_check.py edits
 * pitch, time, octave, accent, slide, length and triplets.
 */
import { morph } from 'defuss-morph';
import { PITCH } from './panel.tsx';
import type { La303Step } from '../../../src/la303/protocol.ts';

type Pattern = {steps: readonly La303Step[]; triplet?: boolean};
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const selectValue = (e: Event) => (e.currentTarget as HTMLSelectElement).value;
const checked = (e: Event) => (e.currentTarget as HTMLInputElement).checked;
export function createEditor(get: () => Pattern, write: (steps: La303Step[], triplet: boolean) => void) {
  let selected = 0;
  function refresh() {
    const {steps, triplet} = get();
    selected = Math.min(steps.length - 1, selected);
    const step = steps[selected]!;
    morph($('step-grid'), steps.map((s, i) => <button type="button" class="la-step" data-step={i}
      aria-label={'Step ' + (i + 1) + ', ' + (s.time === 'rest' ? 'rest' : s.time === 'tie' ? 'tie' : PITCH[s.key])}
      aria-pressed={i === selected} data-rest={s.time === 'rest' ? '' : undefined} data-accent={s.accent ? '' : undefined}
      onClick={() => {selected = i; refresh();}}>
      <small>{String(i + 1).padStart(2, '0')}</small><strong>{s.time === 'rest' ? '–' : s.time === 'tie' ? '⌒' : PITCH[s.key]}</strong>
      <span>{s.down ? '↓' : ''}{s.up ? '↑' : ''}{s.accent ? '●' : ''}{s.slide ? '↗' : ''}</span></button>));
    $('step-number').textContent = 'Step ' + (selected + 1);
    $<HTMLSelectElement>('step-note').value = String(step.key);
    $<HTMLSelectElement>('step-time').value = step.time ?? 'note';
    $<HTMLSelectElement>('step-octave').value = step.down && step.up ? 'both' : step.down ? 'down' : step.up ? 'up' : 'normal';
    $<HTMLInputElement>('step-accent').checked = !!step.accent;
    $<HTMLInputElement>('step-slide').checked = !!step.slide;
    $<HTMLInputElement>('step-triplet').checked = !!triplet;
    const length = $<HTMLSelectElement>('step-length');
    length.options[15]!.disabled = !!triplet; length.value = String(steps.length);
  }
  function change(part: Partial<La303Step>) {
    const {steps, triplet} = get();
    write(steps.map((s, i) => i === selected ? {...s, ...part} : {...s}), !!triplet);
  }
  function resize(length: number, triplet: boolean) {
    const {steps} = get();
    write(Array.from({length:Math.min(length, triplet ? 15 : 16)}, (_,i) => ({...(steps[i] ?? {key:0, time:'rest'})})), triplet);
  }
  const Editor = () => <div class="la-editor">
    <div class="la-steps-bar"><h2>Pattern editor</h2><span id="pattern-location"></span></div>
    <div class="la-steps" id="step-grid" aria-label="Pattern steps"></div>
    <div class="la-step-form">
      <strong id="step-number"></strong>
      <label>Pitch <select id="step-note" onChange={(e: Event) => change({key:Number(selectValue(e))})}>{PITCH.map((n,i) => <option value={i}>{n}</option>)}</select></label>
      <label>Time <select id="step-time" onChange={(e: Event) => change({time:selectValue(e) as La303Step['time']})}><option value="note">Note</option><option value="tie">Tie</option><option value="rest">Rest</option></select></label>
      <label>Octave <select id="step-octave" onChange={(e: Event) => {const v = selectValue(e); change({down:v === 'down' || v === 'both', up:v === 'up' || v === 'both'});}}>
        <option value="down">−1</option><option value="normal">0</option><option value="up">+1</option><option value="both">Both switches</option></select></label>
      <label><input id="step-accent" type="checkbox" onChange={(e: Event) => change({accent:checked(e)})}/> Accent</label>
      <label><input id="step-slide" type="checkbox" onChange={(e: Event) => change({slide:checked(e)})}/> Slide</label>
      <label>Length <select id="step-length" onChange={(e: Event) => resize(Number(selectValue(e)), !!get().triplet)}>{Array.from({length:16}, (_,i) => <option value={i+1}>{i+1}</option>)}</select></label>
      <label><input id="step-triplet" type="checkbox" onChange={(e: Event) => resize(get().steps.length, checked(e))}/> Triplets</label>
    </div>
  </div>;
  return {Editor, refresh};
}
