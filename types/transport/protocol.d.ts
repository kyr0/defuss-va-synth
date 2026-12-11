import type { ScheduledMidi } from './events.ts';
import type { PipeStorage } from './pipe.ts';
import type { ExecutionMode, SynthModel } from './session.ts';
export interface InitCommand {
    op: 'init';
    model: SynthModel | 'ls101' | 'la303';
    firmware: Uint8Array;
    rate: number;
    base: string;
    mode?: ExecutionMode;
    preroll: number;
    pipe: PipeStorage;
    initialEvents?: readonly ScheduledMidi[];
    allowUnverified?: boolean;
}
export type Command = InitCommand | {
    op: 'schedule';
    events: readonly ScheduledMidi[];
} | {
    op: 'send';
    bytes: Uint8Array;
} | {
    op: 'clear';
} | {
    op: 'close';
};
export type Request = Command & {
    id: number;
};
export type Reply = {
    type: 'ack';
    id: number;
    error?: string;
} | {
    type: 'fatal';
    error: string;
} | {
    type: 'stats';
    values: Record<string, number>;
} | {
    type: 'midi';
    bytes: Uint8Array;
};
