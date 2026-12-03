import { VaSynth } from './index.js';
const assetBase = new URL('./', import.meta.url);
window.dawVaRuntime = Object.freeze({
  open(model, firmware, context, initialEvents) {
    return VaSynth.open({
      model,
      firmware,
      context,
      assetBase,
      mode: 'jit',
      initialEvents,
      latencyFrames: 2048,
    });
  },
  render(model, firmware, sampleRate, frames, events) {
    const worker = new Worker(new URL('./freeze.mjs', assetBase), {
      type: 'module',
      name: 'defuss-daw-va-freeze',
    });
    return new Promise((resolve, reject) => {
      function finish(error, out) {
        worker.terminate();
        if (error) reject(new Error(error));
        else resolve(out);
      }
      worker.onerror = (e) => finish(e.message || 'VA freeze worker failed');
      worker.onmessageerror = () => finish('Invalid VA freeze worker message');
      worker.onmessage = ({ data }) => finish(data.error, data);
      try {
        worker.postMessage({ model, firmware, sampleRate, frames, events });
      } catch (error) {
        finish(String(error));
      }
    });
  },
});
