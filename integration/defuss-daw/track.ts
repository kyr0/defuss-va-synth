namespace DAW.VA {
  export const digests = {
    jp8000: 'd2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061',
    'virus-b':
      '7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f',
  } as const;
  type Model = keyof typeof digests;
  export type Change =
    | { step: number; program: number }
    | { step: number; cc: number; value: number };
  export interface State {
    version: 1;
    model: Model;
    firmwareSha256: string;
    program: number;
    automation: Change[];
    tailSeconds: number;
  }
  type Event = { frame: number; bytes: Uint8Array };
  type Live = {
    output: AudioNode;
    stats(): Record<string, number>;
    schedule(events: Event[]): Promise<void>;
    close(): Promise<void>;
  };
  interface Runtime {
    open(
      model: Model,
      firmware: Uint8Array,
      context: AudioContext,
      initialEvents: Event[],
    ): Promise<Live>;
    render(
      model: Model,
      firmware: Uint8Array,
      sampleRate: number,
      frames: number,
      events: Event[],
    ): Promise<{
      left: Float32Array<ArrayBuffer>;
      right: Float32Array<ArrayBuffer>;
    }>;
  }
  const runtime = () =>
    (window as Window & { dawVaRuntime?: Runtime }).dawVaRuntime;
  const linked = new Map<Model, Uint8Array>();
  const byte = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 127;
  export function defaults(model: Model = 'jp8000'): State {
    return {
      version: 1,
      model,
      firmwareSha256: digests[model],
      program: 0,
      automation: [],
      tailSeconds: 2,
    };
  }
  export function valid(value: unknown, endStep = Infinity): value is State {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return false;
    const s = value as State;
    if (
      Object.keys(s).length !== 6 ||
      s.version !== 1 ||
      typeof s.model !== 'string' ||
      !Object.hasOwn(digests, s.model) ||
      s.firmwareSha256 !== digests[s.model] ||
      !byte(s.program) ||
      !Number.isFinite(s.tailSeconds) ||
      s.tailSeconds < 0.25 ||
      s.tailSeconds > 10 ||
      !Array.isArray(s.automation) ||
      s.automation.length > 4096
    )
      return false;
    let lastStep = -1;
    return s.automation.every((point) => {
      if (
        !point ||
        !Number.isFinite(point.step) ||
        point.step < 0 ||
        point.step >= endStep ||
        point.step < lastStep
      )
        return false;
      lastStep = point.step;
      if ('program' in point)
        return Object.keys(point).length === 2 && byte(point.program);
      return (
        Object.keys(point).length === 3 && byte(point.cc) && byte(point.value)
      );
    });
  }
  export function has(model: Model) {
    return linked.has(model);
  }
  export async function relink(state: State, file: File): Promise<void> {
    if (!valid(state))
      throw Error('Invalid virtual analog instrument settings');
    if (file.size !== 524288)
      throw Error('Select the extracted 512 KiB firmware BIN.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    if (hash !== state.firmwareSha256)
      throw Error('Firmware SHA-256 does not match this track.');
    linked.set(state.model, bytes);
  }
  export function portable(project: Project, track: Track): Project {
    const copy = structuredClone(project);
    copy.tracks = copy.tracks.filter((t) => t.id === track.id);
    copy.placements = copy.placements.filter((p) => p.track === track.id);
    if (
      copy.tracks.length !== 1 ||
      copy.tracks[0].engine !== 'va' ||
      !isProject(copy)
    )
      throw Error('Cannot export virtual analog track');
    if (project.autoMix) {
      const groupPeers = project.tracks.filter(
        (t) => t.group === track.group && !t.mute && t.notes.length,
      ).length;
      copy.tracks[0].gain /= Math.sqrt(Math.max(1, groupPeers * 0.65));
    }
    // A track may previously have used the sample engine. Its dormant bank does not belong in a VA export.
    for (const key of [
      'sample',
      'sampleBank',
      'sampleName',
      'sampleRoot',
      'sampleLoopStart',
      'sampleLoopEnd',
      'zones',
      'bankNumber',
      'programNumber',
    ] as const) {
      delete copy.tracks[0][key];
    }
    copy.name = track.name;
    return copy;
  }
  export class Instrument {
    private events: Event[] = [];
    private pending: Promise<void>[] = [];
    private live?: Live;
    private constructor(
      private ctx: BaseAudioContext,
      private state: State,
      private firmware: Uint8Array,
      private destination: AudioNode,
    ) {}
    static async open(
      ctx: BaseAudioContext,
      state: State,
      destination: AudioNode,
    ) {
      if (!valid(state))
        throw Error('Invalid virtual analog instrument settings.');
      const firmware = linked.get(state.model);
      if (!firmware)
        throw Error(
          'Relink ' + state.model + ' firmware in its track inspector.',
        );
      if (!runtime())
        throw Error('Missing VA synth runtime. Rebuild the patched DAW.');
      const instrument = new Instrument(ctx, state, firmware, destination);
      const initial = [{ frame: 0, bytes: Uint8Array.of(0xc0, state.program) }];
      if (ctx instanceof OfflineAudioContext)
        instrument.events.push(...initial);
      else {
        instrument.live = await runtime()!.open(
          state.model,
          firmware,
          ctx as AudioContext,
          initial,
        );
        instrument.live.output.connect(destination);
      }
      return instrument;
    }
    private queue(when: number, bytes: Uint8Array) {
      const rate = this.ctx.sampleRate;
      if (this.live) {
        const ahead = Math.max(0, when - this.ctx.currentTime);
        const frame = this.live.stats().frame + Math.round(ahead * rate);
        const submission = this.live.schedule([{ frame, bytes }]);
        submission.catch(() => {}); // flush observes all errors after the full preview schedule.
        this.pending.push(submission);
      } else
        this.events.push({
          frame: Math.max(0, Math.round(when * rate)),
          bytes,
        });
    }
    automation(
      clock: Clock,
      from: number,
      to: number,
      start: number,
      offset = from,
    ) {
      const seconds = clock.stepToSeconds(offset);
      for (const point of this.state.automation) {
        if (point.step >= to) break;
        const at =
          start + clock.stepToSeconds(Math.max(point.step, from)) - seconds;
        this.queue(
          at,
          'program' in point
            ? Uint8Array.of(0xc0, point.program)
            : Uint8Array.of(0xb0, point.cc, point.value),
        );
      }
    }
    note(pitch: number, velocity: number, when: number, duration: number) {
      this.queue(
        when,
        Uint8Array.of(
          0x90,
          pitch,
          Math.max(1, Math.min(127, Math.round(velocity * 127))),
        ),
      );
      this.queue(when + duration, Uint8Array.of(0x80, pitch, 0));
    }
    async flush() {
      if (this.live) {
        await Promise.all(this.pending.splice(0));
        return;
      }
      const ctx = this.ctx as OfflineAudioContext;
      const events = this.events.splice(0).sort((a, b) => a.frame - b.frame);
      const { left, right } = await runtime()!.render(
        this.state.model,
        this.firmware,
        ctx.sampleRate,
        ctx.length,
        events,
      );
      const buffer = ctx.createBuffer(2, ctx.length, ctx.sampleRate);
      buffer.copyToChannel(left, 0);
      buffer.copyToChannel(right, 1);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.destination);
      source.start(0);
    }
    dispose() {
      void this.live?.close();
      this.events.length = 0;
      this.pending.length = 0;
    }
  }
}
