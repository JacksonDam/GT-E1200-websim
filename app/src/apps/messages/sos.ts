import { W, type Gfx } from '../../gfx/fb';
import { str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, at, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, statusBar } from '../../mmi/ui';
import { theme } from '../../mmi/theme';
import { ICON, Popup } from '../../mmi/screens/popup';
import { stopLight, wakeAt } from '../../mmi/system';
import { lockedHooks } from '../../mmi/lockhooks';
import { lockedIdle } from '../../mmi/power';
import { statusHooks } from '../../mmi/status';
import { network } from '../../model/network';
import { machineOn, TICK } from '../../model/time';
import { sound } from '../../sound';
import { RING } from '../calls/draw';
import { msgSettings } from './store';
import { cardHooks } from '../idle/cards';
import type { Message } from '../../model/stores';

/**
 * SOS messages (wave 3C; refs/hle/msg-sos-notify, -off, -send; probes sos1-sos5 with
 * E1200_TRACE_NET): the notifications Sending options' Save sends to new recipients, the status
 * bar's SOS icon, and the SOS message itself, sent when the Call key is pressed four times while
 * the keypad is locked.
 *
 * The SOS message the phone sends is an ordinary SMS-SUBMIT with a user data header the firmware
 * adds: TP-UDHI set, the header 06 02 04 82 A6 82 A7 (an element 0x02, reserved in 23.040 9.2.3.24,
 * of 4 bytes): that is what marks it as an SOS message for a receiving phone. The notification
 * ("You are registered as an SOS message recipient.", 654) has no header. (The trace: probe sos4t.)
 */

/** the status bar's SOS icon at (78, 0): blue while SOS sending is on, red once an SOS message has
 *  been sent (refs/hle/msg-sos-notify/04-idle; msg-sos-send frames sos: cla/271d06). Which wins
 *  over the call, envelope and alarm icons is NOT ESTABLISHED (drawn after them here). */
export const SOS_ICON = 'cla/271da4', SOS_SENT_ICON = 'cla/271d06';

const state = {
  /** 'armed': on (the blue icon); 'sent': sent, the red icon blinking and every key but End doing
   *  nothing; End arms it again with the ordinary keypad lock (msg-sos-send/07-end, 08-nag) */
  phase: 'armed' as 'armed' | 'sent',
  shown: true,
  calls: 0,
  blink: 0,
};

statusHooks.sos = () => {
  if (!msgSettings.sosOn) return '';
  if (state.phase === 'armed') return SOS_ICON;
  return state.shown ? SOS_SENT_ICON : '';
};

// ---------------------------------------------------------------- sending

/**
 * Times (msg-sos-send and probe sos5; ms after the fourth Call press unless named): the vibrator
 * from +2 for 3010 (e1200-hle's log: 46.822-49.832, 48.682-?), the message on the network's grid
 * as any SMS (the model's sendSms), the icon red 84.0 ms after the network's answer (two runs:
 * +2275.9, +2298.9), the panel dark at +2765 (asleep by 10 ms polls at 2760-2770 in both). A key
 * then wakes it to the idle screen without soft keys (+160.0) with the icon, which is drawn again
 * at +184.7 (hidden for 1.5 ms before) and then hidden and shown in turn every 110 ticks (1015.4
 * ms: msg-sos-send frames wake, lsk, star: shown 56784.7, hidden 57805.1, shown 58815.3, hidden
 * 59830.5 for a key at 56600); other keys draw the screen again as it is. The first three
 * presses only draw the large clock again (+70.0: frames sos); no "Keypad is locked".
 */
const VIB_AT = 2, VIB_MS = 3010, RED_AFTER_ANSWER = 84.0, DARK_AT = 2765;
const BLINK = 110 * TICK, BLINK_DRAW = 1.5, CALL_REDRAW = 70.0;
/** each further repeat follows the last one's answer (3296 ms apart on the network: sos5; the
 *  gap after the answer is a GUESS) */
const REPEAT_GAP = 3296 - 1888.2 - 194.5;
/** Repeats' values: Once, 3 times (three messages to +48: probe sos5), 5 and 10 times (GUESS) */
const REPEATS = [1, 3, 5, 10];

