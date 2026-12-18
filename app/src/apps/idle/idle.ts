import { str } from '../../gfx/res';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { Popup, ICON, POPUP_MS, wrap } from '../../mmi/screens/popup';
import { Dialler, diallerHooks } from '../../mmi/screens/dialler';
import { MessageEditor } from '../../mmi/screens/fields';
import { sound } from '../../sound';
import { POPUP_LAG } from '../../sound/tones';
import { sim } from '../../model/sim';
import { after } from '../../system/clock';
import { stores } from '../../model/stores';
import { entry } from '../entry';
import { code } from './codes';
import { toggleSilent } from './profile';
import { openShortcut } from '../settings/phone';
import { cards, cardHooks, wireCards } from './cards';
import { idleHooks } from '../../mmi/screens/idle';
import { lockedIdle } from '../../mmi/power';
import { showLockScreen } from '../../mmi/system';

// the notification cards: drawn by the idle screen, woken to while locked
wireCards();
idleHooks.card = (g, keys) => {
  if (!cards.shown) return false;
  cards.paint(g, keys);
  return true;
};
idleHooks.lag = () => (cards.shown ? 13.3 : 0);
cardHooks.lockedCard = () => showLockScreen(lockedIdle);

/**
 * The idle screen's keys and the dialler's work (wave 2A; every time
 * from refs/hle/idle-keys, idle-long, idle-dial-*). Other apps' screens are opened through
 * apps/entry.ts.
 *
 * - Left soft key, OK: the main menu (system.ts). Left: Create message; right: Messages; Call:
 *   Recent contacts; right soft key: the Contact list; all on the key's press. Up: Profiles, down:
 *   the Calendar, on the key's release (held, they are the torch and the fake call). Without a
 *   SIM, left, right, Call and the right soft key answer "Insert SIM card".
 * - Digits, `*`, `#`: the dialler with that character. Held: `*` locks the keypad (system.ts),
 *   `#` switches the Silent profile on and off, `0` types "+", `1` calls the voice server, `2`-`9`
 *   speed-dial (with no favourites: "Entry is empty").
 */

/** up and down act on their release when not held (refs/hle/idle-keys: Profiles 12.5 ms after
 *  up's release, the Calendar 13.5 after down's); the long press is theirs otherwise */
let pending: Key | null = null;

export function idleKey(k: Key, how: 'down' | 'up' | 'long', menu: () => Screen) {
  // a notification card takes its keys first (cards.ts)
  if (cards.key(k, how)) return;
  if (k === 'up' || k === 'down') {
    if (how === 'down') pending = k;
    else if (how === 'up' && pending === k) {
      pending = null;
      // what Settings > Phone > Shortcuts gives the key (Profiles and the Calendar by default)
      openShortcut(k);
    } else if (how === 'long' && pending === k) {
      pending = null;
      // up held: the torch (refs/hle/idle-long: "Light on" 6.3 ms after the long press); down
      // held: the fake call when its hot key is on, else the Calendar as a press
      if (k === 'up') entry.torch?.();
      else if (!entry.fakeCall?.()) openShortcut(k);
    }
    return;
  }
  if (how !== 'down') return;
  const needsSim = k === 'left' || k === 'right' || k === 'call' || k === 'rsk';
  if (needsSim && !sim.present) {
    noSim();
    return;
  }
  switch (k) {
    case 'lsk': case 'ok': phone.push(menu()); break;
    // Settings > Phone > Shortcuts (Create message and Messages by default)
    case 'left': case 'right': openShortcut(k); break;
    case 'call': entry.recentCalls?.(0); break;
    case 'rsk': entry.contactList?.(); break;
    case 'star': case 'hash': case 'end': default:
      if (k === 'star' || k === 'hash' || k.length === 1) phone.push(new Dialler(k === 'star' ? '*' : k === 'hash' ? '#' : k));
  }
}

/** "Insert SIM card": the error popup and its sound in place of the key's tone
 *  (refs/hle/idle-nosim, sound-alerts) */
export function noSim() {
  const p = new Popup(ICON.alert, [str(422)], POPUP_MS);
  p.closeOnKey = true;   // any key closes it (wave 2K: refs/hle/settings-security-nosim, a probe)
  phone.push(p);
  sound.play('error', { lag: POPUP_LAG });
}

