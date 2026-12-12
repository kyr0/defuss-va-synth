import { createRef, morph } from 'defuss-morph';
import type { Store } from 'defuss-store';
import type { Ls101Patch } from '../../../src/ls101/protocol.ts';
import { FACTORY } from './patches.ts';
import type { Preset } from './state.ts';

/**
 * The PATCH selector on the panel, with arrows that step to the previous or next patch (wrapping around) and SAVE and
 * DELETE beside it: the user's own patches (the Presets view's library, in this browser) above the factory patches by group. Selecting one moves the panel to it; moving a control turns the
 * selection into "Edited patch". SAVE stores the panel under a name, replacing the user patch of that name; DELETE
 * removes the selected user patch, after asking; factory patches stay.
 * Why a dialog for the name and the question rather than the browser's prompt() and confirm(): those block the page,
 * the audio thread's messages and the keyboard handlers until answered, and cannot be styled.
 * VERIFIED: site.test.ts checks the list and saving by name; browser_check.py saves, selects and deletes a patch.
 */
export const USER = 'user:';
export const EDITED = '';
export const NAME_LENGTH = 40;

type Entry = { value: string; name: string };
/** The selector's groups: "My patches" (when there are any), then the factory groups in their order. */
export function patchGroups(presets: readonly Preset[]): { label: string; entries: Entry[] }[] {
  const groups: { label: string; entries: Entry[] }[] = [];
  for (const f of FACTORY) {
    const last = groups.at(-1), entry = { value: f.name, name: f.name };
    if (last?.label === f.group) last.entries.push(entry);
    else groups.push({ label: f.group, entries: [entry] });
  }
  return presets.length ? [{ label: 'My patches', entries: presets.map((p) => ({ value: USER + p.id, name: p.name })) }, ...groups] : groups;
}
/** The patch a selector value names: a user patch by id, a factory patch by name. */
export function lookup(value: string, presets: readonly Preset[]): { name: string; patch: Ls101Patch } | undefined {
  if (value.startsWith(USER)) return presets.find((p) => USER + p.id === value);
  return FACTORY.find((f) => f.name === value);
}
/** The library after saving `patch` as `name`: the user patch of that name takes it (keeping its id), else a new one
 *  goes first. */
export function saveAs(presets: readonly Preset[], name: string, patch: Ls101Patch, saved: string, newId: string): { presets: Preset[]; id: string } {
  const same = presets.find((p) => p.name === name);
  if (same) return { id: same.id, presets: presets.map((p) => (p === same ? { ...p, saved, patch: { ...patch } } : p)) };
  return { id: newId, presets: [{ id: newId, name, saved, patch: { ...patch } }, ...presets] };
}

