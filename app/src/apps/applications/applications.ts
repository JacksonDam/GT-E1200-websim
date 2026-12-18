import { str } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { ListScreen } from '../../mmi/screens/list';
import { Torch } from './torch';
import { entry } from '../entry';
import { registerShortcut } from '../settings/phone';
import { Calculator } from './calculator';
import { convertorList } from './convertor';
import { Stopwatch } from './stopwatch';
import { TimerScreen } from './timer';

/**
 * Applications (main menu 7, refs/hle/apps-*): Calculator (291), Convertor
 * (446), Timer (1097), Stopwatch (1044), Torch light (505). The list is kept for the session, so
 * it reopens where it was left (apps-torch/06-back: on Torch light after Back).
 */
let list: ListScreen | null = null;

export function applications(): ListScreen {
  // opening 14.7 ms after the menu's digit frame, a move 6.7 ms (apps-list open, move)
  list ??= new ListScreen(str(373), [291, 446, 1097, 1044, 505].map(str), (i) => {
    if (i === 0) phone.push(new Calculator());
    else if (i === 1) phone.push(convertorList());
    else if (i === 2) phone.push(new TimerScreen());
    else if (i === 3) phone.push(new Stopwatch());
    else if (i === 4) phone.push(new Torch());
  }, { lag: { enter: 14.7, update: 6.7 } });
  return list;
}

/** up held on the idle screen: the Torch light, on ("Light on" 6.3-9.5 ms after the
 *  long press, the light at step 12 at once) */
entry.torch = () => {
  const t = new Torch();
  t.on = true;
  phone.push(t);
};

// Settings > Phone > Shortcuts: an idle direction key can open the Calculator or the Convertor
// (wave 2J's targets; NOT ESTABLISHED: their opening times from the idle screen)
registerShortcut('calculator', () => phone.push(new Calculator()));
registerShortcut('convertor', () => phone.push(convertorList()));
