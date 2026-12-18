import { str, sstr } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { CheckList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question } from '../../mmi/screens/popup';
import { msgSettings } from './store';

/**
 * Recent recipients (574; Messages > Settings > Text messages > Block number > Options > Add >
 * Recent recipients; wave 3C: refs/hle/msg-recent): the numbers messages were sent to, as a
 * checkbox list with All (Options / the tick / Back), 21.2 ms after the submenu's move frame; OK
 * ticks (6.0). Options: Add (the ticked numbers into the Block number list, which is drawn 12.4
 * ms after the digit), Delete (with nothing ticked "Nothing selected" (6), 11.5 ms after the
 * options' move, the list again 2022.4 ms after it; with all ticked "Delete all?" (117), Yes:
 * "Deleted" 5.0 ms after it, then the Block number list 721.2 ms after that).
 *
 * NOT ESTABLISHED: how many numbers it keeps (10 used), Add with nothing ticked (as Delete), Delete
 * with some ticked ("Delete?"), where Add puts more than one number (the empty slots from the
 * highlighted one: one number seen, into the highlighted slot).
 */

/** a message sent: its recipients go to the top of the list */
export function noteRecent(to: string[]) {
  let l = msgSettings.recent.slice();
  for (const n of to.slice().reverse()) l = [n, ...l.filter((x) => x !== n)];
  msgSettings.recent = l.slice(0, RECENT_MAX);
}
const RECENT_MAX = 10;

export function recentRecipients(add: (numbers: string[]) => void) {
  const nums = msgSettings.recent.slice();
  const l: CheckList = new CheckList(str(574), [str(0), ...nums], [], sstr(5), (t) => {
    const ticked = nums.filter((_, i) => t[i + 1]);
    const p: OptionsPopup = new OptionsPopup([{ text: str(98) }, { text: str(99) }], (path) => {
      const nothing = () => {
        const n = new Popup(ICON.alert, [str(6)], 11.5 + NOTHING_MS - l.lag.resume!, () => phone.pop(p));
        n.lag = { enter: 11.5, update: 11.5 };
        phone.push(n);
      };
      if (!ticked.length) return nothing();
      if (path[0] === 0) {
        phone.pop(p);
        phone.pop(l);
        add(ticked);
        phone.invalidate(12.4);
        return;
      }
      const all = ticked.length === nums.length;
      const q: Question = new Question([str(all ? 117 : 4)], () => {
        phone.pop(q);
        msgSettings.recent = msgSettings.recent.filter((x) => !ticked.includes(x));
        const d = new Popup(ICON.info, [str(116)], 5.0 + DELETED_MS - 10.8, () => {
          phone.pop(p);
          phone.pop(l);
          if (msgSettings.recent.length) recentRecipients(add);
        });
        d.lag = { enter: 5.0, update: 5.0 };
        phone.push(d);
      }, () => phone.pop(q));
      phone.push(q);
    });
    phone.push(p);
  }, true, { lag: { enter: 21.2, update: 6.0, resume: 17.5 } });
  l.keys = [sstr(5), sstr(1)];
  phone.push(l);
}
/** "Nothing selected" 2022.4 ms, "Deleted" 721.2 ms from their frames (msg-recent delete, yes) */
const NOTHING_MS = 2022.4, DELETED_MS = 721.2;