export function createPatchMenu({ library, panel, load }: {
  library: Store<{ presets: Preset[] }>; panel: () => Ls101Patch; load: (patch: Ls101Patch, value: string) => void;
}) {
  const select = createRef<HTMLSelectElement>(), remove = createRef<HTMLButtonElement>(), dialog = createRef<HTMLDialogElement>();
  const title = createRef<HTMLHeadingElement>(), name = createRef<HTMLInputElement>(), note = createRef<HTMLParagraphElement>();
  const confirm = createRef<HTMLButtonElement>();
  let value = FACTORY[0]!.name, asking: 'save' | 'delete' = 'save';

  const options = () => [
    <option value={EDITED} disabled>Edited patch</option>,
    ...patchGroups(library.value.presets).map((g) => <optgroup label={g.label}>{g.entries.map((e) => <option value={e.value}>{e.name}</option>)}</optgroup>),
  ];
  /** Shows `value` in the selector; DELETE only for a user patch. */
  function show(next = value) {
    value = next;
    if (!select.current) return;
    morph(select.current, options());
    select.current.value = value;
    remove.current!.disabled = !value.startsWith(USER);
  }
  // The Presets view stores, renames, imports and deletes in the same library.
  library.subscribe((s) => s.presets, (presets) => show(value.startsWith(USER) && !presets.some((p) => USER + p.id === value) ? EDITED : value));

  function ask(kind: 'save' | 'delete') {
    asking = kind;
    const current = lookup(value, library.value.presets);
    const user = value.startsWith(USER) ? current?.name ?? '' : '';
    title.current!.textContent = kind === 'save' ? 'Save the panel as a patch' : `Delete “${user}”?`;
    name.current!.hidden = note.current!.hidden = kind !== 'save';
    name.current!.required = kind === 'save';
    name.current!.value = user;
    confirm.current!.textContent = kind === 'save' ? 'Save' : 'Delete';
    dialog.current!.returnValue = '';
    dialog.current!.showModal();
    if (kind === 'save') name.current!.select();
  }
  function answered() {
    if (dialog.current!.returnValue !== 'ok') return;
    if (asking === 'save') {
      // A name of spaces only passes `required`; it saves as "Untitled", as the Presets view does.
      const saved = saveAs(library.value.presets, name.current!.value.trim().slice(0, NAME_LENGTH) || 'Untitled', panel(), new Date().toISOString(), crypto.randomUUID());
      value = USER + saved.id;
      library.set('presets', saved.presets);
    } else {
      const id = value.slice(USER.length);
      value = EDITED;
      library.update((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
    }
    show();
  }
  const choose = () => {
    const next = select.current!.value, found = lookup(next, library.value.presets);
    if (found) { value = next; remove.current!.disabled = !next.startsWith(USER); load(found.patch, next); }
  };
  /** The patch `by` places away in list order, wrapping around; from an edited patch, the first or the last.
   *  VERIFIED: browser_check.py steps forward, back, and back past the first patch to the last. */
  const step = (by: number) => {
    const values = [...select.current!.options].filter((o) => !o.disabled).map((o) => o.value);
    const at = values.indexOf(select.current!.value);
    select.current!.value = values[at < 0 ? (by > 0 ? 0 : values.length - 1) : (at + by + values.length) % values.length]!;
    choose();
  };
  const arrow = (by: number, d: string) => (
    <button type="button" id={by < 0 ? 'patch-prev' : 'patch-next'} class="ls-patch-btn ls-patch-step" aria-label={by < 0 ? 'Previous patch' : 'Next patch'}
      title={by < 0 ? 'Previous patch' : 'Next patch'} onClick={() => step(by)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></button>
  );

  const Menu = () => (
    <div class="ls-patch" role="group" aria-label="Patches">
      <label for="patch">Patch</label>
      {arrow(-1, 'M15 18l-6-6 6-6')}
      <select id="patch" ref={select} onChange={choose}>{options()}</select>
      {arrow(1, 'M9 18l6-6-6-6')}
      <button type="button" id="patch-save" class="ls-patch-btn" onClick={() => ask('save')}>Save</button>
      <button type="button" id="patch-delete" class="ls-patch-btn" ref={remove} disabled onClick={() => ask('delete')}>Delete</button>
      <dialog class="ls-dialog" ref={dialog} aria-labelledby="patch-dialog-title" onClose={answered}>
        <form method="dialog">
          <h2 id="patch-dialog-title" ref={title} />
          <input id="patch-name" ref={name} class="input" maxlength={NAME_LENGTH} placeholder="Patch name" aria-label="Patch name" autocomplete="off" />
          <p class="ls-dialog-note" ref={note}>A user patch of the same name is replaced.</p>
          <div class="ls-dialog-buttons">
            <button class="btn" data-size="sm" id="patch-confirm" value="ok" ref={confirm}>Save</button>
            <button class="btn" data-size="sm" data-variant="outline" type="button" onClick={() => dialog.current!.close()}>Cancel</button>
          </div>
        </form>
      </dialog>
    </div>
  );
  return { Menu, show, edited: () => show(EDITED) };
}
