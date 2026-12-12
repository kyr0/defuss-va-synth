import { FONT } from './lcd-font.ts';
import { lcdLines } from '../../../src/jl8000/protocol.ts';

/**
 * The 16×2 display, dot for dot: each character a 5×8 matrix from the character ROM, codes 0-15 from the CG RAM
 * glyphs the firmware writes (its bar graphs and symbols). Drawn on a canvas because the custom glyphs are pixels.
 * VERIFIED: browser_check.py reads the firmware's display through the text twin this class keeps ("PD Dual Saws").
 */
const PITCH = 4, DOT = 3, CHAR = 6 * PITCH, MARGIN_X = 7, MARGIN_Y = 16, LINE = 8 * PITCH + 8;
/** The display's colours with the backlight on and off: its background (`back`, `dark`), the dots that are set
 *  (`on`, `onDark`) and the faint dots that are not (`off`, `offDark`). */
export type LcdColors = { back: string; dark: string; on: string; onDark: string; off: string; offDark: string };
/** A positive display: dark dots on a yellow-green backlight (the Vaccine B's). */
export const POSITIVE: LcdColors = { back: '#a9bd2e', dark: '#3c4320', on: '#1d2608', onDark: '#2c3217', off: 'rgba(29, 38, 8, 0.09)', offDark: 'rgba(0, 0, 0, 0.12)' };
/** A negative display: green dots on black (the JL8000's). */
export const NEGATIVE: LcdColors = { back: '#070b06', dark: '#040504', on: '#8fe04a', onDark: '#1b2614', off: 'rgba(143, 224, 74, 0.035)', offDark: 'rgba(143, 224, 74, 0.015)' };

export class Lcd {
  private ddram = Array.from({ length: 40 }, () => 32);
  private cgram = Array.from({ length: 64 }, () => 0);
  private ctx: CanvasRenderingContext2D;
  private lit = false;
  constructor(private canvas: HTMLCanvasElement, private textOut: HTMLOutputElement, private colors = POSITIVE) {
    const scale = Math.max(1, Math.round(globalThis.devicePixelRatio || 1));
    const { width, height } = canvas;
    canvas.width = width * scale; canvas.height = height * scale;
    canvas.style.aspectRatio = `${width} / ${height}`;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(scale, scale);
    this.draw();
  }
  /** Backlight on (power) or off. */
  power(on: boolean) { this.lit = on; if (!on) this.ddram.fill(32); this.draw(); }
  // The firmware writes the display a character at a time; one redraw per frame shows the last state.
  text(ddram: number[]) { this.ddram = ddram; this.later(); }
  glyphs(cgram: number[]) { this.cgram = cgram; this.later(); }
  private queued = false;
  private later() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.draw(); }); }
  /** The display as text, custom glyphs as '·'. */
  get lines(): string[] { return lcdLines(this.ddram).map((l) => String.fromCharCode(...l.map((c) => (c >= 32 && c < 127 ? c : 0xb7)))); }

  private row(code: number, r: number): number {
    if (code < 16) return this.cgram[(code & 7) * 8 + r]! & 31;
    return FONT[code * 10 + r]!;
  }
  private draw() {
    const { ctx } = this, w = this.canvas.width, h = this.canvas.height;
    const k = this.colors;
    ctx.fillStyle = this.lit ? k.back : k.dark;
    ctx.fillRect(0, 0, w, h);
    const on = this.lit ? k.on : k.onDark, off = this.lit ? k.off : k.offDark;
    lcdLines(this.ddram).forEach((line, y) => line.forEach((code, x) => {
      for (let r = 0; r < 8; r++) {
        const bits = this.row(code, r);
        for (let c = 0; c < 5; c++) {
          ctx.fillStyle = bits & (16 >> c) ? on : off;
          ctx.fillRect(MARGIN_X + x * CHAR + c * PITCH, MARGIN_Y + y * LINE + r * PITCH, DOT, DOT);
        }
      }
    }));
    this.textOut.value = this.lit ? this.lines.join(' / ') : '';
  }
}
