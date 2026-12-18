import type { Gfx } from '../../gfx/fb';
import { img, str } from '../../gfx/res';
import { Font, outlined, width } from '../../gfx/text';
import { wall } from '../../system/clock';
import type { Screen } from '../phone';
import { C, statusBar } from '../ui';
import { clockText, DAY, wallpaper } from './idle';
import { settings } from '../../apps/settings/store';
import type { Key } from '../keys';

/** the counts: missed calls not looked at, unread messages (wave 2A's apps/idle/cards.ts sets it;
 *  refs/hle/idle-card-locked: "[1]" "[1]") */
export let lockCounts: () => [number, number] = () => [0, 0];
export function setLockCounts(f: () => [number, number]) {
  lockCounts = f;
}

const NUM = 'tfi/customer/images/LargeClock/num';      // 25 x 410: digits 0-9, 41 rows each
const ICONS = 'tfi/customer/images/LargeClock/icon';   // 15 x 30: missed calls, then messages

/**
 * The large clock: what a key shows while the screen sleeps, and the keypad lock's screen
 * (refs/hle/light/03-wake, keylock/02-locked). The wallpaper, the status bar, HH and MM from the
 * LargeClock digits at y 31 (x 9, 34 and 70, 95), the colon as two 5 x 6 white blocks with a
 * black edge (drawn: no image has them), the date DD/MM/YYYY(Day) in regular 16 px outlined,
 * centred at y 78, then the missed-call and message icons with their counts "[0]" in regular
 * 12 px outlined, at y 95.
 */
export class LockClock implements Screen {
  /** one of the locked keypad's screens (system.ts removeLock) */
  isLock = true;
  /** 72.6 ms: estimated from the keypad lock popup's end */
  lag = { enter: 72.6, update: 72.6 };
  constructor(public onKey: (k: Key, how: 'down' | 'up' | 'long') => void) {}

  paint(g: Gfx) {
    const now = wall();
    g.blit(img(wallpaper()), 0, 0, true);
    statusBar(g);
    const num = img(NUM);
    const [hh, mm, ampm] = clockText(now);
    const digits = hh + mm;
    // the 12-hour form: AM / PM in regular 16 px, outlined, ending at x 117 (refs/hle/idle-12h,
    // settings-timedate-formats/03-lockclock-12: "AM" at (101, 15))
    if (ampm) outlined(g, Font.F16, ampm, 117 - width(Font.F16, ampm), 15, C.white, C.black);
    [9, 34, 70, 95].forEach((x, i) => g.blitPart(num, 0, +digits[i] * 41, 25, 41, x, 31));
    for (const y of [37, 58]) {
      g.fill(61, y, 7, 8, C.black);
      g.fill(62, y + 1, 5, 6, C.white);
    }
    // the date in Date format's order: DD/MM/YYYY or YYYY/MM/DD (06-lockclock-ymd)
    const dd = String(now.getDate()).padStart(2, '0'), mo = String(now.getMonth() + 1).padStart(2, '0');
    const d = `${settings.dateYMD ? `${now.getFullYear()}/${mo}/${dd}` : `${dd}/${mo}/${now.getFullYear()}`}(${str(DAY[now.getDay()])})`;
    outlined(g, Font.F16, d, (128 - width(Font.F16, d)) >> 1, 78, C.white, C.black);
    const icons = img(ICONS);
    g.blitPart(icons, 0, 0, 15, 15, 26, 95);
    const [missed, unread] = lockCounts();
    outlined(g, Font.F12, `[${missed}]`, 45, 95, C.white, C.black);
    g.blitPart(icons, 0, 15, 15, 15, 72, 95);
    outlined(g, Font.F12, `[${unread}]`, 91, 95, C.white, C.black);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    this.onKey(k, how);
  }
}
