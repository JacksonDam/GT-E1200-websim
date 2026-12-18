import { str } from '../../gfx/res';
import { stores, type Box, type Message } from '../../model/stores';
import { after, cancel, time, wall } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import { machineOn } from '../../model/time';
import { DAY, MONTH } from '../../mmi/screens/idle';

/**
 * What the Messages screens share: the boxes' names and order, the messages of a box in the
 * order the lists show them, and how a message's other party and time are written.
 */

export const BOXES: Box[] = ['inbox', 'sentbox', 'outbox', 'drafts'];

/** the boxes' titles: Inbox 79, Sentbox 616, Outbox 615, Drafts 564 (refs/hle/msg-inbox: the
 *  tabs' titles; the Messages list uses the same strings) */
export const BOX_TITLE: Record<Box, number> = { inbox: 79, sentbox: 616, outbox: 615, drafts: 564 };

/** A box's messages as its list shows them: the newest first (refs/hle/msg-inbox/02-inbox:
 *  5550005, 5550004, 5550003 for messages received in that order the other way round). */
export function boxMessages(box: Box): Message[] {
  return stores.messages(box).sort((a, b) => b.time - a.time || order(b) - order(a));
}

/** ties (the same second): the later record first */
function order(m: Message): number {
  const [w, n] = m.id.split(':');
  return (w === 'phone' ? 1000 : 0) + +n;
}

/** the other party as the lists and the viewer's title show it: a contact's name, else the
 *  number; several recipients are ';'-separated in the store, the first is shown */
export function party(m: Message): string {
  const first = m.number.split(';')[0].trim();
  return stores.lookup(first)?.name ?? first;
}

const two = (n: number) => String(n).padStart(2, '0');

/** "15/06/2012" (the viewer's date: refs/hle/msg-receive/03-viewer) */
export function dateText(t: number): string {
  const d = new Date(t);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** "10:08:21" */
export function timeText(t: number, seconds = true): string {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}` + (seconds ? `:${two(d.getSeconds())}` : '');
}

/** "10:08 Fri 15 Jun." (the new message card: refs/hle/msg-receive/01-card) */
export function cardTime(t: number): string {
  const d = new Date(t);
  return `${timeText(t, false)} ${str(DAY[d.getDay()])} ${d.getDate()} ${str(MONTH[d.getMonth()])}`;
}

/** The time the phone writes on a message it stores itself (a sent copy, a draft, an unsent
 *  message): its MMI's clock, which reads the seconds once at start-up (2 s in: "10:08:02") and
 *  then only at each new minute ("10:09:00"): p27 probe, messages sent at 10:08:26.8 and
 *  10:09:07.9 show 10:08:02 and 10:09:00. (Two samples; the start-up read's moment is taken as
 *  2.0 s.) */
export function mmiTime(): number {
  const now = wall().getTime();
  // (the wall clock's whole ms lag the phone's time by up to 1 ms: rounded up, not to the
  // nearest, so a start-up on a whole second stays on it)
  const boot = Math.ceil(now - (time() - machineOn) - 1e-6) + 2000;
  const bootSec = boot - (((boot % 1000) + 1000) % 1000);
  const minute = now - (((now % 60000) + 60000) % 60000);
  return Math.max(bootSec, minute);
}

/** A number field's cursor: on at a change, off 510 ms later, then every 516.9 ms (the text
 *  editors' timing: mmi/screens/editor.ts), while its screen is on top */
export class Blink {
  on = true;
  private timer = 0;
  restart(screen: () => Screen, first = 510) {
    this.on = true;
    cancel(this.timer);
    const tick = (ms: number) => {
      this.timer = after(ms, () => {
        if (phone.top === screen()) {
          this.on = !this.on;
          phone.invalidate();
        }
        tick(516.9);
      });
    };
    tick(first);
  }

  stop() {
    cancel(this.timer);
  }
}
