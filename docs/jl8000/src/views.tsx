import { Reactive } from 'defuss-morph';
import type { Store } from 'defuss-store';
import { categories, type BestOf, type Take } from '../../../demo/best-of.ts';
import { View } from '../../shared/site.tsx';

/** The JL8000 site's own views below the instrument; Presets, Record & render and the setting parts are shared. */

const Kbd = ({ children }: { children?: unknown }) => <kbd class="kbd">{children}</kbd>;

export const PlayView = ({ prefs }: { prefs: Store<{ octave: number }> }) => (
  <View id="play" title="Play it like the hardware" prose
    description="The panel above is the instrument's own front panel. Its firmware runs in WebAssembly and decides what every button, knob and LED does, and what the display shows.">
    <ol>
      <li>Press <strong>Power</strong>. The display greets you, then shows the current performance.</li>
      <li>Play the keys with the mouse, a finger, a MIDI keyboard or the computer keyboard: <Kbd>A</Kbd>–<Kbd>K</Kbd> plays C to C, <Kbd>W</Kbd> <Kbd>E</Kbd> <Kbd>T</Kbd> <Kbd>Y</Kbd> <Kbd>U</Kbd> the sharps, <Kbd>Z</Kbd> and <Kbd>X</Kbd> shift the octave (<Reactive tag="output" id="octave" store={prefs} render={() => { const o = prefs.value.octave; return o > 0 ? `+${o}` : String(o); }} />). Strike a key near its front edge to play louder.</li>
      <li>Pick sounds as on the hardware: <strong>BANK/VALUE</strong> steps through performances, the <strong>1–8</strong> buttons choose within a bank, <strong>PERFORM/PATCH</strong> switches between performances and single patches.</li>
      <li>Hold <strong>SHIFT/EXIT</strong> while you move a knob or slider to read its value on the display. Knobs and sliders follow the sound you select.</li>
    </ol>
  </View>
);

/**
 * The Demos view: MP3 recordings of the best-of takes (demo/best-of.json), the demo songs first, then the phrases by
 * category, each with the browser's own audio player; starting one stops the one before. Why recordings rather than
 * playing the takes live, as demo/ does: they play at once, with no firmware boot and no audio worklet, and leave the
 * instrument above alone. VERIFIED: site.test.ts finds a recording for every take and a take for every recording.
 */
export const demoPath = (take: Take) => `demos/${take.category ? 'patterns' : 'songs'}/${take.id}.mp3`;
const Demo = ({ take, meta }: { take: Take; meta: string }) => (
  <li class="demo">
    <div class="demo-head"><span class="demo-name">{take.name}</span><span class="muted">{meta}</span></div>
    <audio controls preload="none" src={demoPath(take)} aria-label={take.name} />
  </li>
);
export const Demos = ({ bestOf }: { bestOf: BestOf }) => (
  <>
    <h3 class="h4">Demo songs</h3>
    <ul class="demo-list demo-songs">{bestOf.songs.map((take) => <Demo take={take} meta={`Demo song ${take.number}`} />)}</ul>
    {Object.entries(categories).map(([category, title]) => {
      const takes = bestOf.patterns.filter((take) => take.category === category);
      return takes.length ? [
        <h3 class="h4">{title}</h3>,
        <ul class="demo-list">{takes.map((take) => <Demo take={take} meta={`${take.kind === 'performance' ? 'Performance' : 'Patch'} ${take.number}`} />)}</ul>,
      ] : null;
    })}
  </>
);
/** Every player of the Demos view, to pause them when the view is left (a hidden player cannot be stopped). */
export const demoPlayers = () => document.querySelectorAll<HTMLAudioElement>('#demo-list audio');
export const DemosView = ({ bestOf }: { bestOf: BestOf }) => (
  <View id="demos" title="Demos" content=""
    description="The free firmware's demo songs, and short phrases played on its patches and performances, recorded as MP3. Press play on any of them; starting one stops the one before.">
    {/* play does not bubble; a capturing listener on the list hears it from every player. */}
    <div id="demo-list" onPlayCapture={(e: Event) => { for (const a of demoPlayers()) if (a !== e.target) a.pause(); }}><Demos bestOf={bestOf} /></div>
  </View>
);

export const GuideView = () => (
  <View id="guide" title="How the JL8000 is used" prose contentId="guide"
    description="The original vendor's 1996 analog-modeling synthesizer, best known for its Super Saw. A performance layers two patches, Upper and Lower; the panel edits the part PANEL SELECT names.">
    <h3 class="h4">Choosing sounds</h3>
    <p><strong>PERFORM/PATCH</strong> switches between performances (two patches with key mode, arpeggiator and effects) and single patches; its LED is lit for performances. <strong>BANK/VALUE DOWN/UP</strong> steps through banks, the <strong>1–8</strong> buttons pick within one, and the display names the sound.</p>
    <h3 class="h4">Editing</h3>
    <p>Every knob and slider edits the sound at once; an asterisk on the display marks an edited sound. <strong>PANEL SELECT</strong> chooses whether the panel edits the Upper or the Lower patch. The waveform, type and mode buttons step through the choices their LEDs list. Hold <strong>SHIFT/EXIT</strong> while you move a control to read its value.</p>
    <h3 class="h4">Key mode, arpeggiator and RPS</h3>
    <p><strong>KEY MODE</strong> plays one patch (SINGLE), both stacked (DUAL) or one each side of the split point (SPLIT). The arpeggiator plays held chords: <strong>ON/OFF</strong>, <strong>MODE</strong> (up, down, up and down, random; all three LEDs for RPS, one-finger patterns), <strong>RANGE</strong> in octaves, <strong>ARP HOLD</strong> and <strong>TEMPO</strong>. <strong>ARP HOLD</strong> and <strong>REC</strong> together play the preset patterns (ROM PLAY).</p>
    <h3 class="h4">Motion control</h3>
    <p>The instrument records knob and slider moves and plays them back in a loop. Hold <strong>REC</strong> and press <strong>MOTION CONTROL 1</strong> or <strong>2</strong>: recording starts with the first knob or slider you move (any but VOLUME and TEMPO). The motion button alone plays it back.</p>
    <h3 class="h4">The shifted functions</h3>
    <p><strong>SHIFT</strong> with a number button opens the pages printed above it: performance common and part settings, individual trigger, MIDI parameters and switches, setup, initialize and utility, effects. The red labels below the buttons are the RPS pattern functions. <strong>SHIFT/EXIT</strong> and <strong>WRITE</strong> together set every parameter to where the knobs and sliders stand (MANUAL).</p>
    <h3 class="h4">What this page adds, and what it leaves out</h3>
    <p><strong>WRITE</strong> stores into the instrument's memory for as long as the page stays open; the <a class="link" href="#/presets" data-router-link="">Presets</a> view keeps sounds in this browser and exports them as .syx. <a class="link" href="#/render" data-router-link="">Record and render</a> turns a take into a WAV file. The ribbon controller's strip and the pedal inputs are not modeled; the ribbon's RELATIVE and HOLD buttons work.</p>
  </View>
);