function send() {
  const t4 = time();
  sound.vibrate(VIB_MS, { start: t4 + VIB_AT });
  const to = msgSettings.sosRecipients.filter(Boolean);
  const text = msgSettings.sosText ?? str(650);
  let n = 0;
  const one = () => {
    const r = to[n % to.length];
    n++;
    return network.sendSms(r, text, () => {
      if (n < to.length * REPEATS[msgSettings.sosRepeats - 1]) after(REPEAT_GAP, one);
    });
  };
  const answer = t4 + one();
  at(answer + RED_AFTER_ANSWER, () => {
    state.phase = 'sent';
    state.shown = true;
    if (phone.lcd === 'on') phone.invalidate(0);
  });
  at(t4 + DARK_AT, () => {
    stopLight();
    phone.setLight(null, 'asleep');
  });
  cancel(state.blink);
}

/** the icon's blink: shown at `first`, then hidden and shown in turn every 110 ticks (a step
 *  that falls in a key's redraw is drawn after it, 5 ms late in msg-sos-send lsk: not modelled) */
function blinkFrom(first: number) {
  cancel(state.blink);
  const tick = (t: number, show: boolean) => {
    state.blink = at(t, () => {
      if (state.phase !== 'sent') return;
      state.shown = show || !state.shown;
      if (phone.lcd === 'on') phone.invalidate(BLINK_DRAW);
      tick(t + BLINK, false);
    });
  };
  tick(first, true);
}

/**
 * The locked keypad's keys (mmi/system.ts lockedHooks): with SOS sending on, the Call key counts
 * (four presses send) and no "Keypad is locked" is shown for it; after sending, keys but End do
 * nothing but draw the screen again (23.1 / 22.4 ms after lsk / `*`: msg-sos-send lsk, star),
 * End (+2.3) ends that, the blue icon and the keypad lock as before (a key then: "Keypad is
 * locked", 13.1 ms). Whether the presses must come within a time of each other is NOT
 * ESTABLISHED (280 ms apart in the flows); another key starts the count again (a GUESS).
 */
lockedHooks.key = (k: Key, how: 'down' | 'up' | 'long') => {
  if (state.phase === 'sent') {
    if (how !== 'down') return true;
    if (k === 'end') {
      // armed again: the blue icon (msg-sos-send/07-end)
      state.phase = 'armed';
      state.shown = true;
      cancel(state.blink);
      ended = true;
      phone.invalidate(END_REDRAW);
    } else {
      // the screen drawn again as it is (msg-sos-send frames lsk: 57803.1, star: 58982.4)
      phone.invalidate(KEY_REDRAW);
    }
    return true;
  }
  if (ended && how === 'down') {
    // the first key after End: "Keypad is locked", the light dim 3040 ms after it and the panel
    // asleep 5010 ms after that (msg-sos-send nag's light timeline: 64860, 69870 for a key at
    // 61820), not the locked keypad's +3239 / +5077 (measured once; why NOT ESTABLISHED)
    ended = false;
    wakeAt(time(), 0, AFTER_END_DIM, AFTER_END_OFF);
  }
  if (!msgSettings.sosOn || !msgSettings.sosRecipients.some(Boolean)) return false;
  if (k !== 'call') {
    if (how === 'down') state.calls = 0;
    return false;
  }
  if (how !== 'down') return true;
  phone.invalidate(CALL_REDRAW);
  if (++state.calls === 4) {
    state.calls = 0;
    send();
  }
  return true;
};
const KEY_REDRAW = 22.8, END_REDRAW = 2.3, AFTER_END_DIM = 3040, AFTER_END_OFF = 8050;
let ended = false;

/** A key on the dark panel after sending: the idle screen without its soft keys, 160.0 ms after
 *  the key (msg-sos-send wake), lit as a key's wake (NOT ESTABLISHED: the light's times) */
lockedHooks.wake = (_k: Key) => {
  if (state.phase !== 'sent' || phone.lcd !== 'asleep') return false;
  const t = time();
  wakeAt(t + 112, 111);
  state.shown = true;
  at(t + WAKE_FRAME, () => {
    phone.home(lockedIdle);
    phone.invalidate(0);
  });
  blinkFrom(t + WAKE_BLINK - BLINK_DRAW);
  return true;
};
const WAKE_FRAME = 160.0, WAKE_BLINK = 184.7;

/** SOS sending switched off (or a new setting saved): armed again */
export function sosChanged() {
  state.phase = 'armed';
  state.shown = true;
  state.calls = 0;
  cancel(state.blink);
}

