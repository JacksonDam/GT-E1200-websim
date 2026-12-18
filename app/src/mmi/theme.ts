/**
 * The three themes of Display > Theme (wave 2J): Ocean (the default), Skyline and Emerald. Each
 * is a palette of the colours the shared screens draw with, by role; `T` is the theme in force
 * (a mutable copy: setTheme() replaces its values, so code reads `T.bg` at drawing time).
 *
 * Every value was read as RGB565 from refs/hle: Ocean from wave 1's flows, the
 * other two from settings-theme-skyline and settings-theme-emerald (the shot is named beside each).
 * The firmware's /a/customer/images/UCS/Default/cfg/Default-1..3.thm (theme1..3) hold some of the
 * same values (the highlights 0xFFFF / 0x045F / 0xC7E0, the options highlight 0x010A / 0x03FF /
 * 0x0220, Skyline's soft keys 0x4228 and dimmed white 0x632C), but their layout is not decoded, so
 * the palettes are measured, not read from them.
 *
 * Masks tinted with blitMask() (arrows, the centre tick) are given as the tint that reproduces the
 * capture with the mask's own alpha (63 of 64 on their ink).
 */
export interface Palette {
  /** the menus' background, title bar and soft-key bar */
  bg: number;
  /** text on the background: titles, rows, labels, values */
  text: number;
  /** the highlighted row (lists, forms) and the text on it */
  hi: number;
  hiText: number;
  /** soft-key labels on the menu bar, and the lines under the title and above the soft keys */
  key: number;
  line: number;
  /** the scroll thumb */
  thumb: number;
  /** the tabbed title's arrows and the centre soft key's tick (tints) */
  arrow: number;
  tick: number;
  /** a focused value box: its bevel's light and dark edges, inside, and its text */
  boxLight: number;
  boxDark: number;
  boxIn: number;
  boxText: number;
  /** a focused time / date entry: the box, its text, the part being typed and its digits */
  entry: number;
  entryText: number;
  entryPart: number;
  entryPartText: number;
  /** a focused picker's arrows */
  pickArrow: number;
  /** volume bars: filled and outline, on the highlight and on the background */
  barOnHi: number;
  barOffHi: number;
  barOn: number;
  barOff: number;
  /** the options popup's highlight; message popups' icons */
  optHi: number;
  popupIcon: number;
  /** the password popup: its title band, the field's frame and inside, the stars, the cursor */
  band: number;
  fieldFrame: number;
  field: number;
  stars: number;
  cursor: number;
  /** the slider: the track's frames (outer, inner) and inside; the thumb's frames and inside */
  trackOuter: number;
  trackInner: number;
  trackIn: number;
  thumbOuter: number;
  thumbInner: number;
  thumbIn: number;
  /** the dialler's digits and cursor; the cursor inverts its column by XOR with dialXor (Ocean:
   *  0xFFFF, the yellow 0xFFD1 on the blue; the others give their cursor colour on their
   *  background: refs/hle/settings-theme-skyline and -emerald, 05-dialler) */
  dial: number;
  dialCursor: number;
  dialXor: number;
  /** the main menu's focused cell: its tile image, or a colour drawn in its place */
  menuTile: string | number;
  /** a greyed row's text, on the background and on the highlight */
  grey: number;
  greyOn: number;
  /** the text editor's mode badge: its boxes and letters (masks) */
  badgeBox: number;
  badgeText: number;
  /** the symbol picker's panel image, its grey levels as each theme shows them: the cells, the
   *  frame, the cells' corners (the background is `bg`) */
  symCell: number;
  symPanel: number;
  symCorner: number;
  /** the panel image's 0x0841 and 0x0861 levels (the background in Ocean and Emerald) */
  symDigit: number;
}

export const OCEAN: Palette = {
  bg: 0x002e, text: 0xffff, hi: 0xffff, hiText: 0x0000, key: 0xd6bc, line: 0x7bf6, thumb: 0xad99,
  arrow: 0xe71d, tick: 0xd6bd,
  boxLight: 0xef7d, boxDark: 0x0000, boxIn: 0xad95, boxText: 0x0000,
  entry: 0x0000, entryText: 0xdf1b, entryPart: 0xffff, entryPartText: 0x20e4,
  pickArrow: 0x0000,
  barOnHi: 0x0000, barOffHi: 0x4a69, barOn: 0xffff, barOff: 0xad99,
  optHi: 0x010a, popupIcon: 0x010a,
  band: 0x9536, fieldFrame: 0xffff, field: 0x0000, stars: 0xdf1b, cursor: 0xffff,
  trackOuter: 0xffff, trackInner: 0x18c3, trackIn: 0x9d18, thumbOuter: 0xffff, thumbInner: 0x18c3, thumbIn: 0xffff,
  dial: 0xffff, dialCursor: 0xffd1, dialXor: 0xffff,
  menuTile: 'tfi/images/menu/00_mainmenu_focus_bg_01',
  grey: 0x9d18, greyOn: 0x5acb, badgeBox: 0x18c3, badgeText: 0xffff,
  symCell: 0x4a93, symPanel: 0x6334, symCorner: 0x088e, symDigit: 0x002e,
};

