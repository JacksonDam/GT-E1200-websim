import type { Lang } from '../gfx/res';
import { Core, Ldb, Udb } from './t9core';

/**
 * Predictive text: the firmware's T9 (Tegic T9 V07.00.01) over its own English and Polish
 * language databases (tools/fw/t9.py decodes them into assets/t9/t9.js; text/t9core.ts is the
 * core). One user database per language for the session, as the core keeps it outside the
 * editors (in RAM; whether the phone saves it is not established).
 */
const ldbs: Partial<Record<Lang, Ldb>> = {};
const udbs: Partial<Record<Lang, Udb>> = {};

function ldb(lang: Lang): Ldb | null {
  if (!window.E1200_T9) return null;
  return (ldbs[lang] ??= new Ldb(window.E1200_T9[lang]));
}

/** a core for a new word; shift: 1 the first letter upper, 2 caps lock, 0 none */
export function t9Core(lang: Lang, shift: number): Core | null {
  const l = ldb(lang);
  if (!l) return null;
  return new Core(l, (udbs[lang] ??= new Udb()), window.E1200_T9[lang], shift);
}

/** a word spelt with Add word: T9 offers it first for its keys from then on */
export function learn(lang: Lang, word: string) {
  t9Core(lang, 0)?.learnWord(word);
}