// ---------------------------------------------------------------- the notifications

/** the envelope the sending screen shows (as Messages' sending screen: compose.ts) and its ink
 *  by theme */
const ENVELOPE = 'cla/267b37';
const SENDING_INK = [0xffff, 0x045f, 0xffff];

/**
 * Sending options' Save with new recipients, "Send notifications to new recipients?" (686) Yes:
 * "You are registered as an SOS message recipient." (654) to them, on the sending screen
 * (Messages' look: the ring, the envelope, the number), "Message sent" (590), then the SOS
 * messages list (msg-sos-notify yes: the screen 22.3 ms after Yes, the ring a quarter every 34
 * ticks from +332.9, "Message sent" 2296.7 ms after Yes, 80.2 after the network's answer, the
 * list 2332.6 ms after it). Not kept in the Sentbox (05-sentbox). Several new recipients: one
 * message to all (NOT ESTABLISHED).
 */
export class SosSending implements Screen {
  lag = { enter: 22.3, update: 0 } as { enter: number; update: number; resume?: number };
  ring = 0;
  private timer = 0;
  private answerAt = Infinity;

  constructor(public to: string[], public done: () => void) {}

  enter() {
    const t0 = time();
    const turn = (t: number) => {
      this.timer = at(t, () => {
        this.ring = (this.ring + 1) & 3;
        phone.invalidate(0);
        turn(t + 34 * TICK);
      });
    };
    // the first turn on the kernel's tick 36 ticks after Yes (+332.9), turning until "Message
    // sent" (one at 36536.0, 80.7 ms before it: no quiet 200 ms as Messages' sending screen)
    turn(machineOn + Math.round((t0 + RING_FIRST - machineOn) / TICK) * TICK + RING_PHASE);
    const wait = network.sendSms(this.to.join(';'), str(654), () => {
      at(this.answerAt + SENT_AFTER_ANSWER - 12.4, () => {
        cancel(this.timer);
        const p = new Popup(ICON.info, [str(590)], SENT_MS + 12.4 - 10.8, () => {
          phone.pop(this);
          this.done();
        });
        phone.push(p);
      });
    });
    this.answerAt = t0 + wait;
  }

  leave() {
    cancel(this.timer);
  }

  paint(g: Gfx) {
    const ink = SENDING_INK[theme()] ?? C.white;
    g.fill(0, 0, W, 128, C.menuBg);
    statusBar(g);
    blitMask(g, RING[this.ring], 34, 15, ink);
    blitMask(g, ENVELOPE, 42, 21, ink);
    const s = this.to[0] ?? '';
    text(g, Font.F12B, s, (W - width(Font.F12B, s)) >> 1, 82, ink);
  }

  key(_k: Key, _how: 'down' | 'up' | 'long') {}
}
const RING_FIRST = 332.9, RING_PHASE = 0, SENT_AFTER_ANSWER = 80.2, SENT_MS = 2332.6;


// ---------------------------------------------------------------- receiving

/** the user data header the firmware writes on its SOS messages (probe sos4t: element 0x02, 4
 *  bytes 82 A6 82 A7) */
export const SOS_UDH = '020482A682A7';

/** a received message the phone takes for an SOS message */
export function isSos(m: Message): boolean {
  return m.udh === SOS_UDH;
}

/**
 * An SOS message received (msg-sos-receive, probe rcv3; e1200-hle's `smsudh` delivers it):
 * with Receiving options SOS (the default) the card is the usual "1 New message" but the alert is
 * the .cla's MIDI entry 0 (sounds.js 'sos', 3.53 s, captured by tools/fw/sounds.py capture-sos)
 * in place of the message tone: audible 1961.8 ms after the `smsudh` (Message tone 1 for the
 * same text plain: 2127.4; asked for about as the message tone is: the lag's 5 ms more lands on
 * the same L1 block, anything from -4 to +14 does); with Normal, the message tone as for any
 * message. The Inbox shows such a message as "[SOS message]" with the read envelope and
 * the viewer has its own page (the date and time on one line, "From: number", Options Call and
 * Delete: rcv3/02-view, 06-inbox): NOT BUILT.
 */
cardHooks.tone = (m: Message) => (isSos(m) && msgSettings.sosReceive === 0 ? { id: 'sos', lag: SOS_TONE_LAG } : null);
const SOS_TONE_LAG = 5;
