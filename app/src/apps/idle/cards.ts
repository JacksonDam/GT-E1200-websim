import { W, type Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { after, wall } from '../../system/clock';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, softKeys } from '../../mmi/ui';
import { MASK } from '../../mmi/chrome';
import { POPUP_KEY } from '../../mmi/screens/popup';
import { clockText, DAY, MONTH } from '../../mmi/screens/idle';
import { network, SMS_CARD_AFTER_ENVELOPE } from '../../model/network';
import { callEvents, callLogView } from '../calls/events';
import { stores, type Message } from '../../model/stores';
import { setLockCounts } from '../../mmi/screens/lockclock';
import { entry, guard, raw } from '../entry';
import { sound } from '../../sound';
import { activity, isWaking } from '../../mmi/system';

/**
 * The notification cards on the idle screen (refs/hle/idle-card-*): "N New
 * message(s)" and "N Missed call(s)", each with the time and the number of the latest. They
 * belong to the idle screen: an event while another screen is up adds its card there, and it
 * shows when the idle screen comes back (idle-card-sms: a message during the menu).
 *
 * Drawing (rows 33-127 over the idle screen): row 33 0x4B10, row 34 white, rows 35-50 a 0x010A
 * band with the cards' tabs, row 51 0x4B10, 52 white, 53 0x010A; then white with the C.popupLine
 * line at 112 and soft keys View / Exit in POPUP_KEY (none while the keypad is locked). Tab i
 * (newest first) is 24 px wide from x 16 + 24 i, its icon (15 x 15: messages 0x26AAE2, missed
 * calls 0x26A940) at (21 + 24 i, 36); the chosen one is a white box (x 18-37 of the slot, rows 36-
 * 53) with a white edge round a 0x010A one, open into the white below. With two cards, black
 * arrows at the band's ends. The lines in bold 16 px black at (5, 59), (5, 75), (5, 91): the count
 * and "New message(s)" / "Missed call(s)", "HH:MM Day DD Mon.", the number.
 *
 * Keys: View (or OK) opens the card's screen and drops the card (a missed call's count starts
 * again); Exit drops the card shown; left / right choose the other card; Call on a missed call
 * calls the number back (the card goes); digits open the dialler over it; End drops them all.
 */
export type CardKind = 'sms' | 'missed';
interface Card {
  kind: CardKind;
  /** the latest event's wall time (ms) and number */
  time: number;
  number: string;
  /** a saved contact's name, shown instead of the number (wave 3B: refs/hle/cross-msg-name,
   *  cross-ring-name) */
  name?: string;
  /** the message's store id (sms) */
  id?: string;
}

const ICONS: Record<CardKind, string> = { sms: 'cla/26aae2', missed: 'cla/26a940' };

class Cards {
  /** newest first */
  list: Card[] = [];
  sel = 0;
  /** missed calls not yet looked at (the lock screen's count and the card's) */
  missed = 0;

  get shown(): boolean {
    return this.list.length > 0;
  }

  count(c: Card): number {
    return c.kind === 'sms' ? stores.unread() : this.missed;
  }

  /** an event: its card goes first and is chosen */
  add(c: Card) {
    this.list = [c, ...this.list.filter((x) => x.kind !== c.kind)];
    this.sel = 0;
  }

  drop(kind?: CardKind) {
    this.list = kind ? this.list.filter((x) => x.kind !== kind) : [];
    this.sel = Math.min(this.sel, Math.max(0, this.list.length - 1));
  }

  paint(g: Gfx, keys: boolean) {
    const card = this.list[this.sel];
    if (!card) return;
    g.hline(0, 33, W, 0x4b10);
    g.hline(0, 34, W, C.white);
    g.fill(0, 35, W, 16, 0x010a);
    g.hline(0, 51, W, 0x4b10);
    g.hline(0, 52, W, C.white);
    g.hline(0, 53, W, 0x010a);
    g.fill(0, 54, W, 58, C.white);
    // the chosen tab: a white edge (x 16 and 39) round a 0x010A one round the white box, open
    // at the bottom into the card
    const x = 16 + 24 * this.sel;
    g.vline(x, 35, 18, C.white);
    g.vline(x + 23, 35, 18, C.white);
    g.hline(x, 52, 24, C.white);
    g.vline(x + 1, 36, 18, 0x010a);
    g.vline(x + 22, 36, 18, 0x010a);
    g.fill(x + 2, 36, 20, 18, C.white);
    this.list.forEach((c, i) => g.blit(img(ICONS[c.kind]), 21 + 24 * i, 36));
    if (this.list.length > 1) {
      blitMask(g, MASK.left, 2, 38, C.black);
      blitMask(g, MASK.right, 119, 38, C.black);
    }
    const n = this.count(card);
    const what = card.kind === 'sms' ? str(n === 1 ? 429 : 428) : str(n === 1 ? 366 : 365);
    const d = new Date(card.time);
    // "10:08", or in the 12-hour form "10:08AM" (refs/hle/idle-12h)
    const [hh, mm, ampm] = clockText(d);
    const hhmm = `${hh}:${mm}${ampm}`;
    text(g, Font.F16B, `${n} ${what}`, 5, 59, C.black);
    text(g, Font.F16B, `${hhmm} ${str(DAY[d.getDay()])} ${d.getDate()} ${str(MONTH[d.getMonth()])}`, 5, 75, C.black);
    text(g, Font.F16B, card.name ?? card.number, 5, 91, C.black);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    if (keys) softKeys(g, sstr(23), sstr(11), POPUP_KEY);
  }

