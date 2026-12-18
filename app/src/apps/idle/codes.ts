import { str } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { ICON, Popup } from '../../mmi/screens/popup';
import type { Dialler } from '../../mmi/screens/dialler';
import { after } from '../../system/clock';

/**
 * Codes typed in the dialler (refs/hle/idle-codes). The firmware's table of them is at cla
 * 0x20F7DE (27-byte rows: an id, a flag, the code); typed whole, a code acts as its last
 * character goes in. Built: the ones that answer with a plain information popup. Their text is
 * not in the text tables: it is printf'd by the firmware (cla 0x18AC10 "H/W Version", 0x18AC44
 * "Dev. Version %s %s CSC:%s"...), so it is drawn as the captures show it, with the values
 * e1200-hle's phone gives (its IMEI 001200 00 000001 /3).
 *
 * The popups have no soft keys and do not time out; any key closes them and the dialler with
 * them (the idle screen). They make no sound: the last key's tone plays.
 *
 * Not built: the factory screens the other codes open (*#0206*8378# Test Mode,
 * *#0*# the test jig, *#0228# battery, *#0842# vibrator, *#0283# loopback, *#7465625# locks,
 * *#3282*727336# data screen, *#22766# auto answer, ...), the scrolling version popup
 * (*#4986*2650468#), and the codes with effects (*#253855# "Done", *#278255*3282# "Saved",
 * *#9998*378378# "FSTest : On", *2767*8451# and *2767*25276# "Reset", *2767*3855# the full
 * reset).
 */
const POPUPS: Record<string, () => string[]> = {
  '*#06#': () => [str(227), '001200 00 000001', '/3'],
  '*#1111#': () => ['S/W Version', 'E1200.001'],
  // a leading space on the lines the captures show two columns right of centre
  '*#1234#': () => [' Dev. Version', 'E1200XPLD1', 'CSC:E1200OXPLD1'],
  '*#2222#': () => [' H/W Version', ' REV1.1'],
  '*#03#': () => ['UniqueNum', '0000000000000000'],
  // "Version" is string 87 (Polish "Wersja": refs/hle-pl/idle-codes/09-version); the others stay
  // English in Polish
  '*#737425#': () => [str(87), '00000000000'],
};

/** the code's last character is drawn first, then the popup 14.7 ms after its key
 *  (refs/hle/idle-codes imei: 3.5 and 14.7) */
const POPUP_AT = 14.7;

/** A code's popup: no soft keys, no timeout; any key goes home. */
class CodePopup extends Popup {
  constructor(lines: string[], lag: number) {
    super(ICON.info, lines, 0);
    this.lag = { enter: lag, update: lag };
  }

  key(_k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down') phone.home();
  }
}

/** after every character the dialler takes: true when the text is a code and it acted */
export function code(d: Dialler): boolean {
  const lines = POPUPS[d.digits]?.();
  if (!lines) return false;
  const drawn = d.lag.update;
  after(drawn, () => {
    phone.flush();
    if (phone.top === d) phone.push(new CodePopup(lines, POPUP_AT - drawn));
  });
  // no sound of its own: the last key's tone plays (refs/hle/idle-sound imei)
  return true;
}
