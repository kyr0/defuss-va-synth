/**
 * Recursive-descent listing of the LT-8000 H8S code from the decode table that h8decode prints.
 * Usage: node re/jp8000/h8map.ts ROM DECODE.tsv OUTDIR [TRACEDIR]
 * Writes OUTDIR/h8.lst (labelled listing, data as hex), OUTDIR/h8.json (functions, xrefs, indirect sites).
 * TRACEDIR is the output of re/jp8000/trace.ts, or several separated by commas. Their observed calls and jumps add entry points that static flow
 * cannot reach, such as targets of jump tables and function pointers, and its read flags mark data rows.
 *
 * VERIFIED: static flow alone reached 83 functions of v1.05 because most calls go through registers; with the
 * observed transfers of the six re/jp8000 traces the listing holds 1,088 functions and every executed instruction start.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export type Instruction = { address:number; length:number; op:string; args:string };
export type Flow = { next:boolean; target?:number; call?:boolean; indirect?:boolean; trap?:number };

export function parseDecode(tsv:string):Map<number,Instruction> {
  const table=new Map<number,Instruction>();
  for(const line of tsv.split('\n')){
    if(!line)continue;
    const [a,l,text='']=line.split('\t');
    const address=parseInt(a!,16), length=Number(l);
    const space=text.indexOf(' ');
    table.set(address,{address,length,op:space<0?text:text.slice(0,space),args:space<0?'':text.slice(space+1)});
  }
  return table;
}

const CONDITIONAL=new Set(['BHI','BLS','BCC','BCS','BNE','BEQ','BVC','BVS','BPL','BMI','BGE','BLT','BGT','BLE']);
/** Control flow of one decoded instruction, from its mnemonic and printed operands. */
export function flowOf(i:Instruction):Flow {
  const direct=/^#0x([0-9a-f]+)$/.exec(i.args), target=direct?parseInt(direct[1]!,16):undefined;
  switch(i.op){
  case 'BRA': return {next:false,target};
  case 'BRN': return {next:true};
  case 'BSR': return {next:true,target,call:true};
  case 'JSR': return target===undefined?{next:true,call:true,indirect:true}:{next:true,target,call:true};
  case 'JMP': return target===undefined?{next:false,indirect:true}:{next:false,target};
  case 'RTS': case 'RTE': return {next:false};
  case 'TRAPA': return {next:true,trap:Number(i.args)};
  default: return CONDITIONAL.has(i.op)?{next:true,target}:{next:true};
  }
}

/** An observed transfer: the successor `to` of the instruction at `from`, `call` when SP dropped by 4. */
export type Edge = { from:number; to:number; call:boolean };
export type Analysis = {
  code:Map<number,Instruction>; functions:Set<number>; labels:Set<number>;
  xrefs:Map<number,number[]>; indirect:{address:number;text:string}[]; bad:number[];
};

/** Follow control flow from the entry points; data never decodes as code unless something reaches it. */
export function analyze(rom:Uint8Array, table:Map<number,Instruction>, edges:Edge[]=[], irqEntries:number[]=[]):Analysis {
  const code=new Map<number,Instruction>(), functions=new Set<number>(), labels=new Set<number>();
  // indirect: every register or memory-indirect JMP/JSR site; the trace resolves the targets it observed.
  const xrefs=new Map<number,number[]>(), indirect:{address:number;text:string}[]=[], bad:number[]=[];
  const work:number[]=[];
  const view=new DataView(rom.buffer,rom.byteOffset,rom.byteLength);
  const inRom=(a:number)=>a>=0 && a<rom.length && !(a&1);
  const entry=(a:number,isFunction:boolean,from?:number)=>{
    if(!inRom(a))return;
    if(isFunction)functions.add(a); else labels.add(a);
    if(from!==undefined){const list=xrefs.get(a)??[];if(!list.includes(from))list.push(from);xrefs.set(a,list);}
    work.push(a);
  };
  // H8S advanced mode: vector n is the 32-bit word at 4n; vector 0 is reset. TRAPA #n uses vector 8 + n.
  for(let v=0;v<64;v++){const a=view.getUint32(4*v)&0xffffff;if(a && a!==0xffffff)entry(a,true);}
  for(const a of irqEntries)entry(a,true);
  // Observed successors that are not the next instruction are transfers; a call leaves SP 4 lower.
  for(const e of edges){
    const i=table.get(e.from);
    if(!i || !i.length)continue;
    const flow=flowOf(i);
    // A return lands after a call or an interrupted instruction: walk from there, but it needs no label.
    if(i.op==='RTS' || i.op==='RTE'){ if(inRom(e.to))work.push(e.to); continue; }
    // A JMP or BRA can target the next address (a jump-table entry), so only falling through is sequential.
    if(e.to!==e.from+i.length || !flow.next)entry(e.to,e.call,e.from);
  }
  while(work.length){
    let a=work.pop()!;
    while(inRom(a) && !code.has(a)){
      const i=table.get(a);
      if(!i || !i.length){bad.push(a);break;}
      code.set(a,i);
      const f=flowOf(i);
      if(f.target!==undefined)entry(f.target,!!f.call,a);
      if(f.trap!==undefined)entry(view.getUint32(4*(8+f.trap))&0xffffff,true,a);
      if(f.indirect)indirect.push({address:a,text:`${i.op} ${i.args}`});
      if(!f.next)break;
      a+=i.length;
    }
  }
  return {code,functions,labels,xrefs,indirect,bad};
}

