import type { Image565 } from './fb';

/**
 * The firmware's own resources, decoded by tools/fw/*.py into plain scripts that index.html loads
 * before the app: window.E1200_IMAGES (images.py), E1200_FONTS (fonts.py), E1200_STRINGS
 * (strings.py).
 */
declare global {
  interface Window {
    E1200_IMAGES: Record<string, [number, number, string]>;
    E1200_STRINGS: { en: string[]; pl: string[]; en_short: string[]; pl_short: string[] };
    E1200_FONTS: {
      tables: Record<string, { rows: number; glyphs: Record<string, number[]>; icons?: Record<string, number[]> }>;
      matrix: (string | 0)[][];
      default: string;
      logical: [number, number, number][];
    };
  }
}

const cache = new Map<string, Image565>();

/** An image by name: "cla/2cc016" (by address in the .cla) or "tfi/images/menu/00_mainmenu_bg"
 *  (by path in partition "a"); assets/img/index.json lists them. */
export function img(name: string): Image565 {
  let im = cache.get(name);
  if (im) return im;
  const e = window.E1200_IMAGES[name];
  if (!e) throw new Error('no image ' + name);
  const [w, h, b64] = e;
  const bin = atob(b64);
  const px = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) px[i] = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
  im = { w, h, px };
  cache.set(name, im);
  return im;
}

export type Lang = 'en' | 'pl';
let lang: Lang = 'en';

export function setLang(l: Lang) {
  lang = l;
}

/** the phone's language (Settings > Phone > Language) */
export function currentLang(): Lang {
  return lang;
}

/** A string of the firmware's main text table by index (tools/fw/strings.py grep TEXT). */
export function str(i: number): string {
  return window.E1200_STRINGS[lang][i];
}

/** A string of the short table (soft keys). */
export function sstr(i: number): string {
  return window.E1200_STRINGS[lang === 'en' ? 'en_short' : 'pl_short'][i];
}
