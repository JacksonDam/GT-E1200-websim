import { W, type Gfx } from '../../gfx/fb';
import { currentLang, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, at, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, statusBar } from '../../mmi/ui';
import { theme } from '../../mmi/theme';
import { MessageEditor } from '../../mmi/screens/fields';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { ICON, Popup, Question, Wait, wrap } from '../../mmi/screens/popup';
import { useProfile } from '../settings/profiles';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { inputMethods, languages } from '../../mmi/screens/writing';
import { AddWordPopup } from '../../mmi/screens/addword';
import { stores, type Message } from '../../model/stores';
import { network, smsParts } from '../../model/network';
import { activity } from '../../mmi/system';
import { machineOn } from '../../model/time';
import { entry } from '../entry';
import { msgSettings } from './store';
import { shownAs } from '../caller';
import { mmiTime } from './common';
import { applyCharset } from './charset';
import { shortPopup } from './actions';
import { templatePicker } from './templates';
import { noteRecent } from './recent';
import { ContactList } from '../contacts/list';
import { sendingOptions } from './settings';
import { RecipientList } from './recipients';

/**
 * Writing and sending a message: 1E's multi-field editor (mmi/screens/fields.ts: To and the
 * body) with the Messages app's keys around it (refs/hle/msg-editor-opts, msg-send, msg-drafts,
 * p25 probe):
 *
 * - Options depend on the field and on what is filled (p25):
 *   To: Add recipients >, Send (when To holds a number), Recipient list, Save in Drafts (when
 *   anything is filled), Sending options, Exit.
 *   The body, To empty: Add recipients >, Add symbol, Add text >, Writing options >, Save in
 *   Drafts (when filled), Sending options, Exit; To filled: Send, Add symbol, Add text >, Add
 *   recipients >, Writing options >, Save in Drafts, Sending options, Exit.
 * - OK on the body sends; with no recipient, and OK on To, it opens Add recipients' one row
 *   (Contact list) as a popup (msg-editor-opts/01-to-ok, 06-body-ok-empty).
 * - End with text asks Exit without saving / Save in Drafts (msg-drafts/01-end, 14.0 ms after
 *   the key); with none (a recipient alone too: msg-reply/03-reply-end), it goes home.
 */

const opt = (i: number, sub?: number[]): Option => (sub ? { text: str(i), sub: sub.map((j) => ({ text: str(j) })) } : { text: str(i) });

export class Composer extends MessageEditor {
  /** the draft this editor opened from (Save in Drafts replaces it) */
  draft: string | null = null;

  constructor(o: { to?: string[]; text?: string; body?: boolean; draft?: string } = {}) {
    super();
    // a recipient handed over by another screen (Contacts, the call log, Reply) shows as the saved
    // contact's name (wave 3B, refs/hle/cross-contacts-msg; Reply's NOT ESTABLISHED)
    for (const n of o.to ?? []) this.to.add(n, stores.lookup(n)?.name);
    if (o.text) {
      const ed = this.ed;
      ed.chars = [...o.text];
      ed.cursor = ed.chars.length;
    }
    this.draft = o.draft ?? null;
    if (o.body) this.sel = 1;
    applyCharset(this.ed);
    // opening: 20.0 ms empty (1E), 25.7 with a forwarded text of 22 characters (msg-reply frames
    // forward, after the options' frame), 53.0 with a recipient and the body focused (frames
    // reply: after Reply's digit on its own highlighted row, which opens at once)
    const enter = o.body && o.to?.length ? 53.0 : o.text ? 25.7 : 20.0;
    const base = Object.getOwnPropertyDescriptor(this, 'lag')!.get!;
    Object.defineProperty(this, 'lag', { get: () => ({ ...base(), enter }) });
  }

  /** the key that opened it (Reply's digit, Send message's) does not type into it when it is
   *  let go (phone.swallowHeld; msg-reply/01-reply: no "1") */
  enter() {
    phone.swallowHeld();
    super.enter();
    // the first blink about 510 ms after the opening frame (msg-reply frames: 507.2 for a
    // reply, 512.4 for a forward)
    this.body.input.startBlink(this.lag.enter + 510 - this.lag.update);
  }

  get numbers(): string[] {
    return [...this.to.numbers, ...(this.to.number ? [this.to.number] : [])];
  }