  /** a key on the idle screen while a card shows: true when the card took it */
  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    const card = this.list[this.sel];
    if (!card) return false;
    if (how !== 'down') return k === 'up' || k === 'down';
    switch (k) {
      case 'lsk': case 'ok':
        // the privacy lock asks first, over the card, which goes when the screen opens (wave 2K:
        // refs/hle/settings-security-privacy-all/10-card-view)
        guard.check(card.kind === 'missed' ? 'calllog' : 'messages', () => {
          this.drop(card.kind);
          if (card.kind === 'missed') {
            this.missed = 0;
            raw.recentCalls?.(1);
          } else raw.readMessage?.(stores.unread() === 1 ? card.id : undefined);
          phone.invalidate();
        });
        return true;
      case 'rsk':
        this.drop(card.kind);
        phone.invalidate(EXIT_LAG);
        return true;
      case 'left': case 'right':
        if (this.list.length > 1) {
          this.sel = (this.sel + (k === 'right' ? 1 : this.list.length - 1)) % this.list.length;
          phone.invalidate(MOVE_LAG);
        }
        return true;
      case 'up': case 'down':
        return true;
      case 'call':
        if (card.kind !== 'missed') return false;
        this.drop('missed');
        this.missed = 0;
        entry.call?.(card.number);
        return true;
      case 'end':
        this.drop();
        phone.invalidate(EXIT_LAG);
        return true;
    }
    return false;
  }
}
/** Exit: the idle screen 30.0 ms after the key (refs/hle/idle-card-sms exit); another card */
const EXIT_LAG = 30.0, MOVE_LAG = 30.0;


export const cards = new Cards();
setLockCounts(() => [cards.missed, stores.unread()]);

/** Wire the cards to the network's events (once, at start). */
let wired = false;
export function wireCards() {
  if (wired) return;
  wired = true;
  network.on('sms', (id: string, envelope: boolean) => {
    const m = stores.messages().find((x) => x.id === id);
    const show = () => {
      // a saved sender by name (wave 3B, refs/hle/cross-msg-name card)
      const from = m?.number ?? '';
      cards.add({ kind: 'sms', time: m ? m.time : wall().getTime(), number: from, name: stores.lookup(from)?.name, id });
      if (phone.locked && phone.lcd === 'on') cardHooks.lockedCard?.();
      // a message lights the screen and starts its timers again, from dim too (refs/hle/
      // idle-card-sms: dim 10.0 s after the card)
      else if (phone.lcd === 'on' && !isWaking()) activity();
      phone.invalidate(phone.top?.backLag ?? 0);
    };
    messageTone(m);
    // the envelope is drawn first, the card 45.5 ms later; waking the panel, both in its first
    // frame (refs/hle/idle-card-locked)
    if (envelope && !isWaking()) after(SMS_CARD_AFTER_ENVELOPE, show);
    else show();
  });
  // the card as the call screens' "Call missed" or "Rejected" (2B) closes, with the idle screen
  // they return to (refs/hle/idle-card-missed: the idle screen with it 1206.6 ms after `hangup`)
  callEvents.on('seen', () => (cards.missed = 0));
  callEvents.on('missed', (c) => {
    // the Missed calls list open: no card, no count (wave 3B: refs/hle/cross-missed-list)
    if (callLogView.missedOpen()) return;
    cards.missed++;
    cards.add({ kind: 'missed', time: c.began, number: c.number, name: stores.lookup(c.number)?.name });
  });
}

/** A message's alert with its card: the profile's message tone (Normal: Message tone 1), or its
 *  vibration (refs/hle/idle-sound sms). NOT ESTABLISHED: the other alert types' cadences. */
function messageTone(m?: Message) {
  // in a call no message tone sounds, Alerts during calls On or Off (wave 3B: refs/hle/cross-alerts,
  // both recordings silent; On's alert would be the call's own audio path, which e1200-hle does
  // not carry: NOT ESTABLISHED)
  if (network.active()) return;
  // an alert of the message's own (3C: an SOS message's, apps/messages/sos.ts)
  const own = m && cardHooks.tone?.(m);
  if (own) return sound.play(own.id, { lag: MSG_TONE_LAG + own.lag });
  const p = sound.profile;
  // none while the game's own sound plays (wave 3A, refs/hle/int-sms-game: its title music goes
  // on). NOT ESTABLISHED: with the game's sound off
  if (sound.playing()?.startsWith('game')) return;
  if (p.messageAlert === 'mute' || !p.messageAlert) return;
  if (p.messageAlert.startsWith('vibration')) sound.vibrate(MSG_VIBRATE);
  // a screen that reads its rows again for the new message first asks later (`smsToneLag`)
  const work = (phone.top as { smsToneLag?: number } | undefined)?.smsToneLag ?? 0;
  if (p.messageTone && p.messageAlert !== 'vibration') sound.play(p.messageTone, { lag: MSG_TONE_LAG + work });
}
/** the tone's earliest block end 0.8 ms after the message's event: over Memo's editor and the
 *  Calendar the block 1.7-3.9 ms after it sounds, over Settings' list the one 17.8 ms after it
 *  (wave 3A, refs/hle/int-sms-memo, -list; -132.5 before, from the idle screen: idle-sound sms
 *  fits both); over the Inbox 7.3 ms later (msg-sound arrive: not the block 2.4 ms after it) */
const MSG_TONE_LAG = -139.8, MSG_VIBRATE = 1000;

/** the locked idle screen (no soft keys) an event wakes the phone to (apps/idle/idle.ts) */
export const cardHooks: { lockedCard?: () => void; tone?: (m: Message) => { id: string; lag: number } | null } = {};
