/**
 * The LA-303 front panel. Knobs reuse the JL8000 Knob for one drag behaviour across the sites, with the readout under
 * each knob, where a double click types a value; contacts and lamps carry the board's switch and LED indices
 * (Machine::Key and Machine::Led order), so a button is exactly one matrix contact. The SOUND and PATTERN selectors sit
 * where the instrument prints its jacks: a sound sets the six tone knobs, the waveform and volume; a pattern writes its
 * steps to the selected pattern slot and sets the tempo.
 * VERIFIED: browser_check.py finds 23 contacts and 21 lamps and drives the matrix and both selectors through them.
 */
import { Knob } from '../../jl8000/src/controls.tsx';
import type { Control } from './state.ts';
import type { La303Patch } from '../../../src/la303/protocol.ts';

export const WHITE = [0, 2, 4, 5, 7, 9, 11, 12];
const BLACK = [[1,1], [3,2], [6,4], [8,5], [10,6]];
export const PITCH = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B', 'C′'];
export const MODES = ['Track write', 'Track play', 'Pattern play', 'Pattern write'];
export const DIALS = {tune:'Tuning',cutoff:'Cut off freq',resonance:'Resonance',envMod:'Env mod',decay:'Decay',accent:'Accent'} as const;
export type Dial = Control | 'tempo' | 'track' | 'mode';
export type Browser = 'patch' | 'pattern';
type Actions = {
  dial: (name: Dial, value: number) => void; toggleRun: () => void; wave: () => void; power: () => void;
  choose: (which: Browser, value: string) => void; step: (which: Browser, by: number) => void; save: () => void;
};

