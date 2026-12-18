import { str, sstr } from '../../gfx/res';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { CheckList } from '../../mmi/screens/list';
import { ICON, Popup, Question, Wait } from '../../mmi/screens/popup';
import { setTheme, withTheme } from '../../mmi/theme';
import { activity } from '../../mmi/system';
import { afterSaved, Chain, CHECK_MS, popupSound, withPassword } from './security';
import { restore, settings } from './store';
import { useProfile } from './profiles';

/**
 * Settings > Reset (wave 2K; refs/hle/settings-reset): a checkbox list (All, Profiles, Display,
 * Time and date, Phone; Reset / tick / Cancel). Reset with none ticked: "Nothing selected"
 * (lists-check/09-nothing); else "Reset settings?" (No: the list again, +11.6 ms); Yes: the phone
 * password over the question's remains (right key Back), or a new one ("New password saved"),
 * then "Please wait" (+123.8 after the password, or 3019.6 ms after "New password saved"), "Reset"
 * 1534 ms later with the settings at a fresh phone's (the popup is drawn in the restored theme),
 * and Settings 2018.8 ms after that.
 *
 * What each row restores (store.ts `restore`): Profiles the profile in force (Normal) and every
 * profile's sounds; Display the wallpaper, theme, brightness, backlight time and power saving;
 * Time and date the two formats (not the clock); Phone the language (Automatic, which keeps the
 * one in force), shortcuts, keypad auto-lock, caller information and keypad light. Security and
 * Applications are not reset (they are not in the list).
 */
const GROUPS: Array<Array<keyof typeof settings>> = [
  ['profile', 'profiles'],
  ['wallpaper', 'theme', 'brightness', 'backlight', 'powerSaving'],
  ['hours12', 'dateYMD'],
  ['language', 'shortcuts', 'autoLock', 'callerInfo', 'keypadLight', 'keypadLightFrom', 'keypadLightTo'],
];

/** "Please wait" to "Reset" (1531.8 and 1537.4 in settings-reset reset, all) */
const WAIT_MS = 1534;
/** "Reset" to Settings, from its frame */
const SHOWN_MS = 2018.8;

function apply(t: boolean[]) {
  GROUPS.forEach((keys, i) => {
    if (!t[0] && !t[i + 1]) return;
    restore(keys);
    if (i === 0) useProfile(0);
    if (i === 1) activity();   // the light at the brightness restored
  });
}

/** the list is kept for the session (its highlight stays), its ticks cleared when it opens
 *  (settings-reset/09-again) */
let list: CheckList | null = null;

export function reset() {
  if (list) {
    list.ticked.fill(false);
    return phone.push(list);
  }
  const c: CheckList = list = new CheckList(str(684), [0, 902, 934, 382, 88].map(str), [], sstr(46), (ticked) => {
    if (!ticked.some(Boolean)) {
      phone.push(new Popup(ICON.alert, [str(6)]));
      return popupSound(ICON.alert);
    }
    const q: Question = new Question([str(1024)], () => {
      // the prompts and popups that follow are drawn over the question's remains (05-yes)
      phone.push(q);
      const ch = new Chain();
      ch.emptyKey = sstr(1);
      withPassword(ch, (created) => {
        after(created ? afterSaved(3019.6) : CHECK_MS, () => {
          if (!ch.alive()) return;
          const w = new Wait([str(127)]);
          ch.push(w);
          after(WAIT_MS, () => {
            if (!ch.alive()) return;
            apply(ticked);
            // "Reset" is drawn in the restored theme over the old theme's remains (the firmware
            // does not repaint below it: settings-reset reset frames); the rest follows it
            const done = new Popup(ICON.info, [str(361)], SHOWN_MS + 12.4 - 10.8, () => {
              setTheme(settings.theme);
              ch.end();
              phone.pop(q);
              phone.pop(c);
            });
            const paint = done.paint.bind(done);
            done.paint = (g) => withTheme(settings.theme, () => paint(g));
            phone.push(done);
            popupSound(ICON.info, true);
          });
        });
      }, 13.8);
    }, () => undefined);
    phone.push(q);
  }, true);
  phone.push(c);
}
