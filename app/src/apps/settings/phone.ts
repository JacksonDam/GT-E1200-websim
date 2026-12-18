import { str, sstr } from '../../gfx/res';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { BoxField, FormScreen } from '../../mmi/screens/form';
import { RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { PAGE, TextViewer } from '../../mmi/screens/viewer';
import { settings } from './store';
import { entry } from '../entry';

/**
 * Settings > Phone's Shortcuts and Caller information (wave 2J; refs/hle/settings-phone-*).
 */

// ---------------------------------------------------------------- Shortcuts

/** what a direction key on the idle screen can open, in the list's order (settings-phone-
 *  shortcuts: 15 rows, Profiles the 7th) */
export const SHORTCUT_TARGETS: Array<[string, number]> = [['none', 95], ['create-message', 170], ['inbox', 79],
  ['messages', 106], ['voicemail', 506], ['wallpaper', 516], ['profiles', 902], ['contacts', 358], ['calendar', 298],
  ['settings', 92], ['alarms', 29], ['calculator', 291], ['convertor', 446], ['security', 90], ['call-log', 328]];
/** the form's rows: Up, Down, Left, Right */
const DIRS = ['up', 'down', 'left', 'right'];
const DIR_LABELS = [919, 853, 876, 906];

/** What each target opens: the entry points of apps/entry.ts where there is one (the idle
 *  screen's own defaults among them), else what an app registered here (Settings' own below and in
 *  settings.ts; the others in their apps). A target with neither opens nothing. */
const openers = new Map<string, () => void>();
export function registerShortcut(id: string, open: () => void) {
  openers.set(id, open);
}
const ENTRIES: Record<string, () => void> = {
  profiles: () => entry.profiles?.(true),
  calendar: () => entry.calendar?.(),
  'create-message': () => entry.createMessage?.(),
  messages: () => entry.messages?.(),
  contacts: () => entry.contactList?.(),
};

/** The idle screen's direction key `k` (wave 2A's apps/idle/idle.ts calls it when the key acts:
 *  up and down on their release, left and right on their press): opens its shortcut, at once
 *  (Profiles framed 12.5 ms after up's release, its own opening time: settings-phone-shortcuts
 *  up, 132.5 ms after the press). False when the key has none (None, or an app not built yet). */
export function openShortcut(k: string): boolean {
  const d = DIRS.indexOf(k);
  if (d < 0) return false;
  const id = settings.shortcuts[d];
  const open = openers.get(id) ?? ENTRIES[id];
  if (!open) return false;
  open();
  return true;
}

/**
 * Phone > Shortcuts: a form of four value boxes, Up, Down, Left, Right (Change / Back); Change
 * opens the radio list "Shortcuts" of the 15 targets, on the one chosen; its Save marks the row
 * (+7.8 ms) and the form is back at +492.2 (settings-phone-shortcuts frames: list +11.3, save).
 * The form opens 17.1 ms after the digit's frame (its default).
 */
export function shortcutsForm() {
  const name = (id: string) => str(SHORTCUT_TARGETS.find(([t]) => t === id)?.[1] ?? 95);
  const fields = DIRS.map((_, d) => new BoxField(str(DIR_LABELS[d]), () => name(settings.shortcuts[d]), () => {
    const k = Math.max(0, SHORTCUT_TARGETS.findIndex(([t]) => t === settings.shortcuts[d]));
    const r: RadioList = new RadioList(str(504), SHORTCUT_TARGETS.map(([, t]) => str(t)), k, (i) => {
      r.chosen = i;
      phone.invalidate(7.8);
      after(7.8, () => {
        phone.flush();
        settings.shortcuts = settings.shortcuts.map((v, j) => (j === d ? SHORTCUT_TARGETS[i][0] : v));
        after(492.2 - 7.8 - 17.1, () => phone.pop(r));
      });
    }, { lag: { enter: 11.3, update: 6.5 } });
    phone.push(r);
  }));
  phone.push(new FormScreen(str(504), fields, { keys: [sstr(41), sstr(1)] }));
}

// ---------------------------------------------------------------- Caller information

/**
 * Phone > Caller information: a radio list Show / Hide, Options / Cancel, opening on the row not
 * chosen (refs/hle/settings-phone-caller/01-caller); Options: Save (the highlighted row; the Phone
 * list frames 472.8 ms after the 1), Help (a text page for the highlighted row: "...will be
 * displayed" or "...will not be displayed"; OK returns to the list). Kept in
 * `settings.callerInfo` for the call and message screens (2B, 2D).
 */
export function callerInformation() {
  const shown = settings.callerInfo;
  const r: RadioList = new RadioList(str(831), [str(915), str(867)], shown ? 0 : 1, () => {
    const o = new OptionsPopup([{ text: str(62) }, { text: str(153) }], ([i]) => {
      if (i === 0) {
        settings.callerInfo = r.sel === 0;
        // the 1's highlight at +7.6 (OptionsPopup), then the Phone list at +472.8
        after(472.8 - 7.6 - 10.8, () => {
          phone.pop(o);
          phone.pop(r);
        });
      } else phone.push(new TextViewer(str(153), [str(r.sel === 0 ? 828 : 829)], PAGE.help, () => phone.pop(o)));
    });
    phone.push(o);
  }, { keys: [sstr(5), sstr(2)], start: shown ? 1 : 0, lag: { enter: 9.1, update: 6.5 } });
  phone.push(r);
}
