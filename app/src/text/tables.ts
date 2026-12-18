import type { Lang } from '../gfx/res';

/**
 * The editor's character tables, as the genuine phone types them (e1200-hle captures; the flows
 * named beside each table show them). Multi-tap: each press of a key within the time-out moves
 * to the next character of the key's list, wrapping; the letters are lower case here and
 * upper-cased by the case mode. These are the MMI's own lists: they differ from the multi-tap
 * lists inside the T9 language databases (tools/fw/t9.py), which the phone does not use for
 * multi-tap.
 */
export const MULTITAP: Record<Lang, Record<string, string[]>> = {
  // text-multitap-en (every key pressed 16 times, a shot after each press)
  en: {
    '1': ['.', ',', '?', '!', '1', '@', "'", '"', '-', '(', ')', '/', ':', '_', ';'],
    '2': ['a', 'b', 'c', '2'],
    '3': ['d', 'e', 'f', '3'],
    '4': ['g', 'h', 'i', '4'],
    '5': ['j', 'k', 'l', '5'],
    '6': ['m', 'n', 'o', '6'],
    '7': ['p', 'q', 'r', 's', '7'],
    '8': ['t', 'u', 'v', '8'],
    '9': ['w', 'x', 'y', 'z', '9'],
    '0': [' ', '0', '\n'],
  },
  // text-pl-multitap-keys: Polish with the other Central European letters of the firmware's
  // list (key 1 and 0 as in English)
  pl: {
    '1': ['.', ',', '?', '!', '1', '@', "'", '"', '-', '(', ')', '/', ':', '_', ';'],
    '2': ['a', 'b', 'c', 'ą', 'ć', 'ä', 'á', 'č', '2'],
    '3': ['d', 'e', 'f', 'ę', 'ď', 'é', 'ě', '3'],
    '4': ['g', 'h', 'i', 'í', '4'],
    '5': ['j', 'k', 'l', 'ł', 'ĺ', 'ľ', '5'],
    '6': ['m', 'n', 'o', 'ń', 'ó', 'ö', 'ň', 'ô', '6'],
    '7': ['p', 'q', 'r', 's', 'ś', 'ř', 'ŕ', 'š', '7'],
    '8': ['t', 'u', 'v', 'ü', 'ť', 'ú', 'ů', '8'],
    '9': ['w', 'x', 'y', 'z', 'ź', 'ż', 'ý', 'ž', '9'],
    '0': [' ', '0', '\n'],
  },
};

/** Key 0 in T9 mode is the same space / 0 / new line list (text-t9-words: the space waits,
 *  inverted, for the time-out like a multi-tap character). */
export const KEY0 = [' ', '0', '\n'];

/** The symbol picker's pages, keys 1-9 row by row; `down` and `up` turn the page and wrap
 *  (text-symbols). The ninth symbol of the first page is a new line, drawn as an arrow. */
export const SYMBOLS: string[][] = [
  ['.', ',', '-', '!', '?', '@', '~', '_', '\n'],
  ['\\', '/', '&', '"', "'", ';', '^', '|', ':'],
  ['(', ')', '<', '{', '}', '>', '[', ']', '='],
  ['€', '$', '£', '§', '%', '¥', '*', '+', '#'],
  ['¿', '¡', '¤', '¢', '«', '»', '®', '©', '°'],
];

/** Characters that end a sentence: after one of them and a space, Abc applies again
 *  (text-case: "a. " turns abc into Abc). */
export const SENTENCE_END = new Set(['.', '!', '?']);
