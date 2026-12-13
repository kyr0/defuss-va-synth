import { Reactive } from 'defuss-morph';
import type { Store } from 'defuss-store';
import { View } from '../../shared/site.tsx';
import { BANK_NAMES } from '../../../src/virus/protocol.ts';

/** The Vaccine B site's own views below the instrument; Presets, Record & render and the setting parts are shared.
 *  VERIFIED: browser_check.py opens every view and lists a bank's 128 patches in the Patches view. */

const Kbd = ({ children }: { children?: unknown }) => <kbd class="kbd">{children}</kbd>;
const Link = ({ to, children }: { to: string; children?: unknown }) => <a class="link" href={`#${to}`} data-router-link="">{children}</a>;

export const PlayView = () => (
  <View id="play" title="Play it like the hardware" prose contentId="play-help"
    description="The panel above is the instrument's front panel. Its sound engine runs on its own firmware in WebAssembly; the panel turns your moves into the parameter changes the hardware's controller would send.">
    <ol>
      <li>Press <strong>ON/OFF</strong> at the top right: the instrument boots the bundled free firmware, or your own image if you loaded one under <Link to="/setup">Firmware &amp; MIDI</Link> (it stays in this browser). The display shows the MIDI channel, bank, program and the patch's name.</li>
      <li>Play the keys with the mouse, a finger, a MIDI keyboard or the computer keyboard: <Kbd>A</Kbd>–<Kbd>K</Kbd> plays C to C, <Kbd>W</Kbd> <Kbd>E</Kbd> <Kbd>T</Kbd> <Kbd>Y</Kbd> <Kbd>U</Kbd> the black keys, <Kbd>Z</Kbd> and <Kbd>X</Kbd> shift the octave. The stick at the left bends the pitch and works the modulation wheel.</li>
      <li><strong>VALUE −/+</strong> steps through the programs, <strong>&lt; PARAMETER &gt;</strong> through the banks; the <Link to="/patches">Patches</Link> view lists them all by name.</li>
      <li>Turn any knob: the display names the parameter and shows its value, then returns to the patch.</li>
    </ol>
  </View>
);

/** What the Patches view shows: the bank chosen, its 128 names once read (null while reading or off), a message. */
export type PatchList = { bank: number; names: string[] | null; message: string };
const slot = (bank: number, program: number) => `${BANK_NAMES[bank - 1]}${String(program).padStart(3, '0')}`;

export const PatchesView = ({ list, onBank, onProgram }: { list: Store<PatchList>; onBank(bank: number): void; onProgram(program: number): void }) => (
  <View id="patches" title="Patches" description="The single patches in your firmware's banks A to H. Choose one to play it; the panel and the display follow.">
    <Reactive tag="div" class="row" role="group" aria-label="Bank" id="bank-tabs" store={list} render={() => [...BANK_NAMES].map((name, i) => (
      <button class="btn" data-size="sm" data-variant="outline" type="button" data-bank={i + 1} aria-pressed={String(list.value.bank === i + 1)} onClick={() => onBank(i + 1)}>Bank {name}</button>
    ))} />
    <Reactive tag="ol" class="vb-patch-list" id="patch-list" store={list} render={() => (list.value.names ?? []).map((name, program) => (
      <li key={`${list.value.bank}-${program}`}>
        <button class="btn" data-size="sm" data-variant="ghost" type="button" data-program={program} onClick={() => onProgram(program)}>
          <span class="vb-num">{slot(list.value.bank, program)}</span>{` ${name}`}
        </button>
      </li>
    ))} />
    <Reactive tag="p" class="muted" id="patch-message" role="status" store={list} render={() => list.value.message} />
  </View>
);

export const GuideView = () => (
  <View id="guide" title="How the Vaccine B is used" prose contentId="guide"
    description="A 1999 desktop synthesizer in the virtual analog style: two oscillators with a sub-oscillator, two filters, three LFOs, effects and 24 voices, run here on its own firmware.">
    <h3 class="h4">Choosing sounds</h3>
    <p>In SINGLE mode the whole panel edits one patch. <strong>VALUE −/+</strong> selects programs and <strong>&lt; PARAMETER &gt;</strong> banks; your firmware's banks appear as A to H, of which A and B are the instrument's memory. The VALUE knob does nothing on this page of the display; it edits whatever a menu or the AMOUNT button has chosen.</p>
    <h3 class="h4">Knobs that edit more than one thing</h3>
    <p>The two <strong>SELECT</strong> buttons in FILTERS choose which filter RESONANCE, ENV AMOUNT and KEYFOLLOW edit; their LEDs show it. On the hardware both buttons together select both filters; here pressing the lit one again does. CUTOFF moves both filters, CUTOFF 2 is the second filter's offset. An oscillator's <strong>SHAPE</strong> in its left half makes <strong>WAVE SEL / PW</strong> choose among 64 waves, in its right half the pulse width. <strong>OSC VOL</strong> sets the level in its left half and adds saturation in its right half.</p>
    <h3 class="h4">Buttons and LEDs</h3>
    <p><strong>FILT 1</strong> and <strong>FILT 2</strong> step each filter's mode (LP, HP, BP, BS), <strong>FILTER ROUTING</strong> the routing (SER 4, SER 6, PAR 4, SPLIT). An LFO's <strong>SHAPE</strong> steps sine, triangle, saw, square and WAVE, where VALUE picks the further shapes. An LFO's <strong>MODE</strong> (envelope mode) and <strong>SYNC</strong> switch on and off. An LFO's <strong>AMOUNT</strong> steps through its destinations: the one being edited flashes and VALUE sets its amount; afterwards every destination with an amount stays lit. The RATE LEDs pulse at the rate the knob sets.</p>
    <h3 class="h4">Menus</h3>
    <p><strong>EDIT</strong>, <strong>CTRL</strong>, <strong>EFFECTS</strong> and the EDIT buttons of LFO 1, LFO 2, the oscillators and the filters open menus of the parameters without a knob: unison, the modulation slots and LFO 3 under EDIT, the arpeggiator, bender and velocity under CTRL, delay and chorus under EFFECTS. Pressing the button again or <strong>&lt; PARAMETER &gt;</strong> steps through a menu, the VALUE knob and <strong>VALUE −/+</strong> edit, <strong>SINGLE</strong> leaves.</p>
    <h3 class="h4">Store, transpose and the definable knobs</h3>
    <p><strong>STORE</strong> opens the store page: <strong>&lt; PARAMETER &gt;</strong> picks bank A or B, VALUE the program, <strong>STORE</strong> again writes the patch there and <strong>SINGLE</strong> cancels. <strong>TRANSPOSE</strong> moves the patch by octaves, shown by its five LEDs; both buttons together are PANIC, here a second press within 0.4 s or a shift-click. <strong>DEFINABLE 1</strong> and <strong>2</strong> drive the destination the patch gives them (CTRL menu, Soft Knob-1 and -2 Single): a MIDI controller or a parameter.</p>
    <h3 class="h4">What this page adds, and what it leaves out</h3>
    <p>The keys, the stick and the views below the panel are this page's. Stored patches stay in the instrument's memory while the page is open; the <Link to="/presets">Presets</Link> view keeps sounds in this browser and exports them as .syx. MULTI and multi-single mode, the global settings, compare and naming on the store page are not here, and turning a knob shows its new value only, not the stored one beside it.</p>
  </View>
);