  get filled(): boolean {
    return this.numbers.length > 0 || !this.ed.empty;
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'lsk' || k === 'ok' || k === 'end')) {
      const onBody = this.sel === 1;
      if (k === 'lsk') {
        if (onBody && this.ed.spell) phone.push(new AddWordPopup(this, (w) => this.ed.addWord(w)));
        else this.options();
      } else if (k === 'ok') {
        if (onBody && this.numbers.length) this.send();
        else this.addRecipients(true);
      } else if (k === 'end') {
        // it asks only when the message has text (msg-reply/03-reply-end: a reply with its
        // recipient and no text goes home; 07-forward-end, msg-drafts/01-end ask)
        if (!this.ed.empty) this.exitPopup();
        else phone.home();
      }
      return;
    }
    super.key(k, how);
  }

  // ---- the options

  options() {
    const onBody = this.sel === 1, hasTo = this.numbers.length > 0;
    type Item = [Option, () => void];
    const add: Item = [opt(572, [660]), () => undefined];
    const items: Item[] = [];
    const draft: Item = [opt(584), () => this.saveDraft(false)];
    const sendOpts: Item = [opt(563), () => this.openSendingOptions()];
    const exit: Item = [opt(283), () => this.exit()];
    const send: Item = [opt(9), () => this.send(true)];
    if (!onBody) {
      items.push(add);
      if (hasTo) items.push(send);
      items.push([opt(567), () => phone.push(new RecipientList(this))]);
      if (this.filled) items.push(draft);
      items.push(sendOpts, exit);
    } else {
      const sym: Item = [opt(576), () => phone.push(new SymbolPicker(this))];
      const addText: Item = [opt(577, [582, 575]), () => undefined];
      const writing: Item = [opt(317, [579, 588]), () => undefined];
      if (hasTo) items.push(send, sym, addText, add, writing);
      else items.push(add, sym, addText, writing);
      if (this.filled) items.push(draft);
      items.push(sendOpts, exit);
    }
    const p: OptionsPopup = new OptionsPopup(items.map((i) => i[0]), (path) => {
      const it = items[path[0]];
      if (it === add) return this.pickContact();
      if (it[0].sub) {
        // Add text: Template, Namecard; Writing options: Input method, Writing language
        if (it[0].text === str(577)) {
          if (path[1] === 0) phone.push(templatePicker(this));
          else this.namecard();
          return;
        }
        phone.pop(p);
        phone.push(path[1] === 0 ? inputMethods(this) : languages(this));
        return;
      }
      // the popup goes before what it opens (msg-recipients/13-back, 16-sendopts-back: Back
      // returns to the editor)
      phone.pop(p);
      it[1]();
    });
    phone.push(p);
  }

  openSendingOptions() {
    phone.push(sendingOptions());
  }

  /** Add text > Namecard (wave 3C: refs/hle/msg-addtext namecard): the Contact list (2E's, with
   *  its search), 28.1 ms after the submenu's move; OK puts the contact's name and its number into
   *  the text at the cursor, each followed by a space ("Anna 5550011 ": 13 characters, the counter
   *  899 after 912: 07-namecard-ok). With no contacts "Entry is empty", as Add recipients'. */
  namecard() {
    if (!stores.contacts().length) return this.pickContact();
    const under = phone.top instanceof OptionsPopup ? phone.top : null;
    if (under) phone.pop(under);
    // (the editor 157.0 ms after OK, its blink 503.9 later: msg-addtext nameok)
    const l: ContactList = new ContactList({
      ok: (_l, c) => after(157.0 - this.lag.resume!, () => {
        backTo(this);
        const n = c.numbers[0]?.number ?? '';
        for (const ch of `${c.name} ${n} `) this.ed.put(ch, false);
        this.restartBlink();
        this.body.input.startBlink(502.7);
      }),
    });
    phone.push(l);
  }

  /** OK with no recipient, or on To: Add recipients' one row as a popup */
  addRecipients(_fromOk: boolean) {
    const p: OptionsPopup = new OptionsPopup([opt(660)], () => this.pickContact());
    // 132.4 ms after OK (msg-editor-opts frames to-ok: the contacts are read first)
    p.lag = { enter: 132.4, update: p.lag.update };
    phone.push(p);
  }

  /** Contact list: the Contacts app's picker (apps/entry.ts pickContact); with no contacts "Entry is empty"
   *  (764; msg-editor-opts/08-body-opts) */
  pickContact() {
    if (stores.contacts().length && !entry.pickContact) {
      // NOT DONE: Contacts (2E) has no picker that hands a number back yet; its list opens
      entry.contactList?.();
      return;
    }
    if (!stores.contacts().length || !entry.pickContact) {
      // over the popup that asked (msg-editor-opts/02-empty: the editor dimmed twice), which
      // goes with it
      const under = phone.top instanceof OptionsPopup ? phone.top : null;
      phone.push(new Popup(ICON.alert, [str(764)], undefined, () => {
        if (under) phone.pop(under);
      }));
      return;
    }
    entry.pickContact((n, name) => {
      backTo(this);
      this.to.blur();
      this.to.add(n, name);
      this.restartBlink();
      phone.invalidate();
    });
  }

  // ---- leaving

  /** back from a popup the body shows the case chosen again (as BodyField.focus) */
  resume() {
    // the word being written is finished when a popup over it closes (msg-drafts/03-end-back:
    // "Hi" no longer inverted after Back; still inverted under the popup: 01-end)
    this.ed.commit();
    super.resume();
    // after a call the case goes on as the text left it (wave 3A, refs/hle/int-call-compose:
    // "He", then "k")
    if (this.sel === 1 && !this.ed.num && !this.interrupted) this.ed.kase = this.ed.mode;
    this.interrupted = false;
  }

  /** a call covered it (calls.ts): its Reject is a popup here (wave 3A, int-call-compose) */
  private interrupted = false;
  rejectPopup = true;
  coveredBy(by: Screen) {
    this.interrupted = !!by.interrupts;
  }

  exitPopup() {
    const p: OptionsPopup = new OptionsPopup([opt(406), opt(584)], (path) => {
      if (path[0] === 0) phone.home();
      else this.saveDraft(true);
    });
    p.lag = { enter: 14.0, update: p.lag.update };
    phone.push(p);
  }

  /** Options > Exit: as End (NOT ESTABLISHED: whether it asks the same with text) */
  exit() {
    if (this.filled) this.exitPopup();
    else phone.pop(this);
  }

  /** "Saving" (289), the hourglass, "Saved" (69) for about 0.7 s, then the idle screen
   *  (msg-drafts frames save: "Saved" 1018.2 ms after the wait's frame, the idle screen 751.5
   *  ms after it; "Saving" 183.1 ms after the key). From the options NOT ESTABLISHED: drawn
   *  the same. */
  saveDraft(_fromEnd: boolean) {
    // "Saving" 183.1 ms after the key (msg-drafts frames save)
    after(183.1 - 11.0, () => this.saving());
  }

  private saving() {
    const w = new Wait([str(289)]);
    w.lag = { enter: 11.0, update: 0 };
    phone.push(w);
    after(11.0 + 1018.2 - 12.4, () => {
      const m: Omit<Message, 'id' | 'storage'> = { box: 'drafts', status: 'draft', number: this.numbers.join(';'), text: this.ed.text, time: mmiTime() };
      if (this.draft) stores.deleteMessage(this.draft);
      this.draft = stores.addMessage('phone', m);
      shortPopup(ICON.info, [str(69)], () => {
        phone.home();
      }, 751.4 - 44.2 + 12.4);
    });
  }

  // ---- sending

  send(fromOptions = false) {
    const to = this.numbers;
    if (!to.length) return this.addRecipients(false);
    if (network.offline) return this.offline();
    // a letter still waiting (multi-tap, T9's 0) is taken and the editor drawn again 66.2 ms
    // after OK, the sending screen 160.3 ms after it (wave 3C: refs/hle/msg-long-send send; with
    // a T9 word being written, no such frame and the sending screen at 155.5: msg-send)
    if (this.ed.pending) {
      this.ed.commit();
      this.restartBlink();
      phone.invalidate(66.2);
      const s = new SendingScreen(this, to, this.ed.text);
      // (pushed just after the editor's frame, so that frame is drawn)
      s.lag = { ...s.lag, enter: 160.3 - 66.3 };
      after(66.3, () => phone.push(s));
      return;
    }
    const s = new SendingScreen(this, to, this.ed.text);
    // from the Options' Send (the word already taken as the popup closed) the screen comes 24.6 ms
    // after the key (wave 3B: refs/hle/cross-contacts-msg send)
    // and its whole timeline (the ring's first turn, the network's exchange) is that much earlier
    // too, as if OK had been pressed 130.9 ms before (the turn 306.8 ms after the screen's frame
    // either way; "Message sent" 237.3 ms sooner, one 51-multiframe more than the shift)
    if (fromOptions && network.registered) {
      s.lag = { ...s.lag, enter: 24.6 };
      s.keyAt -= 155.5 - 24.6;
    }
    phone.push(s);
  }

  /** In the Offline profile: "Deactivate Offline profile to send messages" (1152) with the
   *  tick, Deactivate / Cancel, 146.0 ms after OK (msg-offline). Deactivate: the editor again
   *  and the radio on, in the Normal profile (GUESS: the profile it goes back to and whether a
   *  "Please wait" shows were not seen; the editor is back within 600 ms); Cancel: the editor. */
  private offline() {
    const q = new Question(wrap(str(1152)), () => useProfile(0), () => undefined, () => phone.home(), ICON.done);
    q.keys = [sstr(57), sstr(2)];
    q.lag = { enter: 146.0, update: 146.0 };
    phone.push(q);
  }
}

