import { createRef } from 'defuss-morph';
import { noteKeys, noteName } from '../../demo/score.ts';

/**
 * The performance keyboard both sites play their instrument with: 49 keys (C2-C6) on screen, the computer keyboard
 * (A-K row, octave with Z/X) and the bender/modulation lever. Each instrument passes the channel its notes go out on:
 * the JL8000 its Remote Control channel, so the firmware plays them as its own keys (key mode, split point,
 * arpeggiator and RPS apply); the Vaccine B channel 1, which its single plays.
 * Why a factory around each component: a component function runs again on every render and has no state of its own,
 * while the keys' held notes and the lever's pointer must outlive renders (defuss-morph: state lives outside it).
 * VERIFIED: both browser_check.py hold C4 with the mouse; the JL8000 echoes it as a key, and both outputs peak above 0.01.
 */
export const LOW = 36, KEYS = 49;
const black = (n: number) => [1, 3, 6, 8, 10].includes(n % 12);
type Send = (bytes: Uint8Array) => void;

export function createKeyboard({ send, octave, setOctave, channel, low = LOW, count = KEYS }: { low?: number; count?: number; send: Send; octave: () => number; setOctave: (o: number) => void; channel: number }) {
  const held = new Map<number, number>(); // pointer id → note
  const down = new Set<number>();
  const root = createRef<HTMLElement>();
  const key = (n: number) => root.current?.querySelector<HTMLElement>(`.jp-key[data-note="${n}"]`);
  const on = (n: number, velocity: number) => { if (n < 0 || n > 127 || down.has(n)) return; down.add(n); key(n)?.classList.add('jp-down'); send(Uint8Array.of(0x90 | channel, n, velocity)); };
  const off = (n: number) => { if (!down.delete(n)) return; key(n)?.classList.remove('jp-down'); send(Uint8Array.of(0x80 | channel, n, 64)); };
  // Velocity from where the key is struck: near its front edge loud, near the back soft, as a player's finger.
  const velocity = (el: HTMLElement, y: number) => { const r = el.getBoundingClientRect(); return Math.max(20, Math.min(127, Math.round(30 + ((y - r.top) / r.height) * 97))); };
  const keyAt = (x: number, y: number) => { const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.jp-key'); return el && root.current?.contains(el) ? el : null; };
  const press = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.jp-key');
    if (!el) return;
    root.current!.setPointerCapture(e.pointerId);
    const n = Number(el.dataset.note);
    held.set(e.pointerId, n); on(n, velocity(el, e.clientY));
  };
  // A finger sliding over the keys plays each key it reaches.
  const slide = (e: PointerEvent) => {
    const was = held.get(e.pointerId);
    if (was === undefined) return;
    const el = keyAt(e.clientX, e.clientY), n = el ? Number(el.dataset.note) : undefined;
    if (n === was) return;
    off(was); held.delete(e.pointerId);
    if (el && n !== undefined) { held.set(e.pointerId, n); on(n, velocity(el, e.clientY)); }
  };
  const release = (e: PointerEvent) => { const n = held.get(e.pointerId); if (n !== undefined) off(n); held.delete(e.pointerId); };

  // Computer keys: A W S E D F T G Y H U J K as on most software instruments (demo/score.ts noteKeys), Z/X octave.
  const typed = new Map<string, number>();
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(e.target.type) || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') { setOctave(Math.max(-3, Math.min(3, octave() + (e.code === 'KeyZ' ? -1 : 1)))); return; }
    const step = noteKeys.get(e.code);
    if (step === undefined) return;
    const n = 60 + 12 * octave() + step;
    typed.set(e.code, n); on(n, 100);
    e.preventDefault();
  });
  addEventListener('keyup', (e) => { const n = typed.get(e.code); if (n !== undefined) { typed.delete(e.code); off(n); } });
  addEventListener('blur', () => { for (const n of down) off(n); typed.clear(); held.clear(); });

  const Keys = () => {
    const keys = [];
    let white = 0;
    for (let n = low; n < low + count; n++) {
      const b = black(n);
      keys.push(<button type="button" class={`jp-key ${b ? 'jp-black' : 'jp-white'}`} data-note={n} style={`--i:${b ? white - 0.5 : white}`} aria-label={noteName(n)} tabindex="-1" />);
      if (!b) white++;
    }
    return (
      <div ref={root} class="jp-keys" style={`--whites:${white}`} role="group" aria-label={`Performance keyboard, ${count} keys`}
        onPointerDown={press} onPointerMove={slide} onPointerUp={release} onPointerCancel={release}>{keys}</div>
    );
  };
  /** `all`: the notes held now; `show`: lights a key the instrument reports as played (its own key echo). */
  return { Keys, all: () => [...down], show: (n: number, lit: boolean) => key(n)?.classList.toggle('jp-echo', lit) };
}

/** The lever: left/right bends the pitch, pushing it away (up) brings in modulation; it springs back. Keyboard users
 *  move its two ranges, and the bend springs back when it loses focus. */
export function createLever(send: Send, channel: number) {
  const lever = createRef<HTMLElement>(), bend = createRef<HTMLInputElement>(), mod = createRef<HTMLInputElement>(), knob = createRef<HTMLElement>();
  const sendBend = (v: number) => { const u = v + 8192; send(Uint8Array.of(0xe0 | channel, u & 127, u >> 7)); };
  const sendMod = (v: number) => send(Uint8Array.of(0xb0 | channel, 1, v));
  const paint = () => { knob.current!.style.setProperty('--x', String(Number(bend.current!.value) / 8192)); knob.current!.style.setProperty('--y', String(Number(mod.current!.value) / 127)); };
  const center = () => {
    if (bend.current!.value !== '0') { bend.current!.value = '0'; sendBend(0); }
    if (mod.current!.value !== '0') { mod.current!.value = '0'; sendMod(0); }
    paint();
  };
  let id: number | undefined;
  const move = (e: PointerEvent) => {
    const r = lever.current!.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height * 2 - 1));
    const b = Math.round(x * 8191), m = Math.round(y * 127);
    if (b !== Number(bend.current!.value)) { bend.current!.value = String(b); sendBend(b); }
    if (m !== Number(mod.current!.value)) { mod.current!.value = String(m); sendMod(m); }
    paint();
  };
  const grab = (e: PointerEvent) => { if (e.target instanceof HTMLInputElement) return; id = e.pointerId; lever.current!.setPointerCapture(id); move(e); };
  const drag = (e: PointerEvent) => { if (e.pointerId === id) move(e); };
  const letGo = (e: PointerEvent) => { if (e.pointerId !== id) return; id = undefined; center(); };

  return ({ class: cls = '', label, modLabel }: { class?: string; label: string; modLabel: string }) => (
    <div ref={lever} class={`jp-lever ${cls}`.trim()} id="lever" role="group" aria-label={label}
      onPointerDown={grab} onPointerMove={drag} onPointerUp={letGo} onPointerCancel={letGo}>
      <input ref={bend} type="range" id="bend" min="-8192" max="8191" value="0" aria-label="Pitch bend"
        onInput={() => { sendBend(Number(bend.current!.value)); paint(); }}
        onBlur={() => { if (bend.current!.value !== '0') { bend.current!.value = '0'; sendBend(0); paint(); } }} />
      <input ref={mod} type="range" id="modulation" min="0" max="127" value="0" aria-label={modLabel} onInput={() => { sendMod(Number(mod.current!.value)); paint(); }} />
      <span ref={knob} class="jp-lever-knob" aria-hidden="true" />
    </div>
  );
}
