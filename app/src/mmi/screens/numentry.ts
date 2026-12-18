import { W, type Gfx } from '../../gfx/fb';
import { width, type Font } from '../../gfx/text';
import type { Key } from '../keys';

/**
 * The firmware's number entry, as every box that takes a number has it (refs/hle/contacts-number-
 * cursor, cross-reject-cursor, msg-voiceserver-cursor, msg-set-sc-cursor, msg-set-block-cursor,
 * msg-create-to-cursor, calls-number-cursor): digits go in at the cursor; left and right move it
 * a digit and stop at the ends; Clear deletes the digit before it (none at the start). The cursor
 * is at the end again whenever the box is focused again (contacts-number-cursor back).
 */
export class NumberCursor {
  /** the digits before the cursor; null: at the end, wherever that is */
  pos: number | null = null;

  at(s: string): number {
    return Math.min(this.pos ?? s.length, s.length);
  }

  reset() {
    this.pos = null;
  }

  /** s with ch typed at the cursor (s as it was if it holds max already) */
  insert(s: string, ch: string, max = Infinity): string {
    if (s.length >= max) return s;
    const at = this.at(s);
    if (this.pos !== null) this.pos = at + 1;
    return s.slice(0, at) + ch + s.slice(at);
  }

  /** s without the digit before the cursor (as it was at the start) */
  del(s: string): string {
    const at = this.at(s);
    if (!at) return s;
    if (this.pos !== null) this.pos = at - 1;
    return s.slice(0, at - 1) + s.slice(at);
  }

  /** left / right: the cursor a digit that way, stopping at the ends; false for other keys */
  move(s: string, k: Key): boolean {
    if (k !== 'left' && k !== 'right') return false;
    const n = s.length, to = Math.max(0, Math.min(n, this.at(s) + (k === 'left' ? -1 : 1)));
    this.pos = to === n ? null : to;
    return true;
  }
}

/** The cursor's x for s drawn from x with the cursor before character `at`: after the last
 *  digit at the end, a pixel further left between two (contacts-number-cursor l1-l9). */
export function cursorX(font: Font, s: string, at: number, x: number): number {
  return at >= s.length ? x + width(font, s) : x + width(font, s.slice(0, at)) - 1;
}

/** the cursor as the firmware draws it: a column inverted from the box's colour to the cursor's
 *  (a digit's edge pixel under it turns 0x211C21: contacts-number-cursor long-l6) */
export function invertColumn(g: Gfx, x: number, y: number, h: number, box: number, cursor: number) {
  if (x < 0 || x >= W) return;
  for (let r = y; r < y + h; r++) g.px[r * W + x] ^= box ^ cursor;
}

/** Where a number starts in a box `x0`-wide one line high, and which of its digits show: the end
 *  of a number too long for the box, the cursor at `max` at most; with the cursor moved back into
 *  it, whole digits from the one before the cursor (contacts-number-cursor long-l12 to long-r8). */
export function numberView(font: Font, s: string, at: number, x0: number, max: number, boxW: number): { x: number; text: string; tx: number } {
  const w = width(font, s), first = Math.max(0, at - 1);
  const scrolled = x0 - width(font, s.slice(0, first));
  if (max - w >= scrolled || w <= max - x0) {
    const x = Math.min(x0, max - w);
    return { x, text: s, tx: x };
  }
  let last = first;
  while (last < s.length && width(font, s.slice(first, last + 1)) <= boxW) last++;
  return { x: scrolled, text: s.slice(first, last), tx: x0 };
}
