import type { VaSynth } from '../src/index.ts';
import { df$ } from 'defuss-query';
import { morph } from 'defuss-morph';
import { readFirmware } from './firmware.ts';
import { noteKeys, noteName, phrase, score, wav } from './score.ts';
import './styles.css';

const el = <T extends HTMLElement = HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};
const input = (id: string) => el<HTMLInputElement>(id);
const button = (id: string) => el<HTMLButtonElement>(id);
const say = (id: string, value: string) => {
  if (el(id).textContent !== value) df$(el(id)).text(value);
};
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const digits = (value: number) => value.toString().padStart(3, '0');
const assetBase = new URL('../dist/', location.href);
const model = () =>
  el<HTMLSelectElement>('model').value as 'jp8000' | 'virus-b';
type Model = 'jp8000' | 'virus-b';
const execution = (of: Model = model()): 'jit' | 'desktop-jit' =>
  of === 'jp8000' &&
  el<HTMLSelectElement>('jp-timing').value === 'desktop-jit'
    ? 'desktop-jit'
    : 'jit';
const modelName = (of: Model) => (of === 'jp8000' ? 'JP-8000' : 'Virus B');
const noteSources = new Map<string, number>();
const baseMin = 24,
  baseMax = 84;
let base = 60;
let firmware: Uint8Array | undefined;
let filename = '';
// One local image per model, so a rack can mix both instruments.
const images = new Map<Model, { bytes: Uint8Array; filename: string }>();
let phase: 'empty' | 'ready' | 'reading' | 'booting' | 'live' | 'error' =
  'empty';
let generation = 0;
let live: VaSynth | undefined;
// VERIFIED: Every rack module is its own VaSynth with its own render worker, so modules render on several cores
// (the browser check measured 2.4 to 2.8 cores for eight). live is the first module.
let rack: VaSynth[] = [];
let busy: { at: number; ms: number } | undefined;
let boot: AbortController | undefined;
let audio: AudioContext | undefined;
let volume: GainNode | undefined;
let analyser: AnalyserNode | undefined;
let exportJobs: Worker[] = [];
let sequence: { start: number; step: number; end: number } | undefined;
let highlighted = -1;
const trace = new Float32Array(512);

function state(next: typeof phase, detail?: string) {
  phase = next;
  const active = phase === 'live';
  const busy = phase === 'booting' || phase === 'reading';
  const supported =
    window.isSecureContext &&
    window.crossOriginIsolated &&
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined';
  const titles = {
    empty: 'Load firmware',
    ready: 'Firmware selected',
    reading: 'Reading local file',
    booting: 'Starting instrument',
    live: 'Instrument online',
    error: 'Instrument attention',
  };
  say('connection-title', titles[next]);
  el('status-led').dataset.state = next;
  say(
    'status',
    !supported
      ? 'Live audio requires localhost or HTTPS with cross-origin isolation headers.'
      : (detail ??
          (filename
            ? filename
            : 'Choose or drop a local 512 KiB BIN or its ZIP archive.')),
  );
  el<HTMLSelectElement>('model').disabled = active || busy;
  el<HTMLSelectElement>('lookahead').disabled = active || busy;
  el<HTMLSelectElement>('rack').disabled = active || busy;
  el('jp-timing-control').hidden = model() !== 'jp8000';
  el<HTMLSelectElement>('jp-timing').disabled = active || busy || exportJobs.length > 0;
  button('browse').disabled = active || busy;
  button('power').disabled = !supported || !firmware || phase === 'reading';
  say(
    'power-label',
    active ? 'Power off' : phase === 'booting' ? 'Cancel start' : 'Start audio',
  );
  button('export').disabled =
    !firmware || phase === 'reading' || phase === 'booting';
  button('phrase-play').disabled = !active;
  button('panic').disabled = !active;
  input('modulation').disabled = !active;
  input('program').disabled = !active;
  button('program-down').disabled =
    !active || Number(input('program').value) === 1;
  button('program-up').disabled =
    !active || Number(input('program').value) === 128;
  for (const key of el('keys').querySelectorAll<HTMLButtonElement>('button'))
    key.disabled = !active;
  say(
    'scope-state',
    active ? 'Live' : phase === 'booting' ? 'Booting' : 'Standby',
  );
  say(
    'rate',
    active && audio ? `${(audio.sampleRate / 1000).toFixed(1)} kHz` : '— kHz',
  );
  if (!active) {
    say('level', '−∞ dBFS');
    say('runtime-summary', phase === 'booting' ? 'Starting' : 'Offline');
    drawScope();
    updateStats();
  }
}

