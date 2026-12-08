"""Reduce the emulator traces to per-function observations for jp8000-firmware-oss's facts.txt.

Usage: JP8000_OSS=CHECKOUT python3 re/jp8000/facts.py OUTDIR ROM SYMBOLS FACTS_OUT
OUTDIR is output/re/jp8000: it reads trace-events/events/*.bin (one window per stimulus, see trace.ts) and the
edges of the other traces in TRACES. Writes, per address, with no firmware bytes:
  0xF runs EVENTS        the event windows in which function F executed, compressed: idle (any idle window),
                         midi-all (every MIDI window), cc-all, switch-all, fader-all, cc-0..31 ranges, names;
                         or, for a function no window ran, the whole traces that ran it (trace:explore)
  0xS targets 0xT ...    observed targets of the indirect call or jump at S
  0xH loop MEAN LO HI    iterations per entry of the loop headed by H: overall, and the lowest and highest
                         mean of one window or trace
  0xS enters 0xD         an observed jump from S into the middle of another function (shared code)
It stops if an observed call enters a function anywhere but at its entry.

VERIFIED: one window per stimulus, measured against four idle windows, separates what an event runs from what runs
anyway; the windows of different controller numbers run different handlers (cc-1, cc-5, cc-7, cc-64).
"""
import json
import re
import sys
from array import array
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import oss_tools  # noqa: E402

oss_tools.require()
import annotate  # noqa: E402  (from the jp8000-firmware-oss checkout)
import disasm  # noqa: E402

DEVICES = root / 'vendor/gearmulator/source/ronaldo/je8086/jeLib/je8086devices.h'
# The traces `make re-jp8000` runs besides trace-events (see the root Makefile).
TRACES = ('trace-midi', 'trace-panel', 'trace-boot-64-84-92', 'trace-boot-89-73-142', 'trace-explore')


def enum_names(enum):
    """{value: name} of a C enum in je8086devices.h, following implicit increments."""
    body = re.search(rf'enum {enum}\b[^{{]*{{(.*?)}}', DEVICES.read_text(), re.DOTALL).group(1)
    body = re.sub(r'/\*.*?\*/|//[^\n]*', '', body, flags=re.DOTALL)
    names, value = {}, -1
    for item in body.split(','):
        m = re.match(r'\s*k[A-Za-z]+_(\w+)\s*(?:=\s*(\d+))?', item)
        if m:
            value = int(m.group(2)) if m.group(2) else value + 1
            names[value] = m.group(1)
    return names


def read_edges(path):
    w = array('I')
    w.frombytes(path.read_bytes())
    return [(w[k], w[k + 1], w[k + 2]) for k in range(0, len(w), 3)]


def compress(ran, windows):
    """Event names a function ran in, as compact tokens."""
    ran = set(ran)
    tokens = []
    if any(n.startswith('idle') for n in ran):
        tokens.append('idle')
    ran = {n for n in ran if not n.startswith('idle')}
    if 'boot' in ran:
        tokens.append('boot')
        ran.discard('boot')
    midi = [n for n in windows if not n.startswith(('boot', 'idle', 'switch', 'fader'))]
    if midi and set(midi) <= ran:
        tokens.append('midi-all')
        ran -= set(midi)
    for group in ('cc', 'switch', 'fader'):
        members = [n for n in windows if n.startswith(group + '-')]
        if members and set(members) <= ran:
            tokens.append(f'{group}-all')
            ran -= set(members)
    numbers = sorted(int(n[3:]) for n in ran if re.fullmatch(r'cc-\d+', n))
    ran = {n for n in ran if not re.fullmatch(r'cc-\d+', n)}
    k = 0
    while k < len(numbers):
        j = k
        while j + 1 < len(numbers) and numbers[j + 1] == numbers[j] + 1:
            j += 1
        tokens.append(f'cc-{numbers[k]}' + (f'..{numbers[j]}' if j > k else ''))
        k = j + 1
    tokens += [n for n in windows if n in ran]
    return tokens


def loop_sample(edges, loops, code):
    """{loop head: (iterations, entries)} in one window of counted edges. Iterations are runs of the head; entries
    are transfers into the loop's range from outside it (a loop entered at its condition at the bottom never enters
    at its head), except returns from calls and interrupts, which land inside without entering."""
    counts = {}
    for src, dst, flags in edges:
        counts.setdefault(dst, []).append((src, flags >> 1))
    out = {}
    for h, latch in loops:
        total = sum(c for _, c in counts.get(h, []))
        entries = sum(c for d in range(h, latch + 1, 2) for s, c in counts.get(d, [])
                      if not h <= s <= latch and s in code and code[s][0].mnemonic not in ('rts', 'rte'))
        if total and entries:
            out[h] = (total, entries)
    return out