const hex=(n:number,w=6)=>n.toString(16).padStart(w,'0');
function labelOf(a:Analysis,address:number){ return a.functions.has(address)?`sub_${hex(address)}`:`loc_${hex(address)}`; }

/** Text listing: code with labels and cross references; everything else as 16-byte hex rows with ASCII.
 * A data row starts with `R` when the trace saw the program read one of its bytes. */
export function listing(rom:Uint8Array, a:Analysis, read?:Uint8Array):string {
  const out:string[]=[];
  // Byte ranges covered by decoded instructions.
  const covered=new Uint8Array(rom.length);
  for(const i of a.code.values())covered.fill(1,i.address,i.address+i.length);
  let p=0;
  while(p<rom.length){
    const i=a.code.get(p);
    if(i){
      if(a.functions.has(p)||a.labels.has(p)){
        const refs=a.xrefs.get(p)??[];
        if(a.functions.has(p))out.push('');
        out.push(`${labelOf(a,p)}:${refs.length?`\t; xref ${refs.slice(0,8).map(r=>hex(r)).join(' ')}${refs.length>8?` +${refs.length-8}`:''}`:''}`);
      }
      const bytes=Array.from(rom.subarray(p,p+i.length),b=>hex(b,2)).join('');
      const args=i.args.replace(/#0x([0-9a-f]{6})\b/g,(m,t)=>{const n=parseInt(t,16);return a.code.has(n)&&(a.functions.has(n)||a.labels.has(n))?labelOf(a,n):m;});
      out.push(`  ${hex(p)}  ${bytes.padEnd(21)}${i.op.padEnd(8)}${args}`);
      p+=i.length;
      continue;
    }
    let end=p+1;
    while(end<rom.length && !covered[end] && end-p<16)end++;
    const row=rom.subarray(p,end);
    if(row.every(b=>b===0xff)){
      let run=end;while(run<rom.length && !covered[run] && rom[run]===0xff)run++;
      if(run-p>=32){out.push(`  ${hex(p)}  .fill ${run-p}, 0xff`);p=run;continue;}
    }
    const wasRead=read && row.some((_,k)=>read[p+k]!&8);
    out.push(`${wasRead?'R':' '} ${hex(p)}  .byte ${Array.from(row,b=>hex(b,2)).join(' ').padEnd(48)}; ${Array.from(row,b=>b>=32&&b<127?String.fromCharCode(b):'.').join('')}`);
    p=end;
  }
  return out.join('\n')+'\n';
}

if(import.meta.main){
  const [romPath,tsvPath,outDir,tracePath]=process.argv.slice(2);
  if(!romPath||!tsvPath||!outDir)throw new Error('Usage: h8map.ts ROM DECODE.tsv OUTDIR [TRACE.bin]');
  const rom=new Uint8Array(readFileSync(romPath));
  const table=parseDecode(readFileSync(tsvPath,'utf8'));
  const edges:Edge[]=[], irq:number[]=[];
  let trace:Uint8Array|undefined;
  for(const dir of tracePath?tracePath.split(','):[]){
    const flags=new Uint8Array(readFileSync(join(dir,'trace.bin')));
    if(!trace)trace=flags; else for(let a=0;a<trace.length;a++)trace[a]!|=flags[a]!;
    const raw=readFileSync(join(dir,'edges.bin')), words=new Uint32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
    for(let k=0;k<words.length;k+=3)edges.push({from:words[k]!,to:words[k+1]!,call:(words[k+2]!&1)===1});
  }
  if(trace)for(let a=0;a<trace.length;a++)if(trace[a]!&16)irq.push(a);
  const result=analyze(rom,table,edges,irq);
  mkdirSync(outDir,{recursive:true});
  writeFileSync(join(outDir,'h8.lst'),listing(rom,result,trace));
  if(trace){
    // Executed instruction starts the listing does not hold would mean a decode or flow error.
    let missed=0;for(let a=0;a<trace.length;a+=2)if(trace[a]!&1 && !result.code.has(a))missed++;
    if(missed)console.error(`warning: ${missed} executed instruction starts are not in the listing`);
  }
  let codeBytes=0;for(const i of result.code.values())codeBytes+=i.length;
  const summary={functions:result.functions.size,labels:result.labels.size,instructions:result.code.size,codeBytes,
    indirectSites:result.indirect.length,badDecodes:result.bad.length};
  writeFileSync(join(outDir,'h8.json'),JSON.stringify({...summary,
    functionList:[...result.functions].sort((x,y)=>x-y).map(a=>hex(a)),
    indirectList:result.indirect.map(u=>({address:hex(u.address),text:u.text})),
    badList:result.bad.map(a=>hex(a))},null,1));
  console.log(JSON.stringify(summary));
}
