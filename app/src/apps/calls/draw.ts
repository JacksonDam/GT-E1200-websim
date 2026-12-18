import { W, type Gfx } from '../../gfx/fb';
import { img } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { blitMask, C, softKeys, statusBar } from '../../mmi/ui';
import { POPUP_KEY } from '../../mmi/screens/popup';
import { T, THEMES } from '../../mmi/theme';

/**
 * The call screens' drawing pieces, every one matched against e1200-hle (refs/hle/calls-*; the
 * scratch probes in1-in4, out1-out3, ic1 found them first).
 *
 * The top: rows 0-76 the menus' background, the status bar over it; the ring (the charging screen's four
 * 60 x 60 masks, a quarter further round each) at (34, 15) and the call's 44 x 44 icon at (42, 21),
 * both white alpha masks. The bottom: white from row 77, the C.popupLine line at row 112 and the
 * soft keys in POPUP_KEY on white, as on a popup; the centre key is the speaker (a 15 x 15 mask at
 * (56, 113), with waves when the loudspeaker is on).
 */
/** The call screens' colours by theme (refs/hle/calls-theme-skyline, -emerald; Ocean from every
 *  other calls flow): the top is the theme's background (T.bg) and the timer's bar, the volume
 *  pyramid and the number box's band its options highlight (T.optHi); these are the rest. */
export interface CallColours {
  /** the ring and the big icon's tint */
  tint: number;
  /** under the ring: the number's area and its text (ringing, dialling, the end screens) */
  low: number;
  lowText: number;
  /** a connected call's number row */
  row: number;
  /** a held call's text in the bar (its row is HELD_BG in every theme) */
  heldText: number;
}
const CALL_COLOURS: CallColours[] = [
  { tint: 0xffff, low: 0xffff, lowText: 0x0000, row: 0xffff, heldText: 0xc67a },   // Ocean
  { tint: 0x045f, low: 0x03ff, lowText: 0xffff, row: 0xdf1b, heldText: 0xc71f },   // Skyline
  { tint: 0xffff, low: 0xffff, lowText: 0x0000, row: 0xffff, heldText: 0xc6b8 },   // Emerald
];
export function CC(): CallColours {
  return CALL_COLOURS[Math.max(0, THEMES.findIndex((p) => p.bg === T.bg))];
}
export const HELD_BG = 0x5acb;

export const RING = ['cla/26bab2', 'cla/26bdee', 'cla/26c110', 'cla/26c446'];
/** the big icons: an incoming call, a call being made, a connected call (240c7e; 241694 is the
 *  same picture) */
export const BIG = { in: 'cla/23fb98', out: 'cla/240518', active: 'cla/240c7e' };
/** the number row's icon of a connected or held call, 15 x 15 opaque at (2, 78) */
export const ROW = { active: 'cla/23f97c', held: 'cla/23fa40' };
/** the muted microphone at the number row's right, 15 x 15 opaque at (111, 78) */
export const MUTED = 'cla/23fb06';
export const SPEAKER = { off: 'cla/23eb74', on: 'cla/23ebcc' };

/** The ring arc turns a quarter every 34 kernel ticks (as the charging screen's). */
export const RING_STEP = 34 * (120 / 13);

export function top(g: Gfx, big: string, ring: number | null) {
  g.fill(0, 0, W, 77, T.bg);
  statusBar(g);
  const tint = CC().tint;
  if (ring !== null) blitMask(g, RING[ring & 3], 34, 15, tint);
  blitMask(g, big, 42, 21, tint);
}

/** the white bottom with the line and the soft keys (centre: the speaker, or nothing) */
export function bottom(g: Gfx, bg: number, left: string, right: string, speaker: boolean | null) {
  g.fill(0, 77, W, 35, bg);
  g.hline(0, 112, W, C.popupLine);
  g.fill(0, 113, W, 15, C.white);
  softKeys(g, left, right, POPUP_KEY);
  if (speaker !== null) blitMask(g, speaker ? SPEAKER.on : SPEAKER.off, 56, 113, POPUP_KEY);
}

/** bold 16 px text ending at x 124 (the call states under the number, "Call ended" in the bar).
 *  One too wide for x0-124 is cut to the whole characters that end by x 124, drawn from x0, and
 *  does not scroll (Polish: "Wybieranie numeru.." from x 4, "Połączenie zakończo" from 2 under
 *  the number and from 4 in the bar, "Połączenie nieodebr" from 2: refs/hle-pl/calls-outgoing
 *  dial and end, calls-cancel, calls-missed) */
export function right(g: Gfx, s: string, y: number, color: number, x0 = 2) {
  const w = width(Font.F16B, s);
  if (w <= 124 - x0) return text(g, Font.F16B, s, 124 - w, y, color);
  let cut = '';
  for (const ch of s) {
    if (width(Font.F16B, cut + ch) > 124 - x0) break;
    cut += ch;
  }
  text(g, Font.F16B, cut, x0, y, color);
}

export function hms(s: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

export function icon(g: Gfx, name: string, x: number, y: number) {
  g.blit(img(name), x, y);
}
