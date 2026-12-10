import { test, expect } from 'bun:test';
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import fixture from './oracle.json' with { type: 'json' };

const file = (name: string) => readFileSync(new URL(name, import.meta.url));
const module = new WebAssembly.Module(file('../../engines/ls101_engine.wasm'));
const rom = file('../../firmware/ls101.bin');
interface Machine {
  memory: WebAssembly.Memory;
  ls_matrix(row: number, value: number): void;
  ls_pins(): number;
  ls_run_cycles(count: number): number;
  ls_next_latch(): number;
  ls_reset_cpu(): void;
  ls_ram_address(): number;
  ls_rom_address(): number;
}
for (const row of fixture.rows) test('80C49 / '+row.name, () => {
  const b = new WebAssembly.Instance(module).exports as unknown as Machine;
  const ram = new Uint8Array(b.memory.buffer, b.ls_ram_address(), 128);
  expect(Buffer.from(b.memory.buffer,b.ls_rom_address(),2048).equals(rom)).toBe(true);
  const gold = inflateSync(Buffer.from(row.expected,'base64'));
  let frame=0, keys=[0,0,0,0], buttons=0, range=1, register=1, trigger=0;
  const switches = () => b.ls_matrix(4,(3-range)|[64,96,32][register]!|[16,0,8][trigger]!);
  for (const command of row.inputs) {
    const [op, ...args] = command.split(' '), a=Number(args[0]), v=Number(args[1]);
    switch (op) {
    case 'new': ram.fill(0);keys=[0,0,0,0];switches();break;
    case 'boot': b.ls_reset_cpu();break;
    case 'ms': b.ls_run_cycles(400*a);break;
    case 'boundary': expect(b.ls_next_latch()).toBeGreaterThan(0);break;
    case 'key': { const bit=1<<(a&7), bank=a>>3; keys[bank]=v?keys[bank]!|bit:keys[bank]!&~bit;b.ls_matrix(bank,keys[bank]!);break; }
    case 'button': { const bit=a===6?128:1<<a;buttons=v?buttons|bit:buttons&~bit;b.ls_matrix(5,buttons);break; }
    case 'range': range=a;switches();break;
    case 'register': register=a;switches();break;
    case 'trigger': trigger=a;switches();break;
    case 'pedal': b.ls_matrix(6,a);break;
    case 'clock': b.ls_matrix(7,a);break;
    case 'write': ram[a]=v;break;
    case 'snap': {
      const pin=b.ls_pins(),p2=pin>>>18, fn=p2&7;
      const leds=(fn>=1&&fn<=5?1<<(fn-1):0)|(~p2&32)|(p2&64);
      const values=[pin&63,(pin>>6)&63,(pin>>12)&63,Number(!(p2&128)),Number(!!(p2&8)),Number(!(p2&16)),leds,...ram.subarray(10)];
      for(let i=0;i<values.length;i++) if(values[i]!==gold[frame*125+i])
        throw new Error(`${row.name} frame ${frame}, ${i<7?['KCV','range','random','gate','portamento','clock reset','LEDs'][i]:'RAM 0x'+(i+3).toString(16)}: ${values[i]} != ${gold[frame*125+i]}`);
      frame++;break;
    }
    default: throw new Error('Unexpected stimulus '+op);
    }
  }
  expect(frame).toBe(row.observations);
});
