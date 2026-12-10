import { Reactive, createRef } from 'defuss-morph';
import { createRouter } from 'defuss-dom-router';
import type { Store } from 'defuss-store';

/**
 * The parts both instrument sites share around their panel: the header with a link per view, a view's card, the
 * Presets and Record & render views, the firmware setting and the router. Each takes the site's stores and the
 * instrument's own actions as props, so a site supplies what differs (texts, how a sound is captured, loaded or
 * rendered) and nothing it shares. Why shared rather than kept per site: the two sites had the same markup and
 * handlers twice, which drifted apart in small ways. VERIFIED: both browser_check.py drive every view.
 */

type Route = { id: string; path: string; label: string };

export const Header = ({ name, routes, session }: { name: string; routes: Route[]; session: Store<{ status: string }> }) => (
  <header class="site-header">
    <a class="site-title" href="#/" data-router-link="">defuss <span>/</span> {name}</a>
    <nav class="site-nav" aria-label="Views">
      {routes.map((r) => <a class="btn" data-variant="ghost" data-size="sm" href={`#${r.path}`} data-router-link="" data-route={r.id}>{r.label}</a>)}
    </nav>
    <Reactive tag="p" class="site-status" id="status" role="status" aria-live="polite" store={session} render={() => session.value.status} />
  </header>
);

export const Footer = ({ children }: { children?: unknown }) => <footer class="site-footer"><p>{children}</p></footer>;

/** A view below the instrument: its card, shown while the URL names it (startRouter). Its content is a stack of
 *  controls, or `prose`, or laid out by `content` (a class). */
export const View = ({ id, title, description, prose, content, contentId, children }: {
  id: string; title?: string; description?: string; prose?: boolean; content?: string; contentId?: string; children?: unknown;
}) => (
  <section data-view={id} class="card view" aria-labelledby={title ? `${id}-title` : undefined} hidden={id !== 'play'}>
    {title && (
      <div class="card-header">
        <h2 class="card-title" id={`${id}-title`}>{title}</h2>
        {description && <p class="card-description">{description}</p>}
      </div>
    )}
    <div class={`card-content ${content ?? (prose ? 'prose' : 'stack')}`.trim()} id={contentId}>{children}</div>
  </section>
);

