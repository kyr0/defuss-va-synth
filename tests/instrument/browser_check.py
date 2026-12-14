"""Play every free instrument live through the instrument facade of a packed library, in Chromium.

For each of the LS-101, the LA-303, the JL8000 and the Vaccine B (these two on their bundled free images, without a
firmware argument): open it on a running AudioContext, check that a note sent with a Web MIDI timestamp 400 ms ahead is
silent 200 ms later and sounds 700 ms later, read every parameter (the JL8000 and the Vaccine B read them from the
instrument), set one and read it back. Prints one JSON line and writes it to OUT/instrument-live.json.
"""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright

PLAY = '''async (model) => {
  const { INSTRUMENTS } = await import('/dist/index.js');
  const instrument = INSTRUMENTS[model];
  const param = { ls101: 'cutoff', la303: 'cutoff', jp8000: 'cutoffFrequency', 'virus-b': 'cutoff' }[model];
  const context = new AudioContext();
  await context.resume();
  const live = await instrument.live(context);
  const tap = new AnalyserNode(context, { fftSize: 2048 }), mute = new GainNode(context, { gain: 0 });
  live.node.connect(tap);
  tap.connect(mute).connect(context.destination);
  const samples = new Float32Array(2048), sleep = ms => new Promise(r => setTimeout(r, ms));
  const level = () => { tap.getFloatTimeDomainData(samples); let p = 0; for (const v of samples) p = Math.max(p, Math.abs(v)); return p; };
  try {
    await sleep(300);
    const quiet = level();
    live.receive([0x92, 57, 100], performance.now() + 400);
    await sleep(200);
    const early = level();
    await sleep(500);
    const sounding = level();
    live.receive([0x82, 57, 0]);
    const before = await live.values();
    // The Vaccine B opens on its power-on program, whose values differ from the neutral defaults: each must lie in its range.
    const initial = instrument.spec.params.every(p => model === 'virus-b' ? before[p.name] >= p.min && before[p.name] <= p.max : before[p.name] === p.default);
    live.set(param, 10);
    await sleep(model === 'jp8000' || model === 'virus-b' ? 400 : 50);
    const after = await live.values();
    return { model, quiet, early, sounding, initial, param, was: before[param], set: after[param], failure: live.failure?.message ?? null };
  } finally { await live.close(); await context.close(); }
}'''


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'")
        super().end_headers()

    def do_GET(self):
        if self.path == '/instrument-check.html':
            body = b'<!doctype html><title>Instrument check</title>'
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        try: super().do_GET()
        except (BrokenPipeError, ConnectionResetError): pass

    def log_message(self, fmt, *values):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path, help='directory for instrument-live.json')
    parser.add_argument('--package', type=Path, default=Path(__file__).resolve().parents[2],
                        help='an installed defuss-va-synth (dist/ and firmware/); default this checkout')
    parser.add_argument('--chromium', help='Chromium executable path')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.package.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=args.chromium, args=['--autoplay-policy=no-user-gesture-required'])
        try:
            page = browser.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/instrument-check.html')
            assert page.evaluate('crossOriginIsolated')
            runs = [page.evaluate(PLAY, model) for model in ('ls101', 'la303', 'jp8000', 'virus-b')]
            version = browser.version
        finally:
            browser.close()
            server.shutdown()
    for run in runs:
        assert run['failure'] is None, run
        assert run['quiet'] < 1e-4 and run['early'] < 1e-4, run
        assert run['sounding'] > 0.02, run
        assert run['initial'], run
        assert run['was'] != 10 and run['set'] == 10, run
    result = {'chromium': version, 'runs': runs}
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / 'instrument-live.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))


if __name__ == '__main__':
    main()
