import { noteKeys } from '../../../demo/score.ts';

type Actions = {contact(index: number, down: boolean): void; note(note: number, down: boolean, accent?: boolean): void; run(): void; live(): boolean;
  /** Switches audio on; resolves true when the board runs. */ wake(): Promise<boolean>};
/** Model separate switch contacts, including concurrent touches. The controller scans a matrix. A press while audio is
 *  off switches it on and reaches the board once it runs; if audio cannot start, the press is dropped. */
export function bindContacts(actions: Actions) {
  type Switch = {button: HTMLButtonElement; owners: Set<string>; high: boolean; last: number; edges: boolean[]; timer?: number};
  const keys = new Map<number, Switch>();
  const notes = new Map<string, number>();
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-contact]')) {
    const index = Number(button.dataset.contact);
    const state: Switch = {button, owners:new Set(), high:false, last:-Infinity, edges:[]};
    keys.set(index, state);
    const deliver = () => {
      if (!state.edges.length || state.timer !== undefined || !actions.live()) return;
      const wait = state.last + 48 - performance.now();
      if (wait > 0) {
        state.timer = window.setTimeout(() => {state.timer = undefined; deliver();}, Math.ceil(wait));
        return;
      }
      const high = state.edges.shift()!;
      state.high = high; state.last = performance.now(); actions.contact(index, high);
      button.toggleAttribute('data-held',high); button.setAttribute('aria-pressed',String(high));
      deliver();
    };
    const down = (owner: string) => {
      if (state.owners.has(owner)) return;
      const open = state.owners.size === 0;
      state.owners.add(owner);
      if (!open) return;
      state.edges.push(true);
      if (actions.live()) deliver();
      else void actions.wake().then(live => {
        if (live) deliver();
        else { state.edges.length = 0; state.owners.clear(); button.removeAttribute('data-held'); button.setAttribute('aria-pressed','false'); }
      });
    };
    const up = (owner: string) => {
      if (state.owners.delete(owner) && !state.owners.size) {state.edges.push(false); deliver();}
    };
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      button.setPointerCapture(e.pointerId); down('p' + e.pointerId);
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture'] as const)
      button.addEventListener(type, e => up('p' + e.pointerId));
    button.addEventListener('keydown', e => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault(); if (!e.repeat) down('key');
    });
    button.addEventListener('keyup', e => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault(); up('key');
    });
    button.addEventListener('blur', () => up('key'));
    // Switch control, voice control and assistive technologies may activate by click alone.
    button.addEventListener('click', e => { if (!e.detail && !state.owners.size) {down('at'); up('at');} });
  }
  function release() {
    for (const [index, state] of keys) {
      clearTimeout(state.timer); state.timer = undefined; state.edges.length = 0; state.owners.clear();
      if (state.high) actions.contact(index, false);
      state.high = false; state.last = -Infinity;
      state.button.removeAttribute('data-held'); state.button.setAttribute('aria-pressed','false');
    }
    for (const note of notes.values()) actions.note(note, false);
    notes.clear();
  }
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || !actions.live() || e.ctrlKey || e.metaKey || e.altKey || e.repeat ||
        document.querySelector('dialog[open]') || (e.target as Element)?.closest('select,input,textarea,[contenteditable=true]')) return;
    if (e.code === 'Space' && !(e.target as Element)?.closest('button,a')) { e.preventDefault(); actions.run(); return; }
    const key = noteKeys.get(e.code);
    if (key === undefined) return;
    // Shift accents the note, as velocity 100 and up does over MIDI.
    e.preventDefault(); notes.set(e.code, 36 + key); actions.note(36 + key, true, e.shiftKey);
  });
  window.addEventListener('keyup', e => {
    const note = notes.get(e.code);
    if (note !== undefined) { notes.delete(e.code); actions.note(note, false); }
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  return release;
}
