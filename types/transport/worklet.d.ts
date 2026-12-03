import { type PipeStorage } from './pipe.ts';
declare const AudioWorkletProcessor: {
    new (): {
        readonly port: MessagePort;
    };
};
export declare class VaOutput extends AudioWorkletProcessor {
    private readonly pipe;
    private outputFrame;
    private musicalFrame;
    constructor(options: {
        processorOptions: PipeStorage;
    });
    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
export {};