function Lamp({ led }: {led: number}) {
  return <i class="la-lamp" data-led={led} aria-hidden="true" />;
}
function Contact({ index, title, size = '' }: { index: number; title: string; size?: string }) {
  return <button type="button" class={'la-contact ' + size} data-contact={index} aria-label={title} aria-pressed="false" title={title} />;
}
function Pot({ name, label, value, min = 0, max = 127, origin, selector = false, format, unit }: {
  name: Dial; label: string; value: number; min?: number; max?: number; origin: number; selector?: boolean; format?: string; unit?: string;
}) {
  return <div class={'la-pot la-' + name + (selector ? ' la-selector' : '')}>
    <Knob id={name} param={name} fader={0} label={label} initial={value} min={min} max={max} origin={origin} elementId={'p-' + name} format={format} unit={unit} />
  </div>;
}
const icon = (d: string) => <svg class="la-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const PREVIOUS = 'M15 18l-6-6 6-6', NEXT = 'M9 18l6-6-6-6';
const SAVE = 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8';
function Selector({ which, label, actions, save = false }: { which: Browser; label: string; actions: Actions; save?: boolean }) {
  const noun = which === 'patch' ? 'sound' : 'pattern';
  return <div class="la-browse" role="group" aria-label={label}>
    <label for={which}>{label}</label>
    <button type="button" class="la-key" id={which + '-prev'} aria-label={'Previous ' + noun} title={'Previous ' + noun} onClick={() => actions.step(which, -1)}>{icon(PREVIOUS)}</button>
    <select id={which} class="la-select" onChange={(e: Event) => actions.choose(which, (e.currentTarget as HTMLSelectElement).value)}></select>
    <button type="button" class="la-key" id={which + '-next'} aria-label={'Next ' + noun} title={'Next ' + noun} onClick={() => actions.step(which, 1)}>{icon(NEXT)}</button>
    {save ? <button type="button" class="la-key" id="save-preset" aria-label="Save preset" title="Save the sound, the pattern and the tempo as a preset" onClick={actions.save}>{icon(SAVE)}</button>
      : <span class="la-key-space" aria-hidden="true"></span>}
  </div>;
}
export function Panel({ patch, bpm, actions }: { patch: La303Patch; bpm: number; actions: Actions }) {
  const onInput = (e: Event) => {
    const el = e.target as HTMLInputElement;
    if (el.matches('.knob-input')) actions.dial(el.name as Dial, Number(el.value));
  };
  return <section class="la-face" aria-labelledby="model-name" onInput={onInput}>
    <div class="la-top">
      <div class="la-maker">
        <div class="la-switches">
        <div class="la-wave la-power">
          <span class="la-wave-name">Power</span>
          <div class="la-wave-row">
            <span class="la-switch-legend" aria-hidden="true">Off</span>
            <button type="button" role="switch" id="power" class="la-switch" onClick={actions.power}
              title="Switch audio on" aria-label="Power" aria-checked="false"><span class="la-switch-thumb" aria-hidden="true"></span></button>
            <span class="la-switch-legend" aria-hidden="true">On</span><i class="la-lamp la-power-lamp" aria-hidden="true" />
          </div>
        </div>
        <div class="la-wave">
          <span class="la-wave-name">Waveform</span>
          <div class="la-wave-row">
            <svg class="la-wave-icon" viewBox="0 0 16 10" role="img" aria-label="Sawtooth"><path d="M1 9 8 1V9L15 1" /></svg>
            <button type="button" role="switch" id="wave" class="la-switch" onClick={actions.wave}
              title="Switch between sawtooth and square" aria-label="Square waveform" aria-checked={patch.waveform === 1 ? 'true' : 'false'}>
              <span class="la-switch-thumb" aria-hidden="true"></span></button>
            <svg class="la-wave-icon" viewBox="0 0 16 10" role="img" aria-label="Square"><path d="M1 9V1H8V9H15V1" /></svg>
          </div>
        </div>
        </div>
        <strong class="la-logotype">defuss</strong>
      </div>
      <div class="la-tone">{(Object.keys(DIALS) as (keyof typeof DIALS)[]).map(name =>
        <Pot name={name} label={DIALS[name]} value={patch[name]} origin={64} />)}</div>
      <div class="la-bass">
        <Selector which="patch" label="Sound" actions={actions} save />
        <Selector which="pattern" label="Pattern" actions={actions} />
      </div>
    </div>
    <div class="la-mid">
      <Pot name="tempo" label="Tempo" value={bpm} min={40} max={300} origin={120} unit="BPM" />
      <div class="la-wheel"><Pot name="track" label="Track / Patt. group" value={0} min={0} max={6} origin={0} selector format="la303-track" /></div>
      <div class="la-mode-wrap"><Pot name="mode" label="Mode" value={2} min={0} max={3} origin={2} selector format="la303-mode" />
        <div class="la-positions">{MODES.map((m,i) => <button type="button" data-mode={i} onClick={() => actions.dial('mode',i)} aria-pressed={i===2}>{m}</button>)}</div></div>
      <div class="la-model"><h1 id="model-name">LA-303</h1><span>Computer Controlled</span></div>
      <Pot name="volume" label="Volume" value={patch.volume} origin={100} />
    </div>
    <div class="la-deck">
      <div class="la-left-cell">
        <div class="la-cell la-high"><span class="la-spec">D.C. &nbsp; Bar reset</span><span>Pattern clear</span><Contact index={17} title="Pattern clear / Bar reset" size="wide" /></div>
        <div class="la-cell la-low"><span>Run <Lamp led={20} /> Battery</span>
          <button type="button" class="la-contact big" id="run" aria-label="Run / Stop" aria-pressed="false" onClick={actions.toggleRun}></button>
          <span class="la-under">Run / Stop</span></div>
      </div>
      <div class="la-left-cell">
        <div class="la-cell la-high la-inverse"><span>Pitch mode <Lamp led={17}/></span><Contact index={19} title="Pitch mode" size="wide" /></div>
        <div class="la-cell la-low"><span>Function <Lamp led={19}/></span><Contact index={18} title="Function / Bar" />
          <span class="la-under"><small>Normal mode</small><span class="la-spec">Bar</span></span></div>
      </div>
      <div class="la-keys" aria-label="Pitch and pattern selectors">
        {WHITE.map((key,i) => <div class="la-white" style={'--pos:'+i}>
          <div class="la-note">{PITCH[key]}</div><Lamp led={key}/><Contact index={key} title={PITCH[key]+' / Pattern '+(i+1)}/>
          <span class="la-index">{i+1}</span></div>)}
        {BLACK.map(([key,boundary]) => <div class="la-black" style={'--pos:'+boundary}>
          <div class="la-note">{PITCH[key!]}</div><Lamp led={key!}/><Contact index={key!} title={PITCH[key!]! + (key===1?' / Delete':key===3?' / Insert':'')}/>
          {(key===1||key===3) && <small>{key===1?'Del':'Ins'}</small>}</div>)}
      </div>
      <div class="la-time">
        <div class="la-time-head la-high"><span>Time mode <Lamp led={18}/></span><Contact index={20} title="Time mode" size="wide" /></div>
        <div class="la-mods">{[
          ['Transpose down','●','Step'],['Transpose up','○','Triplet'],['Accent','–','A'],['Slide','','B'],
        ].map(([label,symbol,alt],i) => <div class="la-mod la-low">
          <span class="la-mod-label">{label}</span><Lamp led={13+i}/><Contact index={13+i} title={label!}/>
          <span class="la-under"><span>{alt}</span><small>{['Note','Tie','Rest',''][i]} {symbol}</small></span></div>)}</div>
      </div>
      <div class="la-left-cell">
        <div class="la-cell la-high"><span class="la-spec">𝄋</span><span>Back</span><Contact index={21} title="Back / Segno" size="wide"/></div>
        <div class="la-cell la-low"><span class="la-spec">D.S.</span><Contact index={22} title="Tap / Write next" size="big"/>
          <span class="la-under"><span>Write / Next</span><small>Tap</small></span></div>
      </div>
    </div>
  </section>;
}
