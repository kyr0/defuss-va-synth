import { test, expect } from 'bun:test';
import { RateConverter } from '../src/rate.ts';
function tone(hz:number, outputRate:number, partition:number) {
  const src=new RateConverter(88200,outputRate), data=new Float32Array(4096);
  const left=new Float32Array(outputRate), right=new Float32Array(left.length);
  let input=0;
  const pull=(n:number)=>{for(let i=0;i<n;i++) {data[i*2]=Math.sin(2*Math.PI*hz*input++/88200);data[i*2+1]=0;}return data;};
  for(let i=0;i<left.length;i+=partition) src.render(left,right,i,Math.min(partition,left.length-i),pull);
  expect(input).toBe(88200); expect(right.every(x=>x===0)).toBe(true);
  return left;
}
test('Native-clock conversion rejects the out-of-band tone and preserves passband and sample count',()=>{
  for(const rate of [44100,48000]) {
    for(const hz of [440,18000,30000]) {
      const pcm=tone(hz,rate,127); let power=0;
      for(let i=1000;i<pcm.length;i++) power+=pcm[i]**2;
      const db=10*Math.log10(2*power/(pcm.length-1000));
      if(hz<20000) expect(Math.abs(db)).toBeLessThan(0.2); else expect(db).toBeLessThan(-60);
    }
  }
});
test('Host partitions leave samples identical',()=>{
  expect(Buffer.from(tone(440,48000,127).buffer).equals(Buffer.from(tone(440,48000,19).buffer))).toBe(true);
});
