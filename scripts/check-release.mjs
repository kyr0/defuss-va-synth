import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const file=name=>readFile(new URL(name,root));
const sha=async name=>createHash('sha256').update(await file(name)).digest('hex');
const pins=JSON.parse(await file('vendor/sources.lock.json'));
for (const [name,expected] of Object.entries(pins.archivesSha256)) {
  assert.equal(await sha('vendor/'+name),expected,name);
}
for (const [model,engine,receipt,mode] of [
  ['jp8000','je8086','jp-native-interp-parity','jit'],['jp8000','je8086','jp-native-desktop-parity','desktop-jit'],
  ['virus-b','osirus','virus-native-jit-parity','jit']
]) {
  const report=JSON.parse(await file('evidence/'+receipt+'.json'));
  assert.equal(report.model,model);
  assert.equal(report.mode,mode);
  assert.equal(report.bitExact,true);
  assert.equal(report.maxAbsError,0);
  assert.equal(report.nativeSha256,report.renderedSha256);
  assert.equal(report.traceSha256,await sha('tests/oracle/'+model+'.tsv'));
  assert.equal(report.hostSha256,await sha('dist/firmware-host.js'),'Requalify the firmware host');
  for (const [suffix,key] of [['.wasm','wasmSha256'],['.mjs','factorySha256']]) {
    const name=engine+'_engine'+suffix;
    assert.equal(report[key],await sha('engines/'+name),'Requalify '+name);
    assert.equal(report[key],await sha('dist/'+name),'Rebuild dist/'+name);
  }
  const traceFile = model==='jp8000' && mode==='desktop-jit' ? 'jp8000-desktop' : model;
  const controls = JSON.parse(await file('tests/oracle/'+traceFile+'-wasm-controls.json'));
  assert.equal(controls.javascriptSha256,report.hostSha256);
  assert.equal(controls.wasmSha256,report.wasmSha256);
  assert.equal(controls.factorySha256,report.factorySha256);
  for (const [control,trace] of Object.entries({score:model,repeat:model,mute:'silence',held:model+'-held',cutoff:model+'-cutoff'})) {
    const row=controls.controls[control];
    assert.equal(row.scoreSha256,await sha('tests/oracle/'+trace+'.tsv'));
    assert.ok(row.compiled && row.byteExact && row.wasmSha256===row.nativeSha256);
  }
  assert.ok(report.stats.jitCompiledFrames>0 || report.stats.jitCompiledInstructions>0);
}
console.log('Native references, scores, both runtime JITs and their host match their receipts.');