function backTo(s: Screen) {
  while (phone.stack.length > 1 && phone.top !== s) phone.pop();
}

/** The ring's four pictures (the charging screen's: 60 x 60 masks, tinted white at (34, 15)) and
 *  the sending envelope (mask 267b37, 44 x 44, at (42, 21)): msg-send/02-sending, exact. */
const RING = ['cla/26bab2', 'cla/26bdee', 'cla/26c110', 'cla/26c446'];
const ENVELOPE = 'cla/267b37';
const TICK = 120 / 13;
const SENDING_INK = [0xffff, 0x045f, 0xffff];

/**
 * Sending (refs/hle/msg-send, msg-send-fail; probes ps0-ps4): the status bar over navy, the
 * ring turning round the sending envelope, the recipient in bold 12 px white centred at y 82.
 * It frames 155.5 ms after OK (153.4 with no service); the ring starts at its first picture
 * and turns a quarter every 34 kernel ticks, the first turn on the 50th tick after the key's
 * (rounded; five sends, every turn on its tick). The network's answer (model/network.ts
 * sendSms) brings "Message sent" (590) for about 0.7 s, then the screen the editor was opened
 * from; no service, "Error" (115) with Retry / Cancel at once.
 */
export class SendingScreen implements Screen {
  lag = { enter: 155.5, update: 0 } as { enter: number; update: number; resume?: number };
  ring = 0;
  private timer = 0;
  /** the key the send's timeline counts from (the ring's turns, the network's exchange) */
  keyAt = time();
  /** when the network's answer comes: the ring makes no turn in the 200 ms before it (msg-send
   *  frames send: none at 28856.0, 164 ms before "Message sent") */
  private answerAt = Infinity;