export const NotFound = () => (
  <section data-view="missing" class="card view" hidden>
    <div class="card-content"><p>No such page. <a class="link" href="#/" data-router-link="">Back to the instrument.</a></p></div>
  </section>
);

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const presetFile = (name: string, extension: string) => `${name.replace(/[^\w.-]+/g, '_') || 'preset'}.${extension}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Preset = { id: string; name: string; saved: string };
/** What the instrument does with presets; each action resolves to the message the view shows. */
export type PresetActions<P extends Preset> = {
  store(name: string): Promise<string>;
  load(preset: P): Promise<string>;
  syx(presets: P[]): Blob;
  import(file: File): Promise<string>;
};

/** The Presets view: store the current sound under a name, rename, load, export and delete presets, import .syx. */
export function PresetsView<P extends Preset>({ library, nameLength, placeholder, description, exportName, actions, extension = 'syx' }: {
  library: Store<{ presets: P[] }>; nameLength: number; placeholder: string; description: string; exportName: string; extension?: string; actions: PresetActions<P>;
}) {
  const message = createRef<HTMLElement>(), name = createRef<HTMLInputElement>();
  const say = (text: string) => { message.current!.textContent = text; };
  const run = (work: () => Promise<string>) => work().then(say, (error) => say(messageOf(error)));
  const rename = (preset: P, value: string) => {
    const next = value.trim().slice(0, nameLength);
    if (next) library.update((l) => ({ presets: l.presets.map((p) => (p.id === preset.id ? { ...p, name: next } : p)) }));
  };
  const rows = () => library.value.presets.length
    ? library.value.presets.map((p) => (
      <tr key={p.id} class="table-row" id={`preset-${p.id}`}>
        <td class="table-cell"><input class="input" data-size="sm" maxlength={nameLength} value={p.name} data-id={p.id} aria-label={`Name of preset ${p.name}`}
          onChange={(e: Event) => rename(p, (e.currentTarget as HTMLInputElement).value)} /></td>
        <td class="table-cell muted">{new Date(p.saved).toLocaleString()}</td>
        <td class="table-cell actions">
          <button class="btn" data-size="sm" type="button" data-action="load" data-id={p.id} onClick={() => run(() => actions.load(p))}>Load</button>
          <button class="btn" data-size="sm" data-variant="outline" type="button" data-action="export" data-id={p.id} onClick={() => download(actions.syx([p]), presetFile(p.name, extension))}>Export</button>
          <button class="btn" data-size="sm" data-variant="ghost" type="button" data-action="delete" data-id={p.id}
            onClick={() => library.update((l) => ({ presets: l.presets.filter((q) => q.id !== p.id) }))}>Delete</button>
        </td>
      </tr>
    ))
    : <tr class="table-row"><td class="table-cell muted" colspan="3">No presets yet. Switch the instrument on, find a sound and store it.</td></tr>;
  return (
    <View id="presets" title="Presets" description={description}>
      <form class="row" id="preset-form" onSubmit={(e: Event) => {
        e.preventDefault();
        run(async () => { const text = await actions.store(name.current!.value.trim().slice(0, nameLength)); name.current!.value = ''; return text; });
      }}>
        <label class="label" for="preset-name">Name</label>
        <input ref={name} class="input" id="preset-name" maxlength={nameLength} placeholder={placeholder} autocomplete="off" />
        <button class="btn" type="submit" id="preset-store">Store current sound</button>
      </form>
      <div class="table-container">
        <table class="table">
          <thead><tr class="table-row"><th class="table-head">Name</th><th class="table-head">Stored</th><th class="table-head"><span class="sr-only">Actions</span></th></tr></thead>
          <Reactive tag="tbody" id="preset-list" store={library} render={rows} />
        </table>
      </div>
      <div class="row">
        <label class="btn" data-variant="outline" for="preset-import">Import .{extension}…</label>
        <input class="sr-only" type="file" id="preset-import" accept={extension === 'syx' ? '.syx,.mid,application/octet-stream' : `.${extension}`} onChange={(e: Event) => {
          const input = e.currentTarget as HTMLInputElement, file = input.files?.[0];
          input.value = '';
          if (file) run(() => actions.import(file));
        }} />
        <Reactive tag="span" store={library} render={() => (
          <button class="btn" data-variant="outline" type="button" id="preset-export-all" disabled={!library.value.presets.length}
            onClick={() => download(actions.syx(library.value.presets), exportName)}>Export all as .{extension}</button>
        )} />
      </div>
      <p ref={message} class="muted" id="preset-message" role="status" />
    </View>
  );
}

type Take = { seconds: number; events: unknown[] };
type RenderState = { state: 'idle' | 'rendering' | 'done' | 'failed'; progress: number; message: string; url: string; file: string };
type RenderSession = { power: string; recording: boolean; take: Take | null; render: RenderState };
type RenderPrefs = { sampleRate: number; tail: number };
const setRender = (session: Store<RenderSession>, r: Partial<RenderState>) => session.update((s) => ({ ...s, render: { ...s.render, ...r } }));

/** The Record & render view: record a take (the instrument's `onRecord`), then render it offline to a WAV file. */
export function RenderView({ description, session, prefs, onRecord, onRender }: {
  description: string; session: Store<RenderSession>; prefs: Store<RenderPrefs>; onRecord(): void; onRender(): void;
}) {
  const take = () => { const t = session.value.take; return t ? `Take: ${t.seconds.toFixed(1)} s, ${t.events.length} messages.` : 'No take yet.'; };
  return (
    <View id="render" title="Record and render" description={description}>
      <Reactive tag="div" class="row" store={session} render={() => {
        const recording = session.value.recording;
        return [
          <button class="btn" type="button" id="record" data-variant="destructive" aria-pressed={String(recording)} onClick={onRecord}>{recording ? '■ Stop' : '● Record'}</button>,
          <span id="take-info" class="muted">{recording ? 'Recording… play now.' : take()}</span>,
        ];
      }} />
      <div class="row">
        <label class="label" for="sample-rate">Sample rate</label>
        <select class="select" id="sample-rate" onChange={(e: Event) => prefs.set('sampleRate', Number((e.currentTarget as HTMLSelectElement).value))}>
          {[[44100, '44.1 kHz'], [48000, '48 kHz'], [96000, '96 kHz']].map(([rate, label]) => <option value={String(rate)} selected={rate === prefs.value.sampleRate}>{label}</option>)}
        </select>
        <label class="label" for="tail">Release tail (s)</label>
        <input class="input narrow" id="tail" type="number" min="0" max="30" step="1" value={String(prefs.value.tail)} onChange={(e: Event) => {
          const input = e.currentTarget as HTMLInputElement, t = Math.max(0, Math.min(30, Math.round(Number(input.value)) || 0));
          input.value = String(t); prefs.set('tail', t);
        }} />
        <Reactive tag="span" store={session} render={() => {
          const s = session.value;
          return <button class="btn" type="button" id="render-wav" disabled={s.recording || !s.take || s.power === 'booting' || s.render.state === 'rendering'} onClick={onRender}>Render WAV</button>;
        }} />
      </div>
      <Reactive tag="div" class="stack" store={session} render={() => {
        const r = session.value.render;
        return [
          <progress class="progress" id="render-progress" max="1" value={String(r.progress)} hidden={r.state !== 'rendering'} />,
          <p class="muted" id="render-message" role="status">{r.message}</p>,
          <div class="row" id="render-result" hidden={r.state !== 'done'}>
            <audio id="render-audio" controls src={r.url || undefined} />
            <a class="btn" data-variant="outline" id="render-download" href={r.url || undefined} download={r.file}>Download WAV</a>
          </div>,
        ];
      }} />
    </View>
  );
}

/** Renders the recorded take offline in the site's render worker (render-worker.js beside the page), with the
 *  firmware `firmware()` gives, into session.render: progress, then the WAV's URL and file name, or the failure. */
export async function renderTake({ session, prefs, assetBase, firmware, prefix }: {
  session: Store<RenderSession>; prefs: Store<RenderPrefs>; assetBase: URL; firmware?: () => Promise<{ bytes: Uint8Array; verified: boolean }>; prefix: string;
}) {
  const take = session.value.take;
  if (!take) return;
  const { sampleRate, tail } = prefs.value;
  try {
    const image = await firmware?.();
    setRender(session, { state: 'rendering', progress: 0, message: 'Rendering offline…' });
    const worker = new Worker(new URL('./render-worker.js', location.href), { type: 'module' });
    const job = { firmware: image?.bytes.slice(), verified: image?.verified, assetBase: assetBase.href, take, sampleRate, tail };
    const started = Date.now();
    const wav = await new Promise<ArrayBuffer>((resolve, reject) => {
      worker.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else if (data.wav) resolve(data.wav); else setRender(session, { progress: data.progress }); };
      worker.onerror = (e) => reject(new Error(e.message || 'The render worker failed.'));
      worker.postMessage(job, job.firmware ? [job.firmware.buffer] : []);
    }).finally(() => worker.terminate());
    if (session.value.render.url) URL.revokeObjectURL(session.value.render.url);
    setRender(session, {
      state: 'done', url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })),
      file: `${prefix}-take-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.wav`,
      message: `Rendered ${(take.seconds + tail).toFixed(1)} s at ${sampleRate / 1000} kHz in ${((Date.now() - started) / 1000).toFixed(1)} s.`,
    });
  } catch (error) { setRender(session, { state: 'failed', message: `Render failed: ${messageOf(error)}` }); }
}
/** A message under the render controls, such as why recording cannot start. */
export const renderMessage = (session: Store<RenderSession>, message: string) => setRender(session, { message });

/** The firmware setting: the image in use, loading another and going back. `onFile` gets the chosen .bin. */
export const FirmwareSetup = ({ note, none, forget, session, onFile, onForget }: {
  note: string; none: string; forget: string; session: Store<{ firmware: string }>; onFile(file: File): void; onForget(): void;
}) => (
  <>
    <h3 class="h4">Firmware</h3>
    <p class="muted">{note}</p>
    <div class="row">
      <Reactive tag="span" class="badge" data-variant="secondary" id="firmware-name" store={session} render={() => session.value.firmware || none} />
      <label class="btn" data-variant="outline" for="firmware-file">Load .bin…</label>
      <input class="sr-only" type="file" id="firmware-file" accept=".bin,application/octet-stream" onChange={(e: Event) => {
        const input = e.currentTarget as HTMLInputElement, file = input.files?.[0];
        input.value = '';
        if (file) onFile(file);
      }} />
      <button class="btn" data-variant="ghost" type="button" id="firmware-forget" onClick={onForget}>{forget}</button>
    </div>
  </>
);

/**
 * The views follow the URL (defuss-dom-router, hash mode for static hosting) while the instrument stays: the view the
 * route names is shown and its nav link marked; `onRoute` hears every change. The title names the view.
 */
export function startRouter({ routes, name, onRoute }: { routes: { id: string; path: string }[]; name: string; onRoute?(id: string): void }) {
  const router = createRouter({
    mode: 'hash',
    routes: [...routes, { id: 'missing', path: '*' }],
    prepare: ({ to }) => ({
      commit() {
        for (const v of document.querySelectorAll<HTMLElement>('[data-view]')) v.hidden = v.dataset.view !== to.routeId;
        for (const a of document.querySelectorAll<HTMLElement>('[data-route]')) {
          if (a.dataset.route === to.routeId) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        }
        onRoute?.(to.routeId ?? 'missing');
      },
    }),
    afterCommit: ({ to }) => {
      const view = to.routeId === 'play' ? '' : ` · ${document.getElementById(`${to.routeId}-title`)?.textContent ?? 'Not found'}`;
      document.title = `${name}${view} · defuss VA Synth`;
    },
  });
  router.attachLinks(document);
  void router.start();
  return router;
}
