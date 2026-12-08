import { noteKeys, noteName } from '../../../demo/score.ts';
import { REMOTE } from './protocol.ts';

/**
 * The performance keyboard: the LT-8000's 49 keys (C2-C6) on screen, the computer keyboard (A-K row, octave with Z/X)
 * and the bender/modulation lever. Notes go out on the Remote Control channel, so the firmware plays them as its own
 * keys: key mode, split point, arpeggiator and RPS apply. VERIFIED: browser_check.py holds C4 with the mouse; the
 * firmware echoes it as a key and the output peaks above 0.01.
 */
export const LOW = 36, KEYS = 49;
const black = (n: number) => [1, 3, 6, 8, 10].includes(n % 12);

export function keyboardMarkup(): string {
  const keys: string[] = [];
  let white = 0;
  for (let n = LOW; n < LOW + KEYS; n++) {
    const b = black(n);
    keys.push(`<button type="button" class="jp-key ${b ? 'jp-black' : 'jp-white'}" data-note="${n}" style="--i:${b ? white - 0.5 : white}" aria-label="${noteName(n)}" tabindex="-1"></button>`);
    if (!b) white++;
  }
  return `<div class="jp-keys" style="--whites:${white}" role="group" aria-label="Performance keyboard, ${KEYS} keys">${keys.join('')}</div>`;
}

type Send = (bytes: Uint8Array) => void;
export function attachKeyboard(root: HTMLElement, send: Send, octave: () => number, setOctave: (o: number) => void) {
  const held = new Map<number, number>(); // pointer id → note
  const down = new Set<number>();
  const key = (n: number) => root.querySelector<HTMLElement>(`.jp-key[data-note="${n}"]`);
  const on = (n: number, velocity: number) => { if (n < 0 || n > 127 || down.has(n)) return; down.add(n); key(n)?.classList.add('jp-down'); send(Uint8Array.of(0x90 | REMOTE, n, velocity)); };
  const off = (n: number) => { if (!down.delete(n)) return; key(n)?.classList.remove('jp-down'); send(Uint8Array.of(0x80 | REMOTE, n, 64)); };
  // Velocity from where the key is struck: near its front edge loud, near the back soft, as a player's finger.
  const velocity = (el: HTMLElement, y: number) => { const r = el.getBoundingClientRect(); return Math.max(20, Math.min(127, Math.round(30 + ((y - r.top) / r.height) * 97))); };
  const noteAt = (x: number, y: number) => { const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.jp-key'); return el && root.contains(el) ? el : null; };
  const keys = root.querySelector<HTMLElement>('.jp-keys')!;
  keys.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.jp-key');
    if (!el) return;
    keys.setPointerCapture(e.pointerId);
    const n = Number(el.dataset.note);
    held.set(e.pointerId, n); on(n, velocity(el, e.clientY));
  });
  keys.addEventListener('pointermove', (e) => {
    const was = held.get(e.pointerId);
    if (was === undefined) return;
    const el = noteAt(e.clientX, e.clientY), n = el ? Number(el.dataset.note) : undefined;
    if (n === was) return;
    off(was); held.delete(e.pointerId);
    if (el && n !== undefined) { held.set(e.pointerId, n); on(n, velocity(el, e.clientY)); }
  });
  const release = (e: PointerEvent) => { const n = held.get(e.pointerId); if (n !== undefined) off(n); held.delete(e.pointerId); };
  keys.addEventListener('pointerup', release);
  keys.addEventListener('pointercancel', release);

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
  return { all: () => [...down], show: (n: number, lit: boolean) => key(n)?.classList.toggle('jp-echo', lit) };
}

/** The lever: left/right bends the pitch, pushing it away (up) brings in LFO 2 modulation; it springs back. */
export function attachLever(lever: HTMLElement, send: Send) {
  const bend = lever.querySelector<HTMLInputElement>('#bend')!, mod = lever.querySelector<HTMLInputElement>('#modulation')!;
  const knob = lever.querySelector<HTMLElement>('.jp-lever-knob')!;
  const sendBend = (v: number) => { const u = v + 8192; send(Uint8Array.of(0xe0 | REMOTE, u & 127, u >> 7)); };
  const sendMod = (v: number) => send(Uint8Array.of(0xb0 | REMOTE, 1, v));
  const paint = () => { knob.style.setProperty('--x', String(Number(bend.value) / 8192)); knob.style.setProperty('--y', String(Number(mod.value) / 127)); };
  let id: number | undefined;
  const move = (e: PointerEvent) => {
    const r = lever.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height * 2 - 1));
    const b = Math.round(x * 8191), m = Math.round(y * 127);
    if (b !== Number(bend.value)) { bend.value = String(b); sendBend(b); }
    if (m !== Number(mod.value)) { mod.value = String(m); sendMod(m); }
    paint();
  };
  lever.addEventListener('pointerdown', (e) => { if (e.target instanceof HTMLInputElement) return; id = e.pointerId; lever.setPointerCapture(id); move(e); });
  lever.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const spring = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = undefined;
    if (bend.value !== '0') { bend.value = '0'; sendBend(0); }
    if (mod.value !== '0') { mod.value = '0'; sendMod(0); }
    paint();
  };
  lever.addEventListener('pointerup', spring);
  lever.addEventListener('pointercancel', spring);
  // Keyboard users move the two ranges; the bend springs back when it loses focus.
  bend.addEventListener('input', () => { sendBend(Number(bend.value)); paint(); });
  bend.addEventListener('blur', () => { if (bend.value !== '0') { bend.value = '0'; sendBend(0); paint(); } });
  mod.addEventListener('input', () => { sendMod(Number(mod.value)); paint(); });
  paint();
}