  constructor(public editor: Composer, public to: string[], public text: string) {
    if (!network.registered) this.lag = { enter: 153.4, update: 0 };
  }

  private turn(t: number) {
    this.timer = at(t, () => {
      if (t > this.answerAt - 200) return;
      this.ring = (this.ring + 1) & 3;
      phone.invalidate(0);
      this.turn(t + 34 * TICK);
    });
  }

  enter() {
    const k = Math.round(((this.keyAt - machineOn) * 13) / 120) + 50;
    this.turn(machineOn + k * TICK + 0.65);
    this.go(this.keyAt);
  }

  leave() {
    cancel(this.timer);
  }

  private go(t0 = time()) {
    this.parts = network.registered ? smsParts(this.text).length : 1;
    this.part = 1;
    const wait = network.sendSms(this.to.join(';'), this.text, (ok) => {
      cancel(this.timer);
      if (ok) this.sent();
      else this.failed();
    }, msgSettings.deliveryReport, (k) => {
      // the bar moves to the next part 435 ms after a part's RP-ACK (msg-long-send send: 70280.0)
      // and the ring's turns start again from it, the next 308.3 ms later (3888.3)
      // (the ring goes on two quarters in the same picture: msg-long-send send, 70280.0; one
      // part's end seen, why two NOT ESTABLISHED)
      this.part = k + 1;
      this.ring = (this.ring + 2) & 3;
      phone.invalidate(0);
      cancel(this.timer);
      this.turn(time() + 308.3);
    }, t0);
    this.answerAt = t0 + wait;
  }

  private sent() {
    noteRecent(this.to);
    if (msgSettings.keepCopy)
      stores.addMessage('phone', { box: 'sentbox', status: 'sent', number: this.to.join(';'), text: this.text, time: mmiTime() });
    if (this.editor.draft) stores.deleteMessage(this.editor.draft);
    // "Message sent" then the screen below the editor, 720 ms after the popup's frame
    shortPopup(ICON.info, [str(590)], () => this.close(), 720.0 - 10.4 + 12.4);
    // its frame lights the panel and starts the light's timers again (wave 3C: refs/hle/
    // msg-long-send lights, dimmed 10011 ms after it)
    after(12.4, () => activity());
  }

