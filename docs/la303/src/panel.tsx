/**
 * The LA-303 front panel. Knobs reuse the JL8000 Knob for one drag behaviour across the sites; contacts and lamps carry
 * the board's switch and LED indices (Machine::Key and Machine::Led order), so a button is exactly one matrix contact.
 * VERIFIED: browser_check.py finds 23 contacts and 21 lamps and drives the matrix through them.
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
type Actions = { dial: (name: Dial, value: number) => void; toggleRun: () => void; wave: () => void; };

function Lamp({ led }: {led: number}) {
  return <i class="la-lamp" data-led={led} aria-hidden="true" />;
}
function Contact({ index, title, size = '' }: { index: number; title: string; size?: string }) {
  return <button type="button" class={'la-contact ' + size} data-contact={index} aria-label={title} aria-pressed="false" disabled title={title} />;
}
function Pot({ name, label, value, min = 0, max = 127, origin, selector = false }: {
  name: Dial; label: string; value: number; min?: number; max?: number; origin: number; selector?: boolean;
}) {
  return <div class={'la-pot la-' + name + (selector ? ' la-selector' : '')}>
    <Knob id={name} param={name} fader={0} label={label} initial={value} min={min} max={max} origin={origin} elementId={'p-' + name} />
    <output class="la-value" id={'v-' + name} for={'p-' + name}></output>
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
        <div class="la-jacks"><span>Mix in</span><button type="button" id="wave" onClick={actions.wave}
          title="Switch between sawtooth and square" aria-label="Square waveform" aria-pressed={patch.waveform === 1}>
            <span class="la-wave-trace">◿ ▔▁</span>Waveform</button><span>Sync in</span></div>
        <strong class="la-logotype">defuss</strong>
      </div>
      <div class="la-tone">{(Object.keys(DIALS) as (keyof typeof DIALS)[]).map(name =>
        <Pot name={name} label={DIALS[name]} value={patch[name]} origin={64} />)}</div>
      <div class="la-bass"><div class="la-jacks" aria-hidden="true"><span>CV</span><span>Gate</span><span>Headphone</span><span>Output</span><span>DC 9V</span></div>
        <span class="la-bass-title">Libertas Acid</span></div>
    </div>
    <div class="la-mid">
      <Pot name="tempo" label="Tempo" value={bpm} min={40} max={300} origin={120} />
      <div class="la-wheel"><Pot name="track" label="Track / Patt. group" value={0} min={0} max={6} origin={0} selector />
        <span class="la-wheel-legend">Ⅰ · Ⅱ · Ⅲ · Ⅳ</span></div>
      <div class="la-mode-wrap"><Pot name="mode" label="Mode" value={2} min={0} max={3} origin={2} selector />
        <div class="la-positions">{MODES.map((m,i) => <button type="button" data-mode={i} onClick={() => actions.dial('mode',i)} aria-pressed={i===2}>{m}</button>)}</div></div>
      <div class="la-model"><h1 id="model-name">LA-303</h1><span>Computer Controlled</span></div>
      <Pot name="volume" label="Volume" value={patch.volume} origin={100} />
    </div>
    <div class="la-deck">
      <div class="la-left-cell">
        <div class="la-cell la-clear"><span class="la-spec">D.C. &nbsp; Bar reset</span><div>Pattern clear</div><Contact index={17} title="Pattern clear / Bar reset" size="wide" /></div>
        <div class="la-cell la-run"><span>Run <Lamp led={20} /> Battery</span>
          <button type="button" class="la-contact wide" id="run" aria-label="Run / Stop" aria-pressed="false" disabled onClick={actions.toggleRun}></button>
          <span>Run / Stop</span></div>
      </div>
      <div class="la-left-cell">
        <div class="la-cell la-inverse"><span>Pitch mode</span><Lamp led={17}/><Contact index={19} title="Pitch mode" size="wide" /></div>
        <div class="la-cell la-function"><span>Function <Lamp led={19}/></span><Contact index={18} title="Function / Bar" /><small>Normal mode</small><span class="la-spec">Bar</span></div>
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
        <div class="la-time-head"><span>Time mode <Lamp led={18}/></span><Contact index={20} title="Time mode" size="wide" /></div>
        <div class="la-mods">{[
          ['Transpose down','●','Step'],['Transpose up','○','Triplet'],['Accent','–','A'],['Slide','','B'],
        ].map(([label,symbol,alt],i) => <div class="la-mod">
          <span class="la-mod-label">{label}</span><Lamp led={13+i}/><Contact index={13+i} title={label!}/>
          <span>{alt}</span><small>{['Note','Tie','Rest',''][i]} {symbol}</small></div>)}</div>
      </div>
      <div class="la-left-cell">
        <div class="la-cell"><span class="la-spec">𝄋</span><span>Back</span><Contact index={21} title="Back / Segno" size="wide"/></div>
        <div class="la-cell"><span class="la-spec">D.S.</span><Contact index={22} title="Tap / Write next" size="wide"/><span>Write / Next</span><small>Tap</small></div>
      </div>
    </div>
  </section>;
}
