/**
 * The LS-101 front panel as one component: the seven sections of sliders, knobs and switches, the key rail with the
 * PATCH selector, the performance controls and the keys; readout() gives a control's value in its unit for the hover
 * readout. Each control's input carries data-param, the panel parameter (src/ls101/panel.json) it sets. Why one input
 * handler on the panel rather than one per control: knobs and sliders fire bubbling input events, so one place sees
 * every change. VERIFIED: browser_check.py counts the 30 controls and the seven sections.
 */
import { LS101_PANEL, type Ls101Parameter, type Ls101Patch } from '../../../src/ls101/protocol.ts';
import { Knob, Fader } from '../../jl8000/src/controls.tsx';

export function readout(key: Ls101Parameter, value: number) {
  const d = LS101_PANEL[key],
    x = value / 127;
  if (d.choices.length) return d.choices[value];
  if (key === 'cutoff') {
    const hz=5*2**(10.7*x+.82*x**8);
    return hz>=1000 ? `≈${(hz/1000).toFixed(1)} kHz` : `≈${Math.round(hz)} Hz`;
  }
  if (key==='lfoRate') {
    const at=[0,24,56,88,120,127], hz=[.1,1.141,3.989,10.078,26.817,36.688];
    let i=0;while(i<4 && value>at[i+1]!) i++;
    return `${(hz[i]!*(hz[i+1]!/hz[i]!)**((value-at[i]!)/(at[i+1]!-at[i]!))).toFixed(2)} Hz`;
  }
  if (key==='tune') return `${Math.round(64.5*(value-64)/(value<64?64:63))} ct`;
  if (key==='bendVco') return `${(17.9435*x-15.1466*x*x+14.9549*x*x*x).toFixed(1)} st`;
  if (['attack','decay','release','portaTime'].includes(key)) {
    const t=(2**(5*x)-1)/31;
    const time=key==='attack'?Math.log(5)*(.0008+1.58*t):key==='portaTime'?.0014+.79*t:
      (key==='release'?.0013:.001)+(key==='release'?3.94:3.95)*t*(1+.27*t);
    return time<1 ? `≈${Math.round(time*1000)} ms` : `≈${time.toFixed(2)} s`;
  }
  return `${Math.round(x * 100)}%`;
}
type Actions = {
  change: (k: Ls101Parameter, v: number) => void;
  power: () => void;
  action: (id: string) => void;
};
const legends: Partial<Record<Ls101Parameter, string[]>> = {
  lfoWave: ['∿', '⊓', 'RND', 'NOISE'], range: ['16′', '8′', '4′', '2′'],
  pwm: ['ENV', 'MAN', 'LFO'], subMode: ['−1 SQ', '−2 SQ', '−2 PL'],
  vcaMode: ['ENV', 'GATE'], trigger: ['G+TR', 'GATE', 'LFO'],
  octave: ['L', 'M', 'H'], porta: ['AUTO', 'OFF', 'ON'],
};
export function Instrument({ patch, actions, keys, lever, menu }: {
  patch: Ls101Patch; actions: Actions; keys: unknown; lever: unknown; menu: unknown;
}) {
  const panelInput = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.dataset.param && input.value !== String(patch[input.dataset.param as Ls101Parameter]))
      actions.change(input.dataset.param as Ls101Parameter, Number(input.value));
  };
  const pot = (k: Ls101Parameter, label: string, kind = 'fader') => {
    const d = LS101_PANEL[k], max = d.choices.length ? d.choices.length - 1 : 127;
    const props = { id: k, elementId: 'p-' + k, param: k, fader: d.cc, initial: patch[k], max,
      origin: d.initial, label, aria: d.group + ' ' + d.label };
    const choices = legends[k];
    return <div class={`ls-pot ls-${kind} ls-${k}`} data-reverse={['vcaMode','trigger','subMode'].includes(k) ? 'true' : undefined}>
      {kind === 'dial' ? <Knob {...props} /> : <Fader {...props} />}
      {kind === 'fader' && <span class="ls-scale" aria-hidden="true"><span>10</span><span>5</span><span>0</span></span>}
      {choices && <span class="ls-choices" aria-hidden="true">{choices.map((v, i) =>
        <button type="button" tabindex="-1" aria-label={d.choices[i]} onClick={() => actions.change(k, i)}>{v}</button>)}</span>}
      <output class="ls-reading" id={'v-' + k} for={'p-' + k}>{readout(k, patch[k])}</output>
    </div>;
  };
  const section = (name: string, contents: unknown[], key = name.toLowerCase()) =>
    <section class={'ls-module ls-module-' + key} aria-label={name}>
      <h2>{name}</h2><div class="ls-channels">{contents}</div>
    </section>;
  const keycap = (id: string, label: string) => <div class="ls-cap">
    <i aria-hidden="true"></i><button type="button" id={id} aria-label={label} aria-pressed="false"
      onClick={id === 'power' ? actions.power : () => actions.action(id)}></button><span>{label}</span>
  </div>;
  const edit = (id: string, label: string) => <button class="btn" data-size="sm" data-variant="outline"
    type="button" id={id} onClick={() => actions.action(id)}>{label}</button>;
  return <section class="ls-instrument" aria-labelledby="instrument-name" onInput={panelInput}>
    <div class="ls-shell">
      <div class="ls-modules">
        {section('Tune',[pot('tune','TUNE','dial')],'tuning')}
        {section('Modulator',[pot('lfoRate','LFO / CLK'),pot('lfoWave','WAVE FORM','dial')])}
        {section('VCO',[pot('vcoMod','MOD'),pot('range','RANGE','dial'),pot('width','PULSE WIDTH'),pot('pwm','PWM','switch')])}
        {section('Source mixer',[pot('pulse','PULSE'),pot('saw','SAW'),pot('sub','SUB OSC'),pot('subMode','SUB','switch'),pot('noise','NOISE')],'mixer')}
        {section('VCF',[pot('cutoff','FREQ'),pot('resonance','RES'),pot('vcfEnv','ENV'),pot('vcfMod','MOD'),pot('keyFollow','KYBD')])}
        {section('VCA',[pot('vcaMode','MODE','switch')])}
        {section('ENV',[pot('trigger','TRIG','switch'),pot('attack','A'),pot('decay','D'),pot('sustain','S'),pot('release','R')])}
      </div>
      <div class="ls-rail">
        <div class="ls-power">{keycap('power','Power')}</div>
        <div class="ls-keygroup"><div>{keycap('load','Load')}{keycap('play','Play')}</div><small>Sequencer</small></div>
        <div class="ls-keygroup"><div>{keycap('down','Down')}{keycap('updown','U & D')}{keycap('up','Up')}</div><small>Arpeggio</small></div>
        <div class="ls-keygroup"><div>{keycap('hold','Hold')}{keycap('transpose-key','Key transpose')}</div><small>Legato / Rest</small></div>
        {menu}
        <div class="ls-signature"><span>defuss</span><h1 id="instrument-name">LS-101</h1><small>Libertas Synth</small></div>
      </div>
      <div class="ls-lower">
        <div class="ls-wheelhouse">
          <div class="ls-master">{pot('volume','VOLUME','dial')}{pot('portaTime','PORTAMENTO','dial')}</div>
          <div class="ls-performance"><div class="ls-amounts">{pot('bendVco','VCO')}{pot('bendVcf','VCF')}{pot('leverMod','LFO')}</div>
            <div class="ls-toggles">{pot('porta','PORTAMENTO','toggle')}{pot('octave','TRANSPOSE','toggle')}</div>
          </div><div class="ls-lever">{lever}<small>Bender</small></div>
        </div><div class="ls-keybed">{keys}</div>
      </div>
    </div>
    <div class="ls-tools">
      <span class="ls-edit">{edit('rest','Rest')}{edit('tie','Tie')}{edit('legato','Legato next')}</span>
      <span><i class="lamp" id="lfo-lamp" /> LFO</span><span id="sequence-status">0 / 100 steps</span>
      <span id="transpose-status">Transpose 0 st</span><span id="voice-status">Gate closed</span>
    </div>
  </section>;
}
