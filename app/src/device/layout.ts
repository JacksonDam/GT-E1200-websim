import type { Key } from '../mmi/keys';

/**
 * The phone, as a product photo of the GT-E1200 (assets/device/phone.webp, made by
 * tools/skin/make_skin.py), in units of the photo's pixels. The page draws the phone's own
 * 128 x 128 screen over the photo's LCD, which the photo has painted black. Keys are the photo's
 * keys: boxes over the two soft keys, Dial and Power/End, the 4-way key around the Confirm key,
 * then 1-9, *, 0, #.
 */
export const IMG_W = 929, IMG_H = 2237;
export const LCD = { x: 169.5, y: 358.59, size: 593, r: 8 };

/** the 4-way key's outer box and the Confirm key inside it */
export const NAV = { x0: 304, y0: 1150, x1: 629, y1: 1455 };
export const OK = { x0: 372, y0: 1217, x1: 560, y1: 1383 };

export interface KeyBox {
  name: Key;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const COLS = [50, 319, 624, 880], ROWS = [1460, 1618, 1766, 1918, 2092];
const grid = (name: Key, row: number, col: number): KeyBox =>
  ({ name, x0: COLS[col], y0: ROWS[row], x1: COLS[col + 1], y1: ROWS[row + 1] });

export const KEY_BOXES: KeyBox[] = [
  { name: 'lsk', x0: 50, y0: 1150, x1: 304, y1: 1313 },
  { name: 'call', x0: 50, y0: 1313, x1: 304, y1: 1460 },
  { name: 'rsk', x0: 629, y0: 1150, x1: 880, y1: 1313 },
  { name: 'end', x0: 629, y0: 1313, x1: 880, y1: 1460 },
  grid('1', 0, 0), grid('2', 0, 1), grid('3', 0, 2),
  grid('4', 1, 0), grid('5', 1, 1), grid('6', 1, 2),
  grid('7', 2, 0), grid('8', 2, 1), grid('9', 2, 2),
  grid('star', 3, 0), grid('0', 3, 1), grid('hash', 3, 2),
];

const inside = (b: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number) =>
  x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1;

/** the key under a point in the photo's pixels */
export function hit(x: number, y: number): Key | null {
  if (inside(OK, x, y)) return 'ok';
  if (inside(NAV, x, y)) {
    // the side of the 4-way key it is nearest, the box's diagonals between them
    const cx = (NAV.x0 + NAV.x1) / 2, cy = (NAV.y0 + NAV.y1) / 2;
    const dx = (x - cx) / (NAV.x1 - NAV.x0), dy = (y - cy) / (NAV.y1 - NAV.y0);
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  }
  for (const k of KEY_BOXES) if (inside(k, x, y)) return k.name;
  return null;
}

/** the play window's keyboard map (e1200-hle README "Keys"; window.cpp) */
export function keyFor(e: KeyboardEvent): Key | null {
  const c = e.code, shift = e.shiftKey;
  if (c === 'Digit8') return shift ? 'star' : '8';
  if (c === 'Digit3') return shift ? 'hash' : '3';
  const m = /^(Digit|Numpad)([0-9])$/.exec(c);
  if (m) return m[2] as Key;
  switch (c) {
    case 'NumpadMultiply': return 'star';
    case 'NumpadDivide': return 'hash';
    case 'ArrowUp': return 'up';
    case 'ArrowDown': return 'down';
    case 'ArrowLeft': return 'left';
    case 'ArrowRight': return 'right';
    case 'Enter': case 'NumpadEnter': return 'ok';
    case 'F1': case 'BracketLeft': return 'lsk';
    case 'F2': case 'BracketRight': case 'Backspace': case 'Delete': return 'rsk';
    case 'F3': case 'Tab': return 'call';
    case 'F4': case 'Escape': return 'end';
  }
  if (e.key === '*') return 'star';
  if (e.key === '#') return 'hash';
  return null;
}

/** e1200-hle's backlight_factor (window.cpp): the LED current (32 - step) / 32, full at 20/32,
 *  gamma 2.2. The panel looks this bright in the play window. */
export function lightFactor(step: number | null): number {
  if (step === null) return 0;
  const current = (32 - step) / 32;
  if (current <= 0) return 0;
  return Math.pow(Math.min(1, current / (20 / 32)), 1 / 2.2);
}