async function selectFile(file?: File) {
  if (!file || phase === 'live' || phase === 'booting') return;
  stopExport();
  const version = ++generation;
  state('reading', file.name);
  try {
    const bytes = await readFirmware(file);
    const { identifyFirmware } = await import('../src/index.ts');
    const detected = await identifyFirmware(bytes);
    if (version !== generation) return;
    if (model() !== detected) {
      el<HTMLSelectElement>('model').value = detected;
      resetControls();
    }
    firmware = bytes;
    filename = file.name;
    images.set(detected, { bytes, filename });
    rackInfo();
    state(
      'ready',
      `${filename} · ${(bytes.length / 1024).toFixed(0)} KiB · Local memory`,
    );
  } catch (error) {
    if (version !== generation) return;
    firmware = undefined;
    filename = '';
    state('error', errorText(error));
  }
}

async function power() {
  if (phase === 'booting' || phase === 'live') {
    await shutdown();
    return;
  }
  if (!firmware) return;
  const version = ++generation;
  state('booting', `${filename} · Booting firmware in the audio worker…`);
  let candidate: VaSynth | undefined;
  let modules: VaSynth[] = [];
  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    audio = ctx;
    await ctx.resume();
    if (version !== generation) return;
    const controller = new AbortController();
    boot = controller;
    const { VaSynth: Instrument } = await import('../src/index.ts');
    if (version !== generation) return;
    const opened = await Promise.allSettled(
      rackModels().map((of) =>
        Instrument.open({
          model: of,
          firmware: images.get(of)!.bytes.slice(),
          context: ctx!,
          latencyFrames: Number(el<HTMLSelectElement>('lookahead').value),
          assetBase,
          mode: execution(of),
          signal: controller.signal,
        }),
      ),
    );
    modules = opened.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    candidate = modules[0];
    const failed = opened.find((r) => r.status === 'rejected');
    if (failed || version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
      candidate = undefined;
      if (failed) throw failed.reason;
      return;
    }
    if (boot === controller) boot = undefined;
    volume = ctx.createGain();
    volume.gain.value = masterGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = trace.length;
    volume.connect(analyser).connect(ctx.destination);
    for (const module of modules) {
      module.output.connect(volume);
      await module.send(Uint8Array.of(0xc0, Number(input('program').value) - 1));
      await module.send(Uint8Array.of(0xb0, 1, Number(input('modulation').value)));
    }
    if (version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
      candidate = undefined;
      return;
    }
    rack = modules;
    busy = undefined;
    live = candidate;
    ctx.onstatechange = () => {
      if (audio === ctx && ctx?.state !== 'running') quiet();
    };
    state('live', `${filename} · MIDI channel 1`);
    requestAnimationFrame(paint);
  } catch (error) {
    await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
    if (version !== generation) return;
    boot = undefined;
    await ctx?.close().catch(() => undefined);
    audio = undefined;
    analyser = undefined;
    volume = undefined;
    live = undefined;
    rack = [];
    state('error', errorText(error));
  }
}

async function shutdown() {
  ++generation;
  boot?.abort();
  boot = undefined;
  const modules = rack,
    ctx = audio;
  live = undefined;
  rack = [];
  audio = undefined;
  analyser = undefined;
  volume = undefined;
  noteSources.clear();
  lightKeys();
  endSequence();
  stopExport();
  if (ctx) ctx.onstatechange = null;
  state(firmware ? 'ready' : 'empty');
  await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
  if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
}

