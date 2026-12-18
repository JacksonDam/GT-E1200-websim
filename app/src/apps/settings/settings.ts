import { currentLang, str, sstr, setLang } from '../../gfx/res';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { ListScreen, RadioList } from '../../mmi/screens/list';
import { markSaved, menu, relabel, saved } from './menus';
import { OptionsPopup } from '../../mmi/screens/options';
import { PAGE, TextViewer } from '../../mmi/screens/viewer';
import { settings } from './store';
import { sim } from '../../model';
import { setTheme, withTheme } from '../../mmi/theme';
import type { Gfx } from '../../gfx/fb';
import { brightness, keypadLight, timeAndDate, wallpaper } from './forms';
import { security } from './security';
import { applications } from './calls';
import { networkSelection } from './network';
import { memoryMenu } from './memory';
import { reset } from './reset';
import { profilesList } from './profiles';
import { callerInformation, shortcutsForm, registerShortcut } from './phone';

/**
 * Settings (main menu 9), wired as far as wave 1's shared screens reach: the lists and their
 * radio and checkbox screens, the options popups, Help pages and questions. Rows whose screens
 * belong to later waves open nothing yet. Lists are kept, so each reopens where it was left
 * (refs/hle/lang-pl/03-settings, lists-digits/03-back).
 */

/**
 * Display > Theme (refs/hle/settings-theme-list): a radio list of Ocean, Skyline, Emerald drawn in
 * the theme under the cursor, which is also its title. It opens on the theme in force (+8.7 ms
 * after the digit's frame), a move frames at +10.0; Save marks the row (+6.2), then sets the
 * theme: Display frames in it 487.25 ms after the key for Skyline, 344.45 for Ocean (Emerald not
 * timed: Skyline's used).
 */
class ThemeList extends RadioList {
  constructor(names: string[], chosen: number, save: (i: number) => void) {
    super(names[chosen], names, chosen, save, { lag: { enter: 8.7, update: 10.0 } });
  }

  paint(g: Gfx) {
    this.title = this.items[this.sel];
    withTheme(this.sel, () => super.paint(g));
  }
}

function themeList() {
  const r: ThemeList = new ThemeList([892, 918, 936].map(str), settings.theme, (i) =>
    markSaved(r, i, i === 0 ? 344.45 : 487.25, () => {
      settings.theme = i;
      setTheme(i);
    }));
  phone.push(r);
}

function display() {
  const backlight = () => {
    // Save: the row marked at +6.5, Display at +486.4 (settings-backlight-30, -600 save); the
    // light then dims after the new time (mmi/system.ts dimAfter)
    const r: RadioList = new RadioList(str(818), [284, 799, 794, 393, 14].map(str), settings.backlight, (i) => {
      settings.backlight = i;
      markSaved(r, i, 486.4);
    });
    phone.push(r);
  };
  // Power saving mode: Options / Back, opens on the row not chosen; Options: Save, Help
  // (scratch probe p_saves: ps-300); Save returns to Display
  const powerSaving = () => {
    const r = new RadioList(str(899), [str(46), str(45)], settings.powerSaving ? 0 : 1, () => {
      const o = new OptionsPopup([{ text: str(62) }, { text: str(153) }], ([i]) => {
        if (i === 0) {
          // written in 661.9 ms: Display frames 680.3 ms after the 1 (lists-options save)
          settings.powerSaving = r.sel === 0;
          after(661.9, () => {
            phone.pop(o);
            phone.pop(r);
          });
        } else phone.push(new TextViewer(str(153), [str(981)], PAGE.help, () => phone.pop(o)));   // OK: back to the list (lists-options/12)
      });
      phone.push(o);
    }, { keys: [sstr(5), sstr(1)], start: settings.powerSaving ? 1 : 0 });
    phone.push(r);
  };
  phone.push(menu('display', 934, [516, 396, 875, 818, 899], [wallpaper, themeList, brightness, backlight, powerSaving]));
}

function phoneMenu() {
  // the language names are not in the text tables (tools/fw/strings.py): as the list shows them
  // Save: the lists below in the new language 386.1 ms after the key (Polski), 345.9 when the
  // language stays (Automatic: it keeps the language in force; settings-phone-caller/11-automatic
  // is still Polish)
  const language = () => {
    // Automatic takes the SIM's language; with no SIM the list marks the language in force and
    // opens on it (refs/hle-pl/idle-nosim and probe nosim: "English" marked on a fresh phone;
    // saving Automatic there answers "Insert SIM card", NOT BUILT)
    const chosen = settings.language || (sim.present ? 0 : currentLang() === 'pl' ? 2 : 1);
    const r = new RadioList(str(605), [str(812), 'English', 'Polski'], chosen, (i) => {
      const was = currentLang();
      settings.language = i;
      if (i) setLang(i === 2 ? 'pl' : 'en');
      const now = currentLang();
      relabel();
      saved(r, (now !== was ? 386.1 : 345.9) - 10.8);
    });
    phone.push(r);
  };
  // two choices: opens on the one not chosen (lists-radio/08-autolock)
  const autoLock = () => {
    const r = new RadioList(str(814), [str(46), str(45)], settings.autoLock ? 0 : 1, (i) => {
      settings.autoLock = i === 0;
      saved(r, 477.4 - 10.8);
    }, { start: settings.autoLock ? 1 : 0 });
    phone.push(r);
  };
  phone.push(menu('phone', 88, [605, 504, 814, 831, 873], [language, shortcutsForm, autoLock, callerInformation, keypadLight]));
}

registerShortcut('security', () => phone.push(security()));



/** The Settings list (main menu 9). Reset is string 684 (Polish "Ust.fabryczne"; 361's English
 *  text is the same, its Polish "Wyzeruj": refs/hle-pl/menu-list-scroll/05-row9). */
export function settingsList(): ListScreen {
  return menu('settings', 92, [902, 934, 382, 88, 90, 373, 82, 879, 684],
    [profilesList, display, timeAndDate, phoneMenu, () => phone.push(security()), applications, networkSelection, memoryMenu, reset]);
}
registerShortcut('wallpaper', wallpaper);
registerShortcut('settings', () => phone.push(settingsList()));
