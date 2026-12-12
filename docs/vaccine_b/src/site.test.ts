import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { VALUE_LISTS } from '../../../src/virus/param-table.ts';
import { attributes } from '../../shared/vnode.ts';
import { Face } from './panel.tsx';
import { AMOUNTS, MENUS, definableTarget, lamp, targets, type Ui } from './rules.ts';
import { offset, param, valueText } from './params.ts';

const face = Face({ onKnob() {}, onButton() {}, onPower() {} });
const classes = attributes(face, 'class');
const at = (name: string, value: number, single = Array.from({ length: 256 }, () => 64)) => { single[offset(param(name))] = value; return single; };
const on: Ui = { power: true, menu: null, amount: null };

test('the panel has the desktop unit\'s 32 knobs and 30 buttons, and names only known parameters', () => {
  expect(classes.filter((c) => c === 'knob vb-knob').length).toBe(32);
  expect(attributes(face, 'data-action').length).toBe(30);
  // param() throws for a name the table lacks.
  for (const names of attributes(face, 'data-params')) for (const n of names.split('|')) expect(param(n).name).toBe(n);
  for (const spec of attributes(face, 'data-lamp')) expect(['off', 'on', 'flash']).toContain(lamp(spec, Array.from({ length: 256 }, () => 0), on));
  for (const menu of Object.values(MENUS)) for (const n of menu.params) expect(param(n).name).toBe(n);
  // AMOUNT's labels fit the display's 16 characters.
  for (const steps of Object.values(AMOUNTS)) for (const s of steps) { expect(s.label.length).toBeLessThanOrEqual(16); for (const n of s.params) expect(param(n).name).toBe(n); }
});

test('FILTER SELECT and SHAPE choose what the shared knobs edit', () => {
  const reso = 'Filter1 Resonance|Filter2 Resonance';
  expect(targets(reso, 'Filter Select', at('Filter Select', 0)).map((d) => d.name)).toEqual(['Filter1 Resonance']);
  expect(targets(reso, 'Filter Select', at('Filter Select', 1)).map((d) => d.name)).toEqual(['Filter2 Resonance']);
  expect(targets(reso, 'Filter Select', at('Filter Select', 2)).map((d) => d.name)).toEqual(['Filter1 Resonance', 'Filter2 Resonance']);
  const wave = 'Osc1 Wave Select|Osc1 Pulsewidth';
  expect(targets(wave, 'Osc1 Shape>=64', at('Osc1 Shape', 63))[0]!.name).toBe('Osc1 Wave Select');
  expect(targets(wave, 'Osc1 Shape>=64', at('Osc1 Shape', 64))[0]!.name).toBe('Osc1 Pulsewidth');
});

test('the LEDs follow the patch and the panel state', () => {
  expect(lamp('is:Lfo1 Shape:2', at('Lfo1 Shape', 2), on)).toBe('on');
  expect(lamp('from:Lfo1 Shape:4', at('Lfo1 Shape', 9), on)).toBe('on');
  expect(lamp('select:0', at('Filter Select', 2), on)).toBe('on');
  expect(lamp('select:1', at('Filter Select', 0), on)).toBe('off');
  expect(lamp('transpose:-1', at('Transpose', 52), on)).toBe('on');
  // A destination lights while its amount is not zero, and flashes while AMOUNT edits it (both for OSC 1+2).
  expect(lamp('dest:lfo1:0', at('Osc1 Lfo1 Amount', 64), on)).toBe('off');
  expect(lamp('dest:lfo1:0', at('Osc1 Lfo1 Amount', 80), on)).toBe('on');
  expect(lamp('dest:lfo1:1', undefined, { ...on, amount: { lfo: 'lfo1', step: 1 } })).toBe('flash');
  expect(lamp('menu:filter', undefined, { ...on, menu: 'filter' })).toBe('on');
  expect(lamp('single', undefined, { ...on, power: false })).toBe('off');
});

test('values read as the instrument names them, and the definable knobs find their destination', () => {
  expect(valueText(param('Filter Routing'), 3)).toBe('Split');
  expect(valueText(param('Osc2 Semitone'), 64)).toBe('0');
  expect(valueText(param('Osc2 Semitone'), 76)).toBe('+12');
  expect(definableTarget('ModWheel')).toEqual({ cc: 1 });
  expect(definableTarget('PatchVolume')).toEqual({ def: param('Patch Volume') });
  expect(definableTarget('Off')).toBeNull();
});

// The user's naming rule: the site says Vaccine B and never names the original instrument or its maker.
test('the site never names the original instrument or its maker', () => {
  const pages = ['../index.html', '../README.md', 'main.tsx', 'panel.tsx', 'views.tsx', 'controls.tsx'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'));
  const texts = [...pages, JSON.stringify(MENUS), JSON.stringify(AMOUNTS), JSON.stringify(VALUE_LISTS)];
  for (const text of texts) expect(text.match(/Virus|Access|VIRUS|ACCESS/g)).toBeNull();
});
