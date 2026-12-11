import { expect, test } from 'bun:test';
import {
  la303Command, la303Control, la303Key, la303Memory, la303MemoryReply, la303Pattern,
  la303StatusReply, decodeLa303Memory, decodeLa303Status, isLa303Patch, isLa303Step, LA303_PRESETS,
} from '../../src/index.ts';

test('physical pattern rows encode rests, ties, flags, length and triplet in original battery layout', () => {
  const pat = la303Pattern(3, 1, 7, [{key: 4, down: true, accent: true}, {key: 0, time:'tie'},
    {key: 12, up:true, slide:true}, {key:0, time:'rest'}], true);
  expect([...pat.subarray(5, 8)]).toEqual([3,1,7]);
  expect([...pat.subarray(8, 13)]).toEqual([4,4,12,15,14]);
  expect(pat[23]).toBe(13);
  expect([...pat.subarray(24,28)]).toEqual([13,5,10,0]);
  expect([...la303Pattern(0,0,0,[]).subarray(8,10)]).toEqual([14,15]);
  expect(() => la303Pattern(4,0,0,[])).toThrow();
  expect(() => la303Pattern(0,2,0,[])).toThrow();
  expect(() => la303Pattern(0,0,8,[])).toThrow();
  expect(() => la303Pattern(0,0,0,Array(16).fill({key:1}),true)).toThrow();
  expect(() => la303Pattern(0,0,0,Array(3))).toThrow();
  expect(isLa303Step({key:13})).toBe(false);
  expect(isLa303Step({key:1,accent:2})).toBe(false);
  expect(isLa303Step({key:1,time:'invalid'})).toBe(false);
});
test('a tie spans the loop boundary and a tie following a rest remains silent', () => {
  const loop = la303Pattern(0,0,0,[{key:0,time:'tie'}, {key:0,time:'rest'}, {key:0,time:'tie'}, {key:8,accent:true}]);
  expect([...loop.subarray(8,12)]).toEqual([8,15,15,8]);
  expect([...loop.subarray(24,28)]).toEqual([4,0,0,12]);
  const silent = la303Pattern(0,0,0,[{key:0,time:'tie'}]);
  expect([...silent.subarray(8,10)]).toEqual([15,14]);
});
test('selectors and controls expose finite hardware ranges', () => {
  expect([...la303Command('tempo',300).subarray(5,7)]).toEqual([44,2]);
  expect(() => la303Command('tempo',301)).toThrow();
  expect(() => la303Command('mode',4)).toThrow();
  expect(() => la303Command('track',7)).toThrow();
  expect(() => la303Control('waveform',2)).toThrow();
  expect(() => la303Control('cutoff',NaN)).toThrow();
  expect(() => la303Key(23,true)).toThrow();
  expect([...la303Key(22,false).subarray(5,7)]).toEqual([22,0]);
  expect(isLa303Patch(LA303_PRESETS[0]!.patch)).toBe(true);
  expect(isLa303Patch({...LA303_PRESETS[0]!.patch,tune:-1})).toBe(false);
});
test('board replies preserve 21 LED bits and all 3072 nibbles', () => {
  const state={running:true,dac:63,gate:true,accent:true,slide:false,leds:0x1fffff,mode:3,track:6};
  expect(decodeLa303Status(la303StatusReply(state))).toEqual(state);
  expect(decodeLa303Status(la303Command('status'))).toBeNull();
  const bad=la303StatusReply(state);bad[13]=4;
  expect(decodeLa303Status(bad)).toBeNull();
  const ram=Uint8Array.from({length:3072},(_,i)=>i&15);
  expect(decodeLa303Memory(la303MemoryReply(ram))).toEqual(ram);
  expect(decodeLa303Memory(la303Memory(ram))).toBeNull();
  ram[3071]=16;
  expect(() => la303Memory(ram)).toThrow();
  expect(decodeLa303Memory(la303MemoryReply(ram))).toBeNull();
});
