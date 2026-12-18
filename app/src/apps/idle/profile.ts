import { str } from '../../gfx/res';
import { after, time } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { ICON, Popup, POPUP_MS } from '../../mmi/screens/popup';
import type { Dialler } from '../../mmi/screens/dialler';
import { settings } from '../settings/store';
import { sound } from '../../sound';
import { useProfile } from '../settings/profiles';

/** the sound module's profile ids in the Profiles list's order (apps/settings PROFILES) */
export const PROFILE_IDS = ['normal', 'silent', 'driving', 'meeting', 'outdoor', 'offline', 'my1', 'my2'];
/** the profiles' names in the text table (Profiles' rows) */
const NAMES = [866, 896, 893, 894, 895, 430, 888, 889];
const SILENT = 1;

/** the profile in force before `#` held switched Silent on (Normal on a fresh phone) */
let before = 0;

/**
 * `#` held on the idle screen (refs/hle/idle-long hash, hash2; sound-profiles): Silent on, or
 * back to the profile before it. The profile changes at the long press: the dialler (holding the
 * "#") is drawn again with the new status-bar icon 5.8 ms later (10.4 going back), then the popup
 * "Silent profile on" 168.3 ms after the long press, with Silent's 517-ms buzz from 156 ms; going
 * back, "Normal profile on" ("XXX profile on" with the profile's name) 38.4 ms after it, with the
 * Normal profile's sound (KEY_LAG - 116 from the long press). The popups last as others; the idle
 * screen comes when they close (2053.9 and 2050.1 ms after their frames).
 */
export function toggleSilent(d: Dialler) {
  const on = settings.profile !== SILENT;
  if (on) before = settings.profile;
  const next = on ? SILENT : before === SILENT ? 0 : before;
  setProfile(next);
  // only the status bar is drawn again (refs/hle/idle-silent on: a window over the icon); the
  // dialler's cursor stops as it was
  phone.invalidate(on ? 5.8 : 10.4);
  d.stopBlink();
  const popupAt = on ? 168.3 : 38.4;
  const line = on ? str(596) : str(1043).replace('XXX', str(NAMES[next]));
  after(popupAt - POPUP_FRAME, () => {
    const p = new Popup(ICON.info, [line], POPUP_MS + POPUP_EXTRA, () => phone.home());
    p.lag = { enter: POPUP_FRAME, update: POPUP_FRAME };
    phone.push(p);
  });
  if (on) sound.vibrate(517, { start: time() + 156 });
  else sound.play('normal', { lag: -116 });
}
/** the popups frame as others do, 12.4 ms after they are raised; they last 3 ms longer than the
 *  usual 2018 (the idle screen 2053.9 / 2050.1 ms after the popup's frame, where 2018 + 44.2 -
 *  12.4 = 2049.8) */
const POPUP_FRAME = 12.4, POPUP_EXTRA = 2;

/** The profile in force: the setting, the sound's profile (the profile's own settings, as Settings
 *  > Profiles edits them), the status bar's icon, Offline's radio: 2J's useProfile. */
export function setProfile(i: number) {
  useProfile(i);
}
