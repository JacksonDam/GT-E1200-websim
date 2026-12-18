import type { Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { C } from '../../mmi/ui';
import { CheckList, ListScreen, ROW_H, ROW_Y } from '../../mmi/screens/list';
import { ICON, Popup, POPUP_MS, Question, WAIT_ICONS, wrap } from '../../mmi/screens/popup';
import { stores } from '../../model/stores';
import { keep, menu } from './menus';
import { afterSaved, Chain, popupSound, withPassword } from './security';

/**
 * Settings > Memory (wave 2K; refs/hle/settings-memory-*): Clear phone memory and Memory status.
 */

/**
 * A memory's counts (Memory status > Phone, SIM): rows of a label in bold 16 px at x 2 and
 * "used/total" ending at x 126 (settings-memory-status/03-phone: "0/200" at x 91, 04-sim "0/0" at 105), the first
 * highlighted, Back only; up and down move the highlight (05-sim-down), which stays for the
 * session (07-sim-2).
 */
class CountList extends ListScreen {
  constructor(title: number, private readonly counts: () => Array<[number, string]>) {
    super(str(title), [], undefined, { keys: ['', sstr(1)], lag: { enter: 7.5, update: 6.2 } });
    this.rows = this.counts().map(([t]) => ({ text: str(t) }));
  }

  paintRows(g: Gfx) {
    this.counts().forEach(([t, n], i) => {
      const y = ROW_Y + ROW_H * i, on = i === this.sel, col = on ? C.hiText : C.text;
      if (on) g.fill(0, y, 128, ROW_H, C.hi);
      text(g, Font.F16B, str(t), 2, y + 1, col);
      text(g, Font.F16B, n, 126 - width(Font.F16B, n), y + 1, col);
    });
  }

  key(k: Parameters<ListScreen['key']>[0], how: Parameters<ListScreen['key']>[1]) {
    if (how === 'down' && (k === 'lsk' || k === 'ok' || (k.length === 1 && k >= '1' && k <= '9'))) return;
    super.key(k, how);
  }
}

const count = (u: { used: number; total: number }) => `${u.used}/${u.total}`;

/** Memory status: Phone (Contacts, Messages) and SIM (Contacts, FDN, Messages). The test SIM's
 *  FDN shows 0/0 (its service is off: Security lists no Fixed dialling mode with it). */
function memoryStatus() {
  const phoneCounts = () => [[358, count(stores.capacity('contacts', 'phone'))], [106, count(stores.capacity('messages', 'phone'))]] as Array<[number, string]>;
  const simCounts = () => [[358, count(stores.capacity('contacts', 'sim'))], [706, '0/0'],
    [106, count(stores.capacity('messages', 'sim'))]] as Array<[number, string]>;
  phone.push(menu('memorystatus', 80, [88, 559], [
    () => phone.push(keep('memory-phone', () => new CountList(88, phoneCounts))),
    () => phone.push(keep('memory-sim', () => new CountList(559, simCounts))),
  ]));
}

/**
 * Clear phone memory: All, Messages, Contacts (Clear / tick / Cancel; none ticked: "Nothing
 * selected"); the phone password (with none yet: a new one, "New password saved" and the question
 * 3022.5 ms after it), then "Clearing will erase all data. Continue?": No returns to the list, Yes
 * "Clearing..." (+5.1 ms), "Cleared" 1395.2 ms later, then the Memory list (settings-memory-clear).
 * It deletes the phone's messages and contacts; the SIM's stay. The phone password prompt's right
 * key reads Back here.
 */
function clearPhoneMemory() {
  // the soft key Clear: short 9 or 54, the same English (NOT ESTABLISHED which; 9 used)
  const l: CheckList = new CheckList(str(880), [0, 106, 358].map(str), [], sstr(9), (t) => {
    if (!t.some(Boolean)) {
      const p = new Popup(ICON.alert, [str(6)]);
      p.lag = { enter: 10.8, update: 10.8 };
      phone.push(p);
      return popupSound(ICON.alert);
    }
    const c = new Chain();
    c.emptyKey = sstr(1);
    // the question framed 3147.7 ms after OK (3022.5 after "New password saved"), or 126.2 after
    // the phone password (settings-memory-clear saved, again-q)
    withPassword(c, (created) => {
      after(created ? afterSaved(3022.5) + 12.4 - 10.7 : 126.2 - 10.7, () => {
        if (!c.alive()) return;
        c.end();
        // Yes: "Clearing..." over the question's remains (settings-memory-clear/10-yes), so the
        // question goes back under it
        const q: Question = new Question(wrap(str(966)), () => {
          phone.push(q);
          clear(l, q, t);
        });
        phone.push(q);
      });
    }, 20.0);
  }, true, { lag: { enter: 11.6, update: 7.7, resume: 12.4 } });
  phone.push(l);
}

/** "Clearing...": the hourglass does not turn in its 1.4 s (settings-memory-clear yes frames) */
function clear(l: CheckList, q: Question, t: boolean[]) {
  const w = new Popup(WAIT_ICONS[0], [str(965)], 0);
  w.lag = { enter: 5.1, update: 12.4 };
  phone.push(w);
  if (t[0] || t[1]) for (const m of stores.messages()) if (m.storage === 'phone') stores.deleteMessage(m.id);
  if (t[0] || t[2]) for (const k of stores.contacts('phone')) stores.deleteContact(k.id);
  after(5.1 - 12.4 + 1395.2, () => {
    const done = new Popup(ICON.info, [str(112)], POPUP_MS, () => {
      phone.pop(w);
      phone.pop(q);
      phone.pop(l);
    });
    phone.push(done);
    popupSound(ICON.info, true);
  });
}

export function memoryMenu() {
  phone.push(menu('memory', 879, [880, 80], [clearPhoneMemory, memoryStatus]));
}