/** settings-theme-skyline (13-editor: the box; 17-timedate: the entry; 22-password; 23-slider) */
export const SKYLINE: Palette = {
  bg: 0xffff, text: 0x0000, hi: 0x045f, hiText: 0xffff, key: 0x4228, line: 0x9cf3, thumb: 0x4a69,
  arrow: 0x18e3, tick: 0x632c,
  boxLight: 0xffff, boxDark: 0x0861, boxIn: 0x02f5, boxText: 0xffff,
  entry: 0xffff, entryText: 0x18c3, entryPart: 0x0000, entryPartText: 0xe73c,
  pickArrow: 0xffff,
  barOnHi: 0xffff, barOffHi: 0xaedf, barOn: 0x045f, barOff: 0x4d5f,
  optHi: 0x03ff, popupIcon: 0x03ff,
  band: 0x965f, fieldFrame: 0x045f, field: 0xffff, stars: 0x18c3, cursor: 0x0000,
  trackOuter: 0x0000, trackInner: 0xdf1b, trackIn: 0x5acb, thumbOuter: 0x0000, thumbInner: 0xdf1b, thumbIn: 0x7e1f,
  dial: 0x045f, dialCursor: 0x045f, dialXor: 0xffff ^ 0x045f,
  menuTile: 'tfi/images/menu/00_mainmenu_focus_bg_01',
  // settings-theme-text-skyline: 12-greyed, 04-typed (the badge), 05-symbols
  grey: 0x5acb, greyOn: 0x9e9f, badgeBox: 0xdf1b, badgeText: 0x0000,
  symCell: 0xad75, symPanel: 0x94d2, symCorner: 0xef7d, symDigit: 0xf7de,
};

/** settings-theme-emerald (the same shots) */
export const EMERALD: Palette = {
  bg: 0x0224, text: 0xffff, hi: 0xc7e0, hiText: 0x0000, key: 0xd6fa, line: 0x7cf1, thumb: 0xae16,
  arrow: 0xe75c, tick: 0xd71b,
  boxLight: 0xef7d, boxDark: 0x0000, boxIn: 0x8580, boxText: 0x0000,
  entry: 0x0000, entryText: 0xdf1b, entryPart: 0xffff, entryPartText: 0x20e4,
  pickArrow: 0x0000,
  barOnHi: 0x0000, barOffHi: 0x3a60, barOn: 0xc7e0, barOff: 0x8601,
  optHi: 0x0220, popupIcon: 0x0220,
  band: 0x9592, fieldFrame: 0xc7e0, field: 0x0000, stars: 0xdf1b, cursor: 0xffff,
  trackOuter: 0xffff, trackInner: 0x18c3, trackIn: 0x9dd5, thumbOuter: 0xffff, thumbInner: 0x18c3, thumbIn: 0xdfef,
  dial: 0xc7e0, dialCursor: 0xc7e0, dialXor: 0x0224 ^ 0xc7e0,
  menuTile: 'tfi/images/menu/00_mainmenu_focus_bg_02',
  grey: 0x9dd5, greyOn: 0x42c0, badgeBox: 0x18c3, badgeText: 0xffff,
  symCell: 0x4bec, symPanel: 0x644e, symCorner: 0x0a65, symDigit: 0x0224,
};

/** Display > Theme's rows, in order */
export const THEMES = [OCEAN, SKYLINE, EMERALD];

/** the theme in force: read at drawing time */
export const T: Palette = { ...OCEAN };
let current = 0;

export function setTheme(i: number) {
  current = THEMES[i] ? i : 0;
  Object.assign(T, THEMES[current]);
}

export function theme(): number {
  return current;
}

/** draw with another theme's palette (the Theme list's live preview), then the one in force again */
export function withTheme<R>(i: number, fn: () => R): R {
  const keep = { ...T };
  Object.assign(T, THEMES[i] ?? OCEAN);
  try {
    return fn();
  } finally {
    Object.assign(T, keep);
  }
}
