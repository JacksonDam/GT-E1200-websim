import type { TextEditor } from '../../text/editor';
import { gsm } from '../../mmi/screens/fields';
import { MESSAGE_MAX_GSM, MESSAGE_MAX_UCS2 } from '../../model/stores';
import { msgSettings } from './store';

/**
 * The message body's characters, by Sending options > Character support (refs/hle/msg-*
 * multitap-*, pu-* probes):
 *
 * - GSM alphabet (the default): multi-tap offers only characters GSM 7-bit has, the same lists
 *   in every writing language and different in each case (below: msg-multitap-keys,
 *   msg-pl-multitap-keys and msg-multitap-lower, every press read back against the font); 918
 *   characters (six parts of 153).
 * - Unicode: the language's own lists (1E's), every character one of 402 (six parts of 67).
 * - Auto: the language's lists, 918 GSM characters until one the GSM alphabet has not ("ł":
 *   918 to 400 with "Ał"), 402 again from then; deleting it brings 918 back (pu-auto).
 *
 * The characters GSM 7-bit has: model/network.ts's alphabet (its extension costs two).
 */
const LOWER: Record<string, string[]> = {
  '2': ['a', 'b', 'c', 'ä', 'à', 'å', 'æ', 'ç', 'Γ', '2'],
  '3': ['d', 'e', 'f', 'è', 'é', 'Φ', '3'],
  '4': ['g', 'h', 'i', 'ì', 'Ψ', '4'],
  '5': ['j', 'k', 'l', 'Λ', '5'],
  '6': ['m', 'n', 'o', 'ñ', 'ö', 'ò', 'ø', '6'],
  '7': ['p', 'q', 'r', 's', 'ß', 'Σ', 'Ξ', '7'],
  '8': ['t', 'u', 'v', 'ü', 'ù', '8'],
  '9': ['w', 'x', 'y', 'z', 'Ω', '9'],
};
const UPPER: Record<string, string[]> = {
  '2': ['A', 'B', 'C', 'Ä', 'Å', 'Æ', 'Ç', 'Γ', '2'],
  '3': ['D', 'E', 'F', 'É', 'Δ', 'Φ', '3'],
  '4': ['G', 'H', 'I', 'Θ', 'Ψ', '4'],
  '5': ['J', 'K', 'L', 'Λ', '5'],
  '6': ['M', 'N', 'O', 'Ñ', 'Ö', 'Ø', '6'],
  '7': ['P', 'Q', 'R', 'S', 'Π', 'Σ', 'Ξ', '7'],
  '8': ['T', 'U', 'V', 'Ü', '8'],
  '9': ['W', 'X', 'Y', 'Z', 'Ω', '9'],
};
/** key 1's punctuation, the same in both cases (msg-multitap-keys k1) */
const ONE = ['.', ',', '?', '!', '1', '@', "'", '"', '-', '(', ')', '/', ':', '_', ';'];

const GSM7 = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüàç';
const GSM7_EXT = '\f^{}\\[~]|€';

export function isGsm(ch: string): boolean {
  return GSM7.includes(ch) || GSM7_EXT.includes(ch);
}

/** "ç" is not in the GSM default alphabet (it has "Ç"): the firmware writes it with a national
 *  language single shift table, which costs a 3-octet header in every part (six parts of 149:
 *  894) and two septets for the letter (msg-pl-multitap-keys/08-k2-08: "ç" alone leaves 892).
 *  One capture: the shift's other letters and the part sizes with it are NOT ESTABLISHED. */
const SHIFTED = new Set(['ç']);
const MAX_SHIFT = 894;
const gsmShift = (ch: string) => (SHIFTED.has(ch) ? 2 : gsm(ch));

/** Set up a message body's editor for the Character support in force. */
export function applyCharset(ed: TextEditor) {
  const cs = msgSettings.charSupport;
  ed.keyList = cs === 0 ? (key, upper) => (key === '1' ? ONE : (upper ? UPPER : LOWER)[key]) : null;
  const recount = () => {
    const ucs2 = cs === 1 || (cs === 2 && ed.chars.some((c) => !isGsm(c) && !SHIFTED.has(c)));
    const shift = !ucs2 && ed.chars.some((c) => SHIFTED.has(c));
    ed.max = ucs2 ? MESSAGE_MAX_UCS2 : shift ? MAX_SHIFT : MESSAGE_MAX_GSM;
    ed.measure = ucs2 ? () => 1 : gsmShift;
  };
  recount();
  const changed = ed.changed;
  ed.changed = () => {
    recount();
    changed();
  };
}
