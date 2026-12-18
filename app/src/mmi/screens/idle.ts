import type { Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, outlined, text, width } from '../../gfx/text';
import { wall } from '../../system/clock';
import { phone, type Screen } from '../phone';
import { C, softKeys, statusBar } from '../ui';
import type { Key } from '../keys';
import { network } from '../../model/network';
import { settings } from '../../apps/settings/store';

export const WALLPAPER = 'tfi/customer/images/idle/idle_011';
/** Display > Wallpaper's pictures: Wallpaper 1 and 2 (forms-wallpaper) */
export const WALLPAPERS = [WALLPAPER, 'tfi/customer/images/idle/idle_021'];

/**
 * The wallpaper in force (the idle screen and the large clock). Random (Display > Wallpaper's
 * third choice) moves to the next picture each time the idle screen is drawn again after another
 * screen (the menu, an unlock) and when the keypad locks itself as the panel sleeps, not on the
 * idle screen's own repaints nor when `*` locks it; the large clock shows the picture in force.
 * The count starts at power-on and its first step gives Wallpaper 2, whichever was in force
 * before (scratch probe rnd1 from Wallpaper 1: 2, 1, then 1 locked by `*`, 2 unlocked, 2, 1;
 * refs/hle/settings-wallpaper-idle from Wallpaper 2: 2, then 1 locked by sleeping, 2 unlocked, 2
 * locked by `*`). With two pictures, random or in turn cannot be told apart: in turn here (NOT
 * ESTABLISHED which).
 */
export const wallpaperView = { count: 0, fresh: true };
export function wallpaper(): string {
  return WALLPAPERS[settings.wallpaper < 2 ? settings.wallpaper : wallpaperView.count % 2];
}
/** Random's next picture (the idle screen drawn afresh, the keypad locking itself) */
export function nextWallpaper() {
  if (settings.wallpaper === 2) wallpaperView.count++;
}


/** what wave 2A's notification cards draw over the idle screen (apps/idle/cards.ts): `card` draws
 *  the card shown, with or without its soft keys, and answers whether there was one */
export const idleHooks: { card?: (g: Gfx, keys: boolean) => boolean; lag?: () => number } = {};
/** day and month names in the firmware's table (Sun..Sat, Jan...Dec) */
export const DAY = [394, 425, 399, 404, 397, 381, 391];
export const MONTH = [383, 380, 423, 374, 386, 385, 384, 375, 392, 388, 387, 379];
const CLOCK = 'tfi/customer/images/widget/IdleTime/03_idle_clock_';
/** HH, MM and AM / PM ('' in the 24-hour form) as the phone shows the time: Time and date's
 *  Time format (apps/settings/store.ts `hours12`); 12-hour hours run 12, 1 .. 11, two digits */
export function clockText(d: Date): [string, string, string] {
  const h = d.getHours(), mm = String(d.getMinutes()).padStart(2, '0');
  if (!settings.hours12) return [String(h).padStart(2, '0'), mm, ''];
  return [String(h % 12 || 12).padStart(2, '0'), mm, h < 12 ? 'AM' : 'PM'];
}

/**
 * The idle screen (refs/hle/idle-*): the wallpaper; rows 13-40 dimmed to half (each 565 channel
 * shifted right once); the status bar; the date in regular 16 px at (4, 12) and (4, 24); the
 * time from the IdleTime digit images (10 x 17, the colon 5 x 17, one column apart) ending at
 * x 124, y 18; the network's name in bold 12 px, white on a black outline, centred at y 97 (with
 * no SIM, "Insert SIM" there instead, the same way); soft keys white on a black outline.
 */
export class Idle implements Screen {
  /** 44.2 ms from the key that returns to it (Back, End); with a notification card 13.3 ms more
   *  (refs/hle/idle-card-sms back) */
  get lag() {
    const l = 44.2 + (idleHooks.lag?.() ?? 0);
    return { enter: l, update: l };
  }
  /** digits typed here open the dialler: they sound as DTMF (refs/hle/sound-keys), asked for
   *  4 ms after the key (E1200_TRACE_POST: MEL's request; the left soft key 2, End 1) */
  dtmf = true;
  toneLag = (k: Key) => (k.length === 1 || k === 'star' || k === 'hash' ? 3 : k === 'lsk' ? 1 : 0);
  constructor(public onKey: (k: Key, how: 'down' | 'up' | 'long') => void) {}

  enter() {
    wallpaperView.fresh = true;
  }

  resume() {
    wallpaperView.fresh = true;
  }

  paint(g: Gfx) {
    const now = wall();
    if (wallpaperView.fresh) nextWallpaper();
    wallpaperView.fresh = false;
    g.blit(img(wallpaper()), 0, 0, true);
    g.darken(0, 13, 128, 28);
    statusBar(g);
    text(g, Font.F16, `${str(DAY[now.getDay()])} ${now.getDate()}`, 4, 12, C.white);
    text(g, Font.F16, str(MONTH[now.getMonth()]), 4, 24, C.white);
    const [hh, mm, ampm] = clockText(now);
    let x = 124;
    for (const ch of [...`${hh}:${mm}`].reverse()) {
      const im = img(CLOCK + (ch === ':' ? 'num_colon' : 'num_0' + ch));
      x -= im.w;
      g.blit(im, x, 18);
      x -= 1;
    }
    // the 12-hour form: the AM / PM image (14 x 6) two columns before the hours, on the digits'
    // bottom row (refs/hle/idle-12h, settings-timedate-formats/02-idle-12: at (59, 29) before
    // "10:08")
    if (ampm) g.blit(img(CLOCK + ampm.toLowerCase()), x - 15, 29);
    // the Offline profile: "Offline mode" (string 389) in the network's place
    // (refs/hle/settings-profiles-activate2/04-idle-offline)
    const net = !phone.sim ? str(526) : network.offline ? str(389) : phone.coverage && phone.registered ? '001 01' : '';
    if (net) outlined(g, Font.F12B, net, (128 - width(Font.F12B, net)) >> 1, 97, C.white, C.black);
    if (!idleHooks.card?.(g, !phone.locked)) softKeys(g, sstr(34), sstr(43), C.white, C.black);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    this.onKey(k, how);
  }
}