function send(...bytes: number[]) {
  const modules = rack;
  for (const synth of modules)
    void synth.send(Uint8Array.from(bytes)).catch((error) => {
      if (modules === rack) say('phrase-status', errorText(error));
    });
}
/** The rack's modules: the selected model first, then every other loaded model in turn. */
function rackModels(): Model[] {
  const loaded = [model(), ...[...images.keys()].filter((m) => m !== model())];
  return Array.from({ length: Number(el<HTMLSelectElement>('rack').value) }, (_, i) => loaded[i % loaded.length]!);
}
function rackInfo() {
  const counts = new Map<Model, number>();
  if (images.has(model())) for (const m of rackModels()) counts.set(m, (counts.get(m) ?? 0) + 1);
  say(
    'rack-info',
    [...counts].map(([m, n]) => `${modelName(m)} ×${n}`).join(' · ') +
      (counts.size ? ` · ${[...counts.values()].reduce((a, b) => a + b)} render threads` : ''),
  );
}
function masterGain() {
  return 10 ** (Number(input('gain').value) / 20);
}
function setProgram(value: number) {
  input('program').value = String(Math.max(1, Math.min(128, value)));
  const program = Number(input('program').value);
  say('patch-number', digits(program));
  button('program-down').disabled = !live || program === 1;
  button('program-up').disabled = !live || program === 128;
  send(0xc0, program - 1);
}
function renderKeyboard() {
  const bindings = new Map(
    [...noteKeys].map(([key, index]) => [index, key.slice(3)]),
  );
  const keys: string[] = [];
  for (let offset = 0; offset <= 24; offset++) {
    const number = base + offset,
      name = noteName(number),
      black = name.includes('♯');
    const label = bindings.get(offset) ?? '';
    keys.push(
      `<button type="button" class="key ${black ? 'black' : 'white'}" id="note-${number}" data-note="${number}" aria-label="${name}${label ? ` (key ${label})` : ''}" aria-pressed="false" ${live ? '' : 'disabled'}><span class="binding">${label}</span>${!black && offset % 12 === 0 ? `<span class="pitch">${name}</span>` : ''}</button>`,
    );
  }
  morph(el('keys'), keys.join(''));
  let whiteCount = 0;
  for (const key of el('keys').querySelectorAll<HTMLElement>('[data-note]')) {
    if (key.classList.contains('white')) whiteCount++;
    else key.style.setProperty('--x', `${(whiteCount / 15) * 100}%`);
  }
  say('octave-range', `${noteName(base)} – ${noteName(base + 24)}`);
  button('oct-down').disabled = base <= baseMin;
  button('oct-up').disabled = base >= baseMax;
  lightKeys();
}
function press(source: string, note: number) {
  if (!live || noteSources.get(source) === note) return;
  release(source);
  const already = [...noteSources.values()].includes(note);
  noteSources.set(source, note);
  if (!already) send(0x90, note, Number(input('velocity').value));
  lightKeys();
}
function release(source: string) {
  const note = noteSources.get(source);
  if (note === undefined) return;
  noteSources.delete(source);
  if (![...noteSources.values()].includes(note)) send(0x80, note, 0);
  lightKeys();
}
function lightKeys() {
  const notes = new Set(noteSources.values());
  for (const key of el('keys').querySelectorAll<HTMLElement>('[data-note]')) {
    const active = notes.has(Number(key.dataset.note));
    if (active !== key.hasAttribute('data-active')) {
      key.toggleAttribute('data-active', active);
      key.setAttribute('aria-pressed', String(active));
    }
  }
}
function octave(delta: number) {
  base = Math.max(baseMin, Math.min(baseMax, base + 12 * delta));
  for (const id of noteSources.keys()) release(id);
  renderKeyboard();
}
function quiet() {
  const modules = rack;
  noteSources.clear();
  lightKeys();
  endSequence();
  // FIFO command delivery clears future note-ons before issuing the panic controls.
  void Promise.all(
    modules.flatMap((synth) => [
      synth.clear(),
      synth.send(Uint8Array.of(0xb0, 64, 0)),
      synth.send(Uint8Array.of(0xb0, 123, 0)),
      synth.send(Uint8Array.of(0xb0, 120, 0)),
    ]),
  ).catch((error) => {
    if (modules === rack) say('phrase-status', errorText(error));
  });
}
function tempo() {
  const n = Number(input('tempo').value);
  if (!Number.isInteger(n) || n < 60 || n > 200)
    throw new Error('Choose a tempo between 60 and 200 BPM.');
  return n;
}
function endSequence() {
  sequence = undefined;
  highlighted = -1;
  for (const step of el('steps').children) step.removeAttribute('data-current');
  say('phrase-play', '▶　Play phrase');
}
async function playPhrase() {
  if (sequence) {
    quiet();
    say('phrase-status', 'Stopped.');
    return;
  }
  const synth = live,
    modules = rack;
  if (!audio || !synth) return;
  try {
    const bpm = tempo();
    // Each module counts its own frames; the phrase starts at the same audible time on all of them.
    const lead = Math.ceil(audio.sampleRate * 0.12);
    const plans = modules.map((m) => {
      const stats = m.stats();
      return score(audio!.sampleRate, bpm, Number(input('velocity').value), stats.frame + lead);
    });
    const start = synth.stats().frame + lead,
      pattern = plans[0]!;
    sequence = { start, step: pattern.step, end: start + pattern.frames };
    say('phrase-play', '■　Stop phrase');
    await Promise.all(modules.map((m, i) => m.schedule(plans[i]!.events)));
    if (synth === live && sequence)
      say('phrase-status', `Playing two bars · F minor · ${bpm} BPM`);
  } catch (error) {
    endSequence();
    say('phrase-status', errorText(error));
  }
}
function drawScope() {
  const canvas = el<HTMLCanvasElement>('scope'),
    context = canvas.getContext('2d');
  if (!context) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio)),
    height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.clearRect(0, 0, width, height);
  context.lineWidth = ratio;
  context.strokeStyle = '#344436';
  context.beginPath();
  for (let i = 0; i < 9; i++) {
    const x = (i * width) / 8;
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let i = 1; i <= 3; i++) {
    const y = (i * height) / 4;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
  if (analyser) analyser.getFloatTimeDomainData(trace);
  else trace.fill(0);
  let peak = 0;
  context.beginPath();
  context.strokeStyle = '#c1e39b';
  context.lineWidth = 1.35 * ratio;
  for (let i = 0; i < trace.length; i++) {
    const sample = trace[i]!;
    peak = Math.max(peak, Math.abs(sample));
    const x = (i / (trace.length - 1)) * width,
      y = height * (0.5 - sample * 0.46);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  say(
    'level',
    peak > 0.00001 ? `${(20 * Math.log10(peak)).toFixed(1)} dBFS` : '−∞ dBFS',
  );
}
/** Rack totals. Render load sums the workers' busy time per wall second; above 1 it needs more than one core. */
function rackMetrics(): [string, number | undefined][] {
  if (!rack.length) return [];
  const all = rack.map((m) => m.stats()),
    ms = all.reduce((sum, s) => sum + (s.renderBusyMs ?? 0), 0),
    at = performance.now();
  const load = busy && at > busy.at ? (ms - busy.ms) / (at - busy.at) : undefined;
  busy = { at, ms };
  return [
    ['Rack modules', rack.length],
    ['Rack underruns', all.reduce((sum, s) => sum + (s.underruns ?? 0), 0)],
    ['Rack render load (cores)', load === undefined ? undefined : Math.round(load * 100) / 100],
  ];
}
function updateStats() {
  const stats = live?.stats();
  const safe = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? String(value) : '—';
  const metrics = [
    ['JIT enabled', stats?.jitEnabled],
    ['JIT modules compiled', stats?.jitModules],
    ...(model() === 'jp8000'
      ? [
          ['Desktop timing enabled', stats?.desktopTiming],
          ['JIT frames', stats?.jitCompiledFrames],
          ['Interpreter fallback frames', stats?.jitFallbackFrames],
        ]
      : [
          ['JIT guest instructions', stats?.jitCompiledInstructions],
          ['Interpreter guest instructions', stats?.jitInterpreterInstructions],
        ]),
    ['Production frame', stats?.frame],
    ['Producer p99 upper bound (µs)', stats?.producerP99UpperUs],
    ['Timed worklet quanta', stats?.timedWorkletQuanta],
    [
      'Worklet p99 upper bound (µs)',
      stats?.timedWorkletQuanta ? stats.workletP99UpperUs : undefined,
    ],
    ['Buffered frames', stats?.bufferedFrames],
    ['Queued events', stats?.queuedEvents],
    ['Late events', stats?.lateEvents],
    ['Underruns', stats?.underruns],
    ['Underrun frames', stats?.underrunFrames],
    ['Worklet output frames', stats?.outputFrames],
    ...rackMetrics(),
  ];
  morph(
    el('metrics'),
    metrics
      .map(([key, value]) => `<dt>${key}</dt><dd>${safe(value)}</dd>`)
      .join(''),
  );
  if (stats)
    say(
      'runtime-summary',
      `Live · ${safe(stats.bufferedFrames)} buffered frames`,
    );
}
let lastDraw = 0,
  lastStats = 0;
function paint(timestamp: number) {
  if (!live) return;
  const failed = rack.find((m) => m.failure);
  if (failed) {
    const message = failed.failure!.message;
    void shutdown();
    state('error', message);
    return;
  }
  if (timestamp - lastDraw >= 32) {
    drawScope();
    lastDraw = timestamp;
  }
  if (timestamp - lastStats >= 500) {
    updateStats();
    lastStats = timestamp;
  }
  if (sequence) {
    const stats = live.stats(),
      audible = stats.frame - stats.bufferedFrames;
    const step = Math.floor((audible - sequence.start) / sequence.step);
    if (audible >= sequence.end) {
      endSequence();
      say('phrase-status', 'Phrase complete.');
    } else if (step >= 0 && step !== highlighted) {
      el('steps').children[highlighted]?.removeAttribute('data-current');
      el('steps').children[step]?.setAttribute('data-current', '');
      highlighted = step;
    }
  }
  requestAnimationFrame(paint);
}

function stopExport() {
  if (!exportJobs.length) return;
  for (const job of exportJobs) job.terminate();
  exportJobs = [];
  say('export', 'Export WAV');
  el<HTMLSelectElement>('jp-timing').disabled =
    phase === 'live' || phase === 'booting';
}
function exportWav() {
  if (exportJobs.length) {
    stopExport();
    say('phrase-status', 'Export cancelled.');
    return;
  }
  if (!firmware) return;
  try {
    const bpm = tempo(),
      models = rackModels(),
      gain = masterGain();
    // One offline engine per rack module, each in its own worker, mixed here.
    const parts: { left: Float32Array; right: Float32Array }[] = [],
      progress = models.map(() => 0);
    el<HTMLSelectElement>('jp-timing').disabled = true;
    say('export', 'Cancel export');
    say('phrase-status', 'Opening the offline engine…');
    const jobs = models.map((of, index) => {
      const worker = new Worker(new URL('./render-worker.js', location.href), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (!exportJobs.includes(worker)) return;
        if (data.error) {
          stopExport();
          say('phrase-status', String(data.error));
          return;
        }
        if (typeof data.progress === 'number') {
          progress[index] = data.progress;
          say('phrase-status', `Rendering ${Math.round((progress.reduce((a, b) => a + b) / models.length) * 100)}%`);
          return;
        }
        parts[index] = { left: new Float32Array(data.left), right: new Float32Array(data.right) };
        if (parts.filter(Boolean).length < models.length) return;
        const length = Math.max(...parts.map((p) => p.left.length)),
          left = new Float32Array(length),
          right = new Float32Array(length);
        for (const part of parts)
          for (let i = 0; i < part.left.length; i++) {
            left[i] += part.left[i]!;
            right[i] += part.right[i]!;
          }
        const url = URL.createObjectURL(new Blob([wav(left, right, 48000, gain)], { type: 'audio/wav' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `night-transit-${models.length > 1 ? 'rack' : model()}-${bpm}bpm.wav`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        stopExport();
        say('phrase-status', 'Exported stereo WAV · 48 kHz / 16-bit.');
      };
      worker.onerror = (event) => {
        stopExport();
        say('phrase-status', event.message || 'The export worker stopped.');
      };
      const copy = images.get(of)!.bytes.slice();
      worker.postMessage(
        {
          model: of,
          mode: execution(of),
          firmware: copy,
          assetBase: assetBase.href,
          sampleRate: 48000,
          bpm,
          velocity: Number(input('velocity').value),
          program: Number(input('program').value),
          modulation: Number(input('modulation').value),
        },
        [copy.buffer],
      );
      return worker;
    });
    exportJobs = jobs;
  } catch (error) {
    stopExport();
    say('phrase-status', errorText(error));
  }
}

for (const [id, handler] of Object.entries({
  browse: () => input('firmware').click(),
  power,
  export: exportWav,
  panic: quiet,
  'phrase-play': playPhrase,
  'program-up': () => setProgram(Number(input('program').value) + 1),
  'program-down': () => setProgram(Number(input('program').value) - 1),
  'oct-up': () => octave(1),
  'oct-down': () => octave(-1),
}))
  df$(button(id)).on('click', () => {
    void handler();
  });
input('firmware').addEventListener('change', () => {
  const file = input('firmware').files?.[0];
  input('firmware').value = '';
  void selectFile(file);
});
function resetControls() {
  setProgram(1);
  input('modulation').value = '0';
  say('mod-value', '000');
  say(
    'model-info',
    model() === 'jp8000' ? 'Roland / JE-8086' : 'Access / Osirus',
  );
}
el('model').addEventListener('change', () => {
  ++generation;
  stopExport();
  const image = images.get(model());
  firmware = image?.bytes;
  filename = image?.filename ?? '';
  resetControls();
  rackInfo();
  state(firmware ? 'ready' : 'empty');
});
el('rack').addEventListener('change', rackInfo);
const zone = el('dropzone');
zone.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (phase !== 'live' && phase !== 'booting') zone.dataset.drag = '';
});
zone.addEventListener('dragleave', (event) => {
  if (
    !(event.relatedTarget instanceof Node) ||
    !zone.contains(event.relatedTarget)
  )
    zone.removeAttribute('data-drag');
});
zone.addEventListener('drop', (event) => {
  event.preventDefault();
  zone.removeAttribute('data-drag');
  void selectFile(event.dataTransfer?.files[0]);
});
input('program').addEventListener('input', () =>
  setProgram(Number(input('program').value)),
);
input('modulation').addEventListener('input', () => {
  const n = Number(input('modulation').value);
  say('mod-value', digits(n));
  send(0xb0, 1, n);
});
input('velocity').addEventListener('input', () =>
  say('velocity-value', digits(Number(input('velocity').value))),
);
input('gain').addEventListener('input', () => {
  say('gain-value', input('gain').value.replace('-', '−'));
  if (audio && volume)
    volume.gain.setTargetAtTime(masterGain(), audio.currentTime, 0.01);
});
const keys = el('keys');
keys.addEventListener('pointerdown', (event) => {
  const key = (event.target as Element).closest<HTMLButtonElement>(
    '[data-note]',
  );
  if (!key || key.disabled || event.button !== 0) return;
  event.preventDefault();
  key.focus({ preventScroll: true });
  key.setPointerCapture(event.pointerId);
  press(`pointer:${event.pointerId}`, Number(key.dataset.note));
});
for (const type of [
  'pointerup',
  'pointercancel',
  'lostpointercapture',
] as const)
  keys.addEventListener(type, (event) => release(`pointer:${event.pointerId}`));
window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    target?.matches('input,select,textarea,[contenteditable=true]')
  )
    return;
  if (event.code === 'Escape') {
    quiet();
    return;
  }
  if (event.repeat) return;
  if (event.code === 'KeyZ' || event.code === 'KeyX') {
    event.preventDefault();
    octave(event.code === 'KeyZ' ? -1 : 1);
    return;
  }
  if (!live) return;
  const index = noteKeys.get(event.code);
  if (index !== undefined) {
    event.preventDefault();
    press(`key:${event.code}`, base + index);
  } else if (
    (event.code === 'Space' || event.code === 'Enter') &&
    target?.dataset.note !== undefined
  ) {
    event.preventDefault();
    press(`key:${event.code}`, Number(target.dataset.note));
  }
});
window.addEventListener('keyup', (event) => release(`key:${event.code}`));
window.addEventListener('blur', quiet);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) quiet();
});
window.addEventListener('pagehide', () => {
  void shutdown();
});
window.addEventListener('resize', () => {
  if (!live) drawScope();
});
morph(
  el('steps'),
  phrase
    .map(
      (note, index) =>
        `<span class="step" title="Step ${index + 1} · ${note ? noteName(note) : 'Rest'}"><i></i></span>`,
    )
    .join(''),
);
phrase.forEach((note, index) =>
  (el('steps').children[index] as HTMLElement).style.setProperty(
    '--level',
    note ? `${30 + (note - 60) * 4}%` : '0%',
  ),
);
renderKeyboard();
state('empty');