def main(outdir, rom_path, symbols_path, out_path):
    outdir = Path(outdir)
    rom = Path(rom_path).read_bytes()
    code, functions, _, static = disasm.analyze(rom, disasm.read_symbols(symbols_path))
    switches, faders = enum_names('SwitchType'), enum_names('FaderType')

    def rename(n):
        m = re.fullmatch(r'(switch|fader)-(\d+)', n)
        return f'{m.group(1)}-{(switches if m.group(1) == "switch" else faders)[int(m.group(2))]}' if m else n

    events_dir = outdir / 'trace-events/events'
    windows = json.loads((events_dir / 'index.json').read_text())
    per_window = [read_edges(events_dir / f'{i:03d}-{n}.bin') for i, n in enumerate(windows)]
    windows = [rename(n) for n in windows]
    traces = [read_edges(outdir / d / 'edges.bin') for d in TRACES]
    all_edges = [e for edges in per_window + traces for e in edges]

    targets = {}
    for src, dst, _ in all_edges:
        if src in code and dst in code:
            form, values = code[src]
            if form.mnemonic in ('jsr', 'jmp') and annotate.branch_target(form, values, src) is None:
                targets.setdefault(src, set()).add(dst)
    program = annotate.Program(code, functions, static,
                               {s: {'targets': [f'{t:x}' for t in ts]} for s, ts in targets.items()})

    # Calls enter functions at their entry; a jump that enters another function elsewhere is listed as `enters`.
    bad = set()
    for src, dst, flags in all_edges:
        if src not in code or dst not in code:
            continue
        form = code[src][0]
        if form.mnemonic in ('rts', 'rte'):
            continue
        # The probe's call flag means SP dropped by 4, which a push does too: only calls count as calls.
        call = form.mnemonic in ('jsr', 'bsr', 'trapa') and flags & 1
        owner = program.function_of(dst)
        if call and owner != dst:
            raise SystemExit(f'call at {src:#x} enters {dst:#x} inside function {owner:#x}')
        if not call and owner != program.function_of(src) and owner != dst:
            bad.add((src, dst))

    lines = ['# Observed by running v1.05 in the emulator (re/jp8000/facts.py); no firmware bytes. See annotate.py.']
    ran = {}
    for name, edges in zip(windows, per_window):
        for _, dst, _ in edges:
            if dst in code:
                ran.setdefault(program.function_of(dst), set()).add(name)
    # A function that ran in a whole trace but in no event window is marked with that trace (trace:explore).
    for d, edges in zip(TRACES, traces):
        for _, dst, _ in edges:
            if dst in code:
                f = program.function_of(dst)
                if not ran.get(f, set()) - set(TRACES):
                    ran.setdefault(f, set()).add(d)
    for f in sorted(ran):
        tokens = compress(ran[f] - set(TRACES), windows) + [f'trace:{d[6:]}' for d in TRACES if d in ran[f]]
        lines.append(f'{f:#08x} runs ' + ','.join(tokens))

    for src, dst in sorted(bad):
        lines.append(f'{src:#08x} enters {dst:#08x}')
    for src in sorted(targets):
        lines.append(f'{src:#08x} targets ' + ' '.join(f'{t:#08x}' for t in sorted(targets[src])))

    loops = [(h, latch) for f in program.entries for h, latch in program.loops(f)]
    stats = {h: [] for h, _ in loops}
    # Each event window and each whole trace is one sample of iterations per entry (traces made before the probe
    # counted edges carry no counts and drop out).
    for edges in per_window + traces:
        for h, sample in loop_sample(edges, loops, code).items():
            stats[h].append(sample)
    for h, _ in loops:
        if stats[h]:
            means = [t / e for t, e in stats[h]]
            overall = sum(t for t, _ in stats[h]) / sum(e for _, e in stats[h])
            lines.append(f'{h:#08x} loop {overall:.2f} {min(means):.2f} {max(means):.2f}')
    Path(out_path).write_text('\n'.join(lines) + '\n')
    print(f'{len(ran)} functions ran, {len(targets)} indirect sites, {len(bad)} cross-function jumps, '
          f'{sum(1 for h in stats if stats[h])} of {len(loops)} loops observed, {len(program.entries)} functions')


if __name__ == '__main__':
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
