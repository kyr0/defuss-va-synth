import { expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';

// The demo server reads firmware/ for the bundled free image, and the same folder holds the user's own ROMs
// (make firmware): only the bundled open images may leave it.
test('the demo server serves the open images and no other file of firmware/', async () => {
  const root = new URL('../', import.meta.url);
  const privateImage = new URL('firmware/serve-test-private.bin', root);
  writeFileSync(privateImage, new Uint8Array(16));
  const server = Bun.spawn(['node', 'scripts/serve.mjs', '--port', '0'], { cwd: root.pathname, stdout: 'pipe' });
  try {
    const reader = server.stdout.getReader();
    let line = '';
    while (!line.includes('url=')) line += new TextDecoder().decode((await reader.read()).value);
    const base = line.match(/url=(http:\/\/127\.0\.0\.1:\d+)\//)![1];
    for (const image of ['jp8000-free.bin', 'vaccine-b-free.bin']) {
      const free = await fetch(`${base}/firmware/${image}`);
      expect([image, free.status]).toEqual([image, 200]);
      expect((await free.arrayBuffer()).byteLength).toBe(512 * 1024);
    }
    // The Vaccine B site's copy (make docs) boots by default there.
    const site = await fetch(`${base}/docs/vaccine_b/lib/vaccine-b-free.bin`);
    expect(new Uint8Array(await site.arrayBuffer())).toEqual(new Uint8Array(await Bun.file(new URL('firmware/vaccine-b-free.bin', root)).arrayBuffer()));
    for (const instrument of ['ls101','la303']) {
      const expected = new Uint8Array(await Bun.file(new URL(`firmware/${instrument}.bin`, root)).arrayBuffer());
      for (const path of [`firmware/${instrument}.bin`, `docs/${instrument}/lib/${instrument}.bin`]) {
        const response = await fetch(`${base}/${path}`);
        expect([response.status,response.headers.get('content-type')]).toEqual([200,'application/octet-stream']);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(expected);
      }
    }
    for (const path of ['firmware/serve-test-private.bin', 'firmware/README.md', 'firmware/../input/jp8000.bin'])
      expect([path, (await fetch(`${base}/${path}`)).status]).toEqual([path, 404]);
    expect((await fetch(`${base}/demo/best-of.json`)).headers.get('content-type')).toBe('application/json');
    // Each site has a discoverable index entry.
    const index = await fetch(`${base}/docs/`);
    expect([index.status, index.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
    const links = await index.text();
    for (const instrument of ['jl8000','vaccine_b','ls101','la303']) expect(links).toContain(`href="${instrument}/"`);
    expect((await fetch(`${base}/docs/vaccine_b/`)).status).toBe(200);
    // A site's folder without its slash redirects to it, so the page's relative links resolve.
    const bareIndex = await fetch(`${base}/docs`, { redirect: 'manual' });
    expect([bareIndex.status, bareIndex.headers.get('location')]).toEqual([301, '/docs/']);
    for (const site of ['jl8000', 'vaccine_b', 'ls101', 'la303']) {
      const bare = await fetch(`${base}/docs/${site}`, { redirect: 'manual' });
      expect([bare.status, bare.headers.get('location')]).toEqual([301, `/docs/${site}/`]);
    }
    // The site's demo recordings: MP3, and byte ranges, so its players can seek.
    const song = 'docs/jl8000/demos/songs/4-pulse-engine.mp3';
    const bytes = new Uint8Array(await Bun.file(new URL(song, root)).arrayBuffer());
    const whole = await fetch(`${base}/${song}`);
    expect([whole.status, whole.headers.get('content-type'), whole.headers.get('accept-ranges')]).toEqual([200, 'audio/mpeg', 'bytes']);
    expect((await whole.arrayBuffer()).byteLength).toBe(bytes.length);
    const part = await fetch(`${base}/${song}`, { headers: { Range: 'bytes=100-109' } });
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 100-109/${bytes.length}`]);
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([...bytes.subarray(100, 110)]);
    const tail = await fetch(`${base}/${song}`, { headers: { Range: 'bytes=-4' } });
    expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([...bytes.subarray(-4)]);
    expect((await fetch(`${base}/${song}`, { headers: { Range: `bytes=${bytes.length}-` } })).status).toBe(416);
  } finally {
    server.kill();
    rmSync(privateImage, { force: true });
  }
});