  private close() {
    while (phone.stack.length > 1 && phone.top !== this.editor) phone.pop();
    phone.pop(this.editor);
    // the idle screen (an editor opened from it) draws in 40.5 ms (wave 3C: refs/hle/msg-report
    // send, 750.1 ms after "Message sent"), a list in 10.4
    phone.invalidate(phone.top === phone.stack[0] ? 40.5 : 10.4);
  }

  /** "Error" with Retry / Cancel (11.2 ms after the sending screen's frame); Cancel asks
   *  "Save?" (5.8 ms): Yes keeps the message in the Outbox (msg-send-fail/06-again) */
  private failed() {
    const q = new Question([str(115)], () => {
      this.go();
    }, () => {
      const s = new Question([str(68)], () => {
        stores.addMessage('phone', { box: 'outbox', status: 'unsent', number: this.to.join(';'), text: this.text, time: mmiTime() });
        this.close();
      }, () => this.close());
      s.lag = { enter: 5.8, update: 5.8 };
      phone.push(s);
    }, () => phone.home(), ICON.alert);
    // Retry / Cancel; the Polish right key reads "Odrzuć" (short 20's text, English "Reject"): no
    // index has both, so each language's as captured (refs/hle-pl/msg-send-fail/02-sending)
    q.keys = [sstr(12), currentLang() === 'pl' ? sstr(20) : sstr(2)];
    q.lag = { enter: 11.2, update: 11.2 };
    phone.push(q);
  }

  paint(g: Gfx) {
    // the background and the ring, the envelope and the number in one colour by theme: white
    // in Ocean and Emerald, 0x045F on white in Skyline (msg-theme-*/07-sending)
    const ink = SENDING_INK[theme()] ?? C.white;
    g.fill(0, 0, W, 128, C.menuBg);
    statusBar(g);
    blitMask(g, RING[this.ring], 34, 15, ink);
    blitMask(g, ENVELOPE, 42, 21, ink);
    // a saved contact by name (wave 3B: refs/hle/cross-contacts-msg send, "Bob")
    const s = shownAs(this.to[0] ?? '');
    text(g, Font.F12B, s, (W - width(Font.F12B, s)) >> 1, 82, ink);
    // a message of several parts: the parts' bar under the number (wave 3C: refs/hle/
    // msg-long-send/05-sending): the envelope mask 29de2e at (2, 95), the bar's frame 29dd56 at
    // (21, 97), filled from x 22 with the 1 x 6 mask 29dd9e for the part being sent of the parts
    // (ceil(97 * k / n): 49 for the first of two), all tinted the sending screen's ink (white over
    // the navy gives 0xF7DE; the other themes NOT ESTABLISHED)
    if (this.parts > 1) {
      blitMask(g, 'cla/29de2e', 2, 95, ink);
      blitMask(g, 'cla/29dd56', 21, 97, ink);
      for (let x = 0; x < Math.ceil((97 * this.part) / this.parts); x++) blitMask(g, 'cla/29dd9e', 22 + x, 98, ink);
    }
  }

  /** the parts of the message, and the one being sent */
  parts = 1;
  part = 1;

  key(_k: Key, _how: 'down' | 'up' | 'long') {}
}

// ---- the entry points

/** Messages > Create message (and the idle screen's left key, the Calls and Contacts apps'
 *  Send message through apps/entry.ts createMessage) */
export function createMessage(to: string[] = [], text = '', body = false) {
  phone.push(new Composer({ to, text, body }));
}

/** Reply: the editor with the sender in To and the body focused (msg-reply/01-reply: 53.0 ms
 *  after the key) */
export function reply(m: Message) {
  const c = new Composer({ to: [m.number.split(';')[0]], body: true });
  phone.push(c);
}

/** Forward: the editor with the text, To focused (msg-reply/05-forward) */
export function forward(m: Message) {
  phone.push(new Composer({ text: m.text }));
}


/** a draft's Edit (and OK on it): the editor with its recipients and text, To focused
 *  (msg-drafts/11-viewer) */
export function editDraft(m: Message) {
  phone.push(new Composer({ to: m.number ? m.number.split(';') : [], text: m.text, draft: m.id }));
}

/** a draft's Send: as the editor's (NOT ESTABLISHED: not captured) */
export function sendDraft(m: Message) {
  const c = new Composer({ to: m.number ? m.number.split(';') : [], text: m.text, draft: m.id });
  phone.push(c);
  c.send();
}