// ---------------------------------------------------------------- the dialler's hooks

/** A popup raised by a long press: framed `lag` ms after it (the long press itself is the event),
 *  then the idle screen when it closes (refs/hle/idle-long: "Entry is empty" 9.3 ms after the
 *  long press, the idle screen 2052.9 ms after the popup). */
function longPopup(icon: string, lines: string[], lag: number, done = () => phone.home()) {
  const p = new Popup(icon, lines, POPUP_MS, done);
  p.lag = { enter: lag, update: lag };
  phone.push(p);
  return p;
}

diallerHooks.long = (d, k) => {
  // only a key held on the idle screen (the dialler holds just that character)
  const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k;
  if (d.digits !== ch || phone.below(d) !== phone.stack[0]) return false;
  if (k === 'hash') {
    toggleSilent(d);
    return true;
  }
  if (k >= '1' && k <= '9' && k.length === 1) {
    if (k === '1') {
      // a voice server set: called at once (wave 3C, refs/hle/msg-voiceserver-idle again)
      if (entry.voiceCall?.()) return true;
      // the voice server: none set on a fresh SIM, "Voice server not entered" then its editor
      // (2D's: entry.voiceServer)
      longPopup(ICON.info, wrap(str(780)), VOICE_POPUP, () => {
        phone.home();
        entry.voiceServer?.();
      });
      sound.play('info', { lag: LONG_SOUND });
      return true;
    }
    if (entry.speedDial?.(+k)) return true;
    longPopup(ICON.alert, [str(764)], EMPTY_POPUP);
    sound.play('error', { lag: LONG_SOUND });
    return true;
  }
  return false;
};
/** "Entry is empty" 9.3 ms after the long press (refs/hle/idle-long two); "Voice server not
 *  entered" 12.8 ms */
const EMPTY_POPUP = 9.3, VOICE_POPUP = 12.8;
/** their sounds come by the quick path, as the keypad unlock's: KEY_LAG - 131 from the long
 *  press (refs/hle/idle-sound empty, voice: 26.3 ms after it) */
const LONG_SOUND = -131;

diallerHooks.typed = (d) => code(d);

diallerHooks.dial = (d) => {
  if (d.digits) entry.call?.(d.digits);
};

diallerHooks.option = (d, i, o) => {
  const number = d.digits;
  switch (i) {
    case 0:
      phone.pop(o);
      entry.call?.(number);
      break;
    case 1:
      // the options stay in the picture until the editor is drawn over them, then go (the
      // editor's Back returns to the dialler)
      if (entry.createMessage) entry.createMessage(number);
      after(42.1 - 20.0 + 0.1, () => {
        if (phone.top !== o) phone.pop(o);
      });
      break;
    case 2:
      if (entry.createContact) entry.createContact(number);
      break;
    case 3:
      // with no contacts: "Entry is empty" over the options, then the dialler (refs/hle/
      // idle-dial-options)
      if (stores.contacts().length && entry.updateContact) entry.updateContact(number);
      else {
        // framed 24.4 ms after the digit's frame (the contacts are looked at first), and gone
        // 2028 ms after it (the dialler 2011.3 ms after the popup's frame)
        const p = new Popup(ICON.alert, [str(764)], POPUP_MS + 10, () => phone.pop(o));
        p.lag = { enter: 24.4, update: 24.4 };
        phone.push(p);
        // its sound as an error popup's, when it is drawn (not recorded)
        sound.play('error', { lag: 24.4 });
      }
      break;
    case 4:
      phone.home();
      break;
  }
};

// ---------------------------------------------------------------- defaults for screens that exist

/** Create message (1E's editor; Messages is 2D's): from the dialler with the number in To and the
 *  body focused (refs/hle/idle-dial-options send) */
entry.createMessage ??= (to?: string) => {
  const m = new MessageEditor();
  phone.swallowHeld();
  if (!to) return phone.push(m);
  m.to.numbers.push(to);
  m.focusOn(1);
  // with a recipient it frames 42.1 ms after the digit's frame, not the editor's 20.0
  after(42.1 - 20.0, () => phone.push(m));
};
