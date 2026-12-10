import { expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';

// The demo server reads firmware/ for the bundled free image, and the same folder holds the user's own ROMs
// (make firmware): only the two bundled open images may leave it.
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
    const free = await fetch(`${base}/firmware/jp8000-free.bin`);
    expect(free.status).toBe(200);
    expect((await free.arrayBuffer()).byteLength).toBe(512 * 1024);
    for (const path of ['firmware/ls101.bin', 'docs/ls101/lib/ls101.bin']) {
      const response = await fetch(`${base}/${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/octet-stream');
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(await Bun.file(new URL('firmware/ls101.bin', root)).arrayBuffer()));
    }
    for (const path of ['firmware/serve-test-private.bin', 'firmware/README.md', 'firmware/../input/jp8000.bin'])
      expect([path, (await fetch(`${base}/${path}`)).status]).toEqual([path, 404]);
    expect((await fetch(`${base}/demo/best-of.json`)).headers.get('content-type')).toBe('application/json');
    // The docs index at /docs/ links to both instrument sites.
    const index = await fetch(`${base}/docs/`);
    expect([index.status, index.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
    const links = await index.text();
    expect([links.includes('href="jl8000/"'), links.includes('href="vaccine_b/"')]).toEqual([true, true]);
    expect((await fetch(`${base}/docs/vaccine_b/`)).status).toBe(200);
    // A site's folder without its slash redirects to it, so the page's relative links resolve.
    for (const site of ['jl8000', 'vaccine_b', 'ls101']) {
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
