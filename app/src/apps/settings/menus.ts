import { str, sstr } from '../../gfx/res';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import { asRow, ListScreen, RadioList, type RowLike } from '../../mmi/screens/list';

/**
 * The Settings menus' shared plumbing (wave 2J's, moved here from settings.ts so Settings part
 * 2's modules can use it without importing settings.ts): lists kept for the session, relabelled
 * when the language changes, and the radio lists' Save.
 */

/** a list kept for the session under `key`, made on first use (lists reopen where they were
 *  left: refs/hle/lang-pl/03-settings, lists-digits/03-back) */
const kept = new Map<string, Screen>();
export function keep<T extends Screen>(key: string, make: () => T): T {
  let s = kept.get(key) as T | undefined;
  if (!s) kept.set(key, (s = make()));
  return s;
}

/** the kept lists' texts again in the language in force (Phone > Language's Save: refs/hle/
 *  settings-phone-caller/09-polski, the Phone list in Polish at once) */
const relabels: Array<() => void> = [];
export function relabel() {
  for (const fn of relabels) fn();
}
export function onRelabel(fn: () => void) {
  relabels.push(fn);
}

/** a numbered submenu titled `title` (a text-table index), its rows (indices, or rows as they
 *  are) opening `open[i]` (or nothing) */
export function menu(key: string, title: number, rows: Array<number | RowLike>, open: Array<(() => void) | null>) {
  const texts = () => rows.map((r) => asRow(typeof r === 'number' ? str(r) : r));
  return keep(key, () => {
    const l = new ListScreen(str(title), texts(), (i) => open[i]?.());
    relabels.push(() => {
      l.title = str(title);
      l.rows = texts();
      l.keys = [sstr(7), sstr(1)];
    });
    return l;
  });
}

/** Save in a radio list: back to the list it came from `ms` after the key (the setting being
 *  written; keypad auto-lock 477.4 ms to the Phone list's frame in a scratch probe) */
export function saved(list: Screen, ms: number) {
  after(ms, () => phone.pop(list));
}

/** Save in a radio list that marks the new row first (6.2-6.5 ms after the key), then frames the
 *  list below `total` ms after the key (Theme, Backlight time, Shortcuts, Keypad light: frames) */
export function markSaved(r: RadioList, i: number, total: number, then?: () => void) {
  r.chosen = i;
  phone.invalidate(6.2);
  after(6.2, () => {
    phone.flush();
    then?.();
    after(total - 6.2 - 10.8, () => phone.pop(r));
  });
}
