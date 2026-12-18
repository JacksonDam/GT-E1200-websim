import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { centreKey, ellipsis, MASK } from '../../mmi/chrome';
import { BoxField, FormScreen, label, PickerField, type FormField } from '../../mmi/screens/form';
import { CheckList, ListScreen, RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question, wrap } from '../../mmi/screens/popup';
import { TabList } from '../../mmi/screens/tabs';
import { PAGE, TextViewer } from '../../mmi/screens/viewer';
import { sim } from '../../model/sim';
import { hooksLocal, msgSettings, touched } from './store';
import { entry } from '../entry';
import { connectVoiceServer, voiceServerList } from './voiceserver';
import { recentRecipients } from './recent';
import { channelsValue, languagesValue, openChannels, openLanguages } from './broadcast';
import { NumberRows } from './numrows';
import { SosSending, sosChanged } from './sos';
import { Blink } from './common';
import { NumberCursor, cursorX, invertColumn, numberView } from '../../mmi/screens/numentry';

/**
 * Messages > Settings (refs/hle/msg-set-*): Text messages (Sending options, Block number),
 * Broadcast messages, Voicemail number, SOS messages; and the Broadcast messages menu (menu
 * row 8: Read, Settings; msg-bcast).
 */

const LINE = 19;

/** the lists: Settings (92) and Text messages (613), kept for the session (they reopen where
 *  they were left, as the firmware's lists) */
let menu: ListScreen | null = null, textMsgs: ListScreen | null = null;

export function settingsMenu(): ListScreen {
  menu ??= new ListScreen(str(92), [str(613), str(601), str(624), str(569)], (i) => {
    if (i === 0) phone.push(textMessages());
    else if (i === 1) phone.push(broadcastForm());
    else if (i === 2) phone.push(voicemailList());
    else phone.push(sosList());
  });
  return menu;
}

/** Settings > Applications > Messages (wave 2K): the same list titled "Message settings" (657;
 *  refs/hle/settings-calls-messages), its rows and screens shared with Messages > Settings */
let appCopy: ListScreen | null = null;
export function messageSettings(): ListScreen {
  const m = settingsMenu();
  appCopy ??= new ListScreen(str(657), [], m.select);
  appCopy.rows = m.rows;
  appCopy.lag = m.lag;
  return appCopy;
}
entry.messageSettings = () => phone.push(messageSettings());

function textMessages(): ListScreen {
  textMsgs ??= new ListScreen(str(613), [str(563), str(599)], (i) => {
    if (i === 0) phone.push(sendingOptions());
    else phone.push(new BlockEditor());
  });
  return textMsgs;
}


// ---------------------------------------------------------------- the form's extra fields

/** A box value that opens a list with OK only; the left soft key stays the form's Save
 *  (Character support: msg-set-sendopts/01-form, Save / Cancel) */
class OkBox extends BoxField {
  constructor(label: string, value: () => string, open: () => void) {
    super(label, value, open);
    this.lsk = undefined as unknown as string;
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'ok' && this.open) {
      this.open();
      return true;
    }
    return false;
  }
}

/** A checkbox on one line (Reply path, Delivery report, Keep a copy: msg-set-sendopts/18-23):
 *  the box (the lists' masks) at (2, top + 4) in the text's colour, the label in bold 16 px at
 *  (22, top + 1); OK ticks; the tick shows as the centre soft key while focused. */
class CheckField implements FormField {
  lines = 1;
  centre = true;
  alone = true;
  constructor(public label: string, public get: () => boolean, public set: (on: boolean) => void) {}

  paint(g: Gfx, top: number, on: boolean) {
    const col = on ? T.hiText : T.text;
    blitMask(g, this.get() ? MASK.checkOn : MASK.checkOff, 2, top + 4, col);
    // the label's room ends at x 120, as the forms' labels: clipped focused, cut with "..."
    // otherwise (Polish "Droga odpowie...", refs/hle-pl/msg-set-sendopts/20-delivery)
    if (on) {
      g.clip(22, top, 120 - 22, 19);
      text(g, Font.F16B, this.label, 22, top + 1, col);
      g.clip(0, 17, W, 95);
    } else text(g, Font.F16B, ellipsis(Font.F16B, this.label, 120 - 22), 22, top + 1, col);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'ok') {
      this.set(!this.get());
      phone.invalidate();
      return true;
    }
    return false;
  }
}

/** A number typed in a box (Service centre: msg-set-sendopts/24-26): the label regular at
 *  (5, top + 1); focused, a black box x 10 to row width - 3 over the value line's rows 1-16 with
 *  the digits in bold 16 px 0xDF1B at x 13 and a white cursor after them; unfocused, the digits
 *  bold at x 13. Digits type, Clear (the right soft key while it holds digits) deletes. */
class NumberField implements FormField {
  lines = 2;
  blink = new Blink();
  form: Screen | null = null;
  constructor(public label: string, public value: string, public max = 20) {}

  focus() {
    this.blink.restart(() => this.form!);
  }

  blur() {
    this.blink.stop();
    this.cur.reset();
  }

  get rsk(): string | undefined {
    return this.value ? sstr(9) : undefined;
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + LINE;
    if (!on) {
      text(g, Font.F16B, this.value, 13, y + 1, T.text);
      return;
    }
    g.fill(10, y + 1, rowW - 3 - 10 + 1, 16, T.entry);
    // a long number as the contact form's (msg-set-sc-cursor: the centre's digits and more)
    const at = this.cur.at(this.value);
    const v = numberView(Font.F16B, this.value, at, 13, 111, rowW - 3 - 13 + 1);
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(13, y + 1, rowW - 3 - 13 + 1, 16);
    text(g, Font.F16B, v.text, v.tx, y + 1, T.entryText);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
    if (this.blink.on) invertColumn(g, cursorX(Font.F16B, this.value, at, v.x), y + 1, 16, T.entry, T.cursor);
  }

  /** the cursor (mmi/screens/numentry.ts: refs/hle/msg-set-sc-cursor) */
  cur = new NumberCursor();

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return k.length === 1 || k === 'star' || k === 'hash' || k === 'left' || k === 'right';
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      this.value = this.cur.insert(this.value, ch, this.max);
      this.focus();
      phone.invalidate();
      return true;
    }
    if (this.cur.move(this.value, k)) {
      this.focus();
      phone.invalidate();
      return true;
    }
    if (k === 'rsk' && this.value) {
      this.value = this.cur.del(this.value);
      this.focus();
      phone.invalidate();
      return true;
    }
    return false;
  }
}

/** A form with the centre tick while a checkbox is focused, and "Save?" when it is left
 *  changed (as Settings' forms) */
class MsgForm extends FormScreen {
  constructor(title: string, fields: FormField[], public changed: () => boolean, public saveIt: () => void,
              public saveLag = 0) {
    super(title, fields, {});
    this.opts.save = () => this.doSave();
    this.opts.back = () => {
      if (!this.changed()) return phone.pop(this);
      const q = new Question([str(68)], () => this.doSave(), () => phone.pop(this), () => phone.pop(this));
      phone.push(q);
    };
  }

  /** Save: the list again `saveLag` ms after the key (Sending options 532.2: msg-set-sendopts
   *  frames save; Broadcast messages 323.4: msg-set-bcast frames save), its own 10.8 of it */
  doSave() {
    this.saveIt();
    after(Math.max(0, this.saveLag - 10.8), () => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      phone.pop(this);
    });
  }

  paint(g: Gfx) {
    super.paint(g);
    if ((this.field as CheckField).centre) centreKey(g);
  }

  /** only the number box draws the form again (its title from the start): focusing it and typing
   *  in it; moves, a picker's change and ticks do not (refs/hle-pl/msg-set-sendopts 06-26) */
  protected titleAgain(f: FormField): boolean {
    return f instanceof NumberField;
  }
}

// ---------------------------------------------------------------- Sending options

/** Validity period's values (msg-set-sendopts/06-13: right from 24 hours goes 1 week, Maximum,
 *  1 hour, 6 hours, 24 hours) */
const VALIDITY = [610, 611, 398, 619, 551];
/** Message type's (14-17) */
const TYPES = [93, 142, 629, 628];
/** Character support's list (msg-set-sendopts/02, msg-set-unicode) */
const CHARSETS = [607, 608, 288];

/**
 * Sending options (563; refs/hle/msg-set-sendopts): Character support (a box; OK opens its
 * radio list, OK / Cancel), Validity period and Message type (pickers), Reply path, Delivery
 * report, Keep a copy (checkboxes), Service centre (the SIM's SMSC, a number). Save keeps them
 * and goes back; Cancel with a change asks "Save?" (msg-set-sos/07-back shows it on a form of
 * the same kind).
 */
export function sendingOptions(): Screen {
  const s = msgSettings;
  const v = { cs: s.charSupport, rp: s.replyPath, dr: s.deliveryReport, kc: s.keepCopy };
  const validity = new PickerField(str(651), VALIDITY.map(str), s.validity);
  const type = new PickerField(str(625), TYPES.map(str), s.msgType);
  const sc = new NumberField(str(91), sim.smsc);
  let form: MsgForm;
  const cs = new OkBox(str(645), () => str(CHARSETS[v.cs]), () => {
    // OK marks the row (6.2 ms), the form comes back 80.0 ms after the key (msg-set-unicode
    // frames choose)
    const r: RadioList = new RadioList(str(645), CHARSETS.map(str), v.cs, (i) => {
      r.chosen = i;
      phone.invalidate(6.2);
      after(80.0 - 17.1, () => {
        v.cs = i;
        phone.pop(r);
      });
    }, { keys: [sstr(4), sstr(2)] });
    phone.push(r);
  });
  form = new MsgForm(str(563), [
    cs, validity, type,
    new CheckField(str(640), () => v.rp, (on) => (v.rp = on)),
    new CheckField(str(618), () => v.dr, (on) => (v.dr = on)),
    new CheckField(str(642), () => v.kc, (on) => (v.kc = on)),
    sc,
  ], () => v.cs !== s.charSupport || validity.index !== s.validity || type.index !== s.msgType || v.rp !== s.replyPath
    || v.dr !== s.deliveryReport || v.kc !== s.keepCopy || sc.value !== sim.smsc, () => {
    s.charSupport = v.cs;
    s.validity = validity.index;
    s.msgType = type.index;
    s.replyPath = v.rp;
    s.deliveryReport = v.dr;
    s.keepCopy = v.kc;
    sim.smsc = sc.value;
  }, 532.2);
  sc.form = form;
  return form;
}

// ---------------------------------------------------------------- Block number

/**
 * Block number (599; refs/hle/msg-set-block): ten numbered rows, each with an entry box; the
 * focused row white with a black box (x 26 to row width - 3, rows 1-16) holding its number in
 * bold 16 px white and a cursor; other rows their number in bold white at x 26. Options / Cancel
 * (Clear with digits). OK on an empty row: "No address" (593). Options: Save, Add > (Contact
 * list, Recent recipients), Delete > (Selected, All), Exit.
 */
class BlockEditor extends ListScreen {
  nums: string[];
  blink = new Blink();

  constructor() {
    super(str(599), msgSettings.blocked.map((_, i) => String(i + 1)), undefined, { keys: [sstr(5), sstr(2)] });
    this.nums = msgSettings.blocked.slice();
  }

  paintRows(g: Gfx) {
    const n = this.rows.length, rowW = 125;
    for (let k = 0; k < 5; k++) {
      const i = this.topRow + k, y = 17 + LINE * k, on = i === this.sel;
      if (on) g.fill(0, y, rowW, LINE, T.hi);
      // the row's number regular, centred in x 0-24 ("1" at x 9: msg-set-block/01-block)
      text(g, Font.F16, String(i + 1), (25 - width(Font.F16, String(i + 1))) >> 1, y + 1, on ? T.hiText : T.text);
      if (on) {
        g.fill(26, y + 1, rowW - 3 - 26 + 1, 16, T.entry);
        text(g, Font.F16B, this.nums[i], 29, y + 1, T.entryText);
        if (this.blink.on) invertColumn(g, cursorX(Font.F16B, this.nums[i], this.cur.at(this.nums[i]), 29), y + 1, 16, T.entry, T.cursor);
      } else text(g, Font.F16B, this.nums[i], 29, y + 1, T.text);
    }
    void n;
    this.paintThumb(g);
  }

  private paintThumb(g: Gfx) {
    const h = Math.floor((95 * 5) / this.rows.length);
    const y = 17 + Math.floor(((95 - h) * this.topRow) / (this.rows.length - 5));
    g.fill(126, y, 2, h, T.thumb);
  }

  paint(g: Gfx) {
    const keys: [string, string] = [sstr(5), this.nums[this.sel] ? sstr(9) : sstr(2)];
    this.keys = keys;
    super.paint(g);
  }

  enter() {
    super.enter();
    this.blink.restart(() => this);
  }

  resume() {
    super.resume();
    this.blink.restart(() => this);
  }

  leave() {
    super.leave();
    this.blink.stop();
  }

  /** the cursor in the row's number (mmi/screens/numentry.ts: refs/hle/msg-set-block-cursor), at
   *  its end again on another row */
  cur = new NumberCursor();

  moveTo(i: number) {
    super.moveTo(i);
    this.cur.reset();
    this.blink.restart(() => this);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      this.nums[this.sel] = this.cur.insert(this.nums[this.sel], ch, 20);
      this.blink.restart(() => this);
      phone.invalidate();
      return;
    }
    if (this.cur.move(this.nums[this.sel], k)) {
      this.blink.restart(() => this);
      phone.invalidate();
      return;
    }
    if (k === 'rsk' && this.nums[this.sel]) {
      this.nums[this.sel] = this.cur.del(this.nums[this.sel]);
      this.blink.restart(() => this);
      phone.invalidate();
      return;
    }
    if (k === 'ok') {
      if (!this.nums[this.sel]) phone.push(new Popup(ICON.alert, [str(593)]));
      return;
    }
    if (k === 'lsk') {
      const p: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(98), sub: [{ text: str(660) }, { text: str(574) }] },
        { text: str(99), sub: [{ text: str(102) }, { text: str(293) }] }, { text: str(283) }], (path) => {
        if (path[0] === 0) {
          msgSettings.blocked = this.nums.slice();
          touched();
          // the Text messages list 333.8 ms after Save's digit (msg-set-block frames save; the
          // highlighted row's digit acts at once, the list's own 10.8 last)
          after(323.0, () => {
            phone.pop(p);
            phone.pop(this);
          });
        } else if (path[0] === 1 && path[1] === 1) {
          // Add > Recent recipients (wave 3C: recent.ts); the numbers into the empty slots from the
          // highlighted one
          phone.pop(p);
          recentRecipients((ns) => {
            let i = this.sel;
            for (const n of ns) {
              while (i < this.nums.length && this.nums[i]) i++;
              if (i >= this.nums.length) break;
              this.nums[i++] = n;
            }
            this.blink.restart(() => this);
          });
        } else if (path[0] === 2) {
          if (path[1] === 0) this.nums[this.sel] = '';
          else this.nums = this.nums.map(() => '');
          phone.pop(p);
        } else if (path[0] === 3) {
          phone.pop(p);
          phone.pop(this);
        }
      });
      phone.push(p);
      return;
    }
    super.key(k, how);
  }
}

/** Block by address (a message's options): the Block number slots as a list, Save / Back
 *  (refs/hle/msg-block/01-blocking); Save puts the number in the highlighted slot (NOT
 *  ESTABLISHED: what follows Save) */
hooksLocal.blockList = (number: string) => {
  const l: ListScreen = new ListScreen(str(599), msgSettings.blocked.map((b) => b || str(5)), (i) => {
    const b = msgSettings.blocked.slice();
    b[i] = number;
    msgSettings.blocked = b;
    phone.pop(l);
  }, { keys: [sstr(6), sstr(1)] });
  phone.push(l);
};

// ---------------------------------------------------------------- Broadcast messages

/**
 * Broadcast messages' settings (refs/hle/msg-set-bcast, msg-bcast/10-settings, p29 probe):
 * Activation (Off / On picker), Receiving channels (a box opening a radio list My channels /
 * All channels), My channels (a label over "Empty"), Language (a box, "All"); Save / Back. Off
 * greys every field below Activation; on, My channels stays grey while All channels is chosen.
 * My channels' list and the Language checklist: broadcast.ts.
 */
export function broadcastForm(): Screen {
  const s = msgSettings;
  const act = new PickerField(str(543), [str(45), str(46)], s.cbActive ? 1 : 0);
  const off = () => act.index === 0;
  let chan = s.cbChannels === 0 ? 1 : 0;   // the radio list's rows: My channels, All channels
  const channels = new GreyBox(str(600), () => str(chan === 1 ? 603 : 606), off, () => {
    // a two-choice list opens on the row not chosen (msg-set-bcast/04-ch-list)
    // the list's title is 928 (Polish "Odbierane kanały"; the form's row 600 "Kanały odbioru": refs/hle-pl/msg-set-bcast/04-ch-list)
    const r: RadioList = new RadioList(str(928), [str(606), str(603)], chan, (i) => {
      chan = i;
      phone.pop(r);
    }, { start: 1 - chan, keys: [sstr(6), sstr(1)] });
    phone.push(r);
  });
  // My channels and Language (wave 3C: apps/messages/broadcast.ts); the languages ticked are the
  // form's until its Save (msg-bcast-language: OK shows "15 languages" in the form)
  let langs = s.cbLangs.slice();
  const my = new GreyBox(str(606), () => channelsValue(s.cbList), () => off() || chan === 1, () => openChannels(() => undefined));
  const lang = new GreyBox(str(605), () => languagesValue(langs), off, () => openLanguages(langs, (on) => {
    langs = on;
  }));
  const f = new MsgForm(str(601), [act, channels, my, lang], () => act.index !== (s.cbActive ? 1 : 0), () => {
    s.cbActive = act.index === 1;
    s.cbChannels = chan === 1 ? 0 : 1;
    s.cbLangs = langs;
  }, 323.4);
  f.keys = [sstr(6), sstr(1)];
  return f;
}

/** a box field drawn grey (and skipped) while `isGreyed` */
class GreyBox extends BoxField {
  constructor(label: string, value: () => string, public isGreyed: () => boolean, open: () => void) {
    super(label, value, open);
    this.lsk = undefined as unknown as string;
  }

  greyed() {
    return this.isGreyed();
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    if (!this.isGreyed()) return super.paint(g, top, on, rowW);
    label(g, this.label, top, false, true, rowW);
    text(g, Font.F16B, this.value(), 13, top + LINE + 1, T.grey);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'ok' && this.open) {
      this.open();
      return true;
    }
    return false;
  }
}

/** Broadcast messages (menu row 8): Read (Archive, Temporary: tabbed, empty: the test network
 *  sends none), Settings (msg-bcast) */
let bcast: ListScreen | null = null, read: ListScreen | null = null;
export { connectVoiceServer };

export function broadcastMenu(): ListScreen {
  bcast ??= new ListScreen(str(601), [str(602), str(92)], (i) => {
    if (i === 0) {
      read ??= new ListScreen(str(602), [str(598), str(636)], (j) => {
        phone.push(new TabList([598, 636].map((t) => ({ title: str(t), body: () => null })), j));
      });
      phone.push(read);
    } else phone.push(broadcastForm());
  });
  return bcast;
}

// ---------------------------------------------------------------- Voicemail number

let voicemail: ListScreen | null = null;
function voicemailList(): ListScreen {
  voicemail ??= new ListScreen(str(624), [str(652), str(653)], (i) => {
    if (i === 0) connectVoiceServer();
    else phone.push(voiceServerList());
  });
  return voicemail;
}

// ---------------------------------------------------------------- SOS messages

let sos: ListScreen | null = null;
/** SOS's Help: its paragraphs run on, regular 16 px at x 2, the thumb at x 126
 *  (msg-set-sos/11-help) */
const SOS_HELP = { ...PAGE.plain, x: 2, thumb: 126 };
function sosList(): ListScreen {
  sos ??= new ListScreen(str(569), [str(563), str(639), str(153)], (i) => {
    if (i === 0) phone.push(sosForm());
    else if (i === 1) {
      // Save marks the row (+4.4), the SOS list 324.7 ms after the key (wave 3C's msg-sos-receive
      // frames normal: the flash written)
      const r: RadioList = new RadioList(str(639), [str(646), str(641)], msgSettings.sosReceive, (j) => {
        msgSettings.sosReceive = j;
        r.chosen = j;
        phone.invalidate(4.4);
        after(324.7 - 10.8, () => phone.pop(r));
      }, { start: 1 - msgSettings.sosReceive });
      phone.push(r);
    } else phone.push(new TextViewer(str(153), [[620, 647, 648, 649].map(str).join(' ')], SOS_HELP));
  });
  return sos;
}

/** SOS Sending options (msg-set-sos, p29 probe; wave 3C's msg-sos-recipients, -notify, -off):
 *  Sending SOS (Off / On), Recipients (a box, "Empty" or the numbers joined by ";"; OK opens the
 *  five-row editor, messages/numrows.ts), Repeats (Once, 3 times, ...), Message (the firmware's
 *  "I am in an emergency. Please help me", 650: fixed, OK saves the form); greyed while off;
 *  Save / Cancel ("Save?" when changed). Save with SOS on and recipients not told yet: "Send
 *  notifications to new recipients?" (686, 15.9 ms after the key): Yes sends them the
 *  notification (sos.ts SosSending) and keeps the settings; No: "Send SOS messages deactivated"
 *  (687, info, +6.2) and the form again 2021.5 ms after it with Sending SOS Off, nothing kept.
 *  Save otherwise: the SOS list 321.6 ms after the key (msg-sos-off save). */
function sosForm(): Screen {
  const s = msgSettings;
  const on = new PickerField(str(643), [str(45), str(46)], s.sosOn ? 1 : 0);
  const off = () => on.index === 0;
  let rec = s.sosRecipients.slice();
  let f: MsgForm;
  const recBox = new GreyBox(str(562), () => (rec.length ? rec.join(';') : str(5)), off, () => {
    const ed: NumberRows = new NumberRows(rec, {
      count: 5, labelX: 2, boxX: 32, contacts: 660, okSaves: false, emptyKey: sstr(1),
      save: (nums) => {
        rec = nums;
        phone.pop(ed);
      },
    });
    phone.push(ed);
  });
  // Repeats: Once, then 3 times (msg-set-sos/06-repeats-r); 5 and 10 times after it are a GUESS
  // (the firmware's strings 21 and 15; not stepped through)
  const rep = new PickerField(str(560), [str(561), str(20), str(21), str(15)], s.sosRepeats - 1, undefined, off);
  const msg = new TextBoxField(str(176), () => s.sosText ?? str(650), off);
  const keep = () => {
    s.sosOn = on.index === 1;
    s.sosRepeats = rep.index + 1;
    s.sosRecipients = rec.slice();
    sosChanged();
  };
  f = new MsgForm(str(563), [on, recBox, rep, msg], () => on.index !== (s.sosOn ? 1 : 0) || rep.index !== s.sosRepeats - 1
    || rec.join(';') !== s.sosRecipients.join(';'), keep, 321.6);
  // the form 15.5 ms after the recipients' Save (msg-sos-recipients save)
  f.lag = { ...f.lag, resume: 15.5 };
  f.opts.save = () => {
    const fresh = rec.filter((n) => !s.sosNotified.includes(n));
    if (on.index !== 1 || !fresh.length) return f.doSave();
    // wrapped within 118 px: "Send notifications to" (120) does not fit, "Enter country code?"
    // (118) does (msg-sos-notify/01-ask, settings-security-tracker-recipients/14-ask; 2B's
    // popups wrap below 119 too)
    const q: Question = new Question(wrap(str(686), 118), () => {
      phone.pop(q);
      phone.push(new SosSending(fresh, () => {
        keep();
        s.sosNotified = [...s.sosNotified, ...fresh];
        phone.pop(f);
      }));
    }, () => {
      phone.pop(q);
      // the form 2027.7 ms after No (msg-sos-off no), drawn 7.6 after the popup closes
      const p = new Popup(ICON.info, wrap(str(687), 118), 2027.7 - 7.6, () => {
        on.index = 0;
        f.focusOn(0);
      });
      p.lag = { enter: 6.2, update: 6.2 };
      phone.push(p);
    }, () => phone.home());
    q.lag = { enter: 15.9, update: 15.9 };
    phone.push(q);
  };
  return f;
}

/** A text over two lines under its label (SOS's Message: p29/06-u1, 07-u2): the text in bold
 *  16 px at (13, top + 29), whole characters up to 105 px; focused, a box in the background's
 *  colour (x 10 to row width - 2, the two lines) with up to 110 px of it. NOT DONE: editing it. */
export class TextBoxField implements FormField {
  lines = 3;
  constructor(public label: string, public value: () => string, public isGreyed: () => boolean) {}

  greyed() {
    return this.isGreyed();
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    const grey = this.isGreyed();
    label(g, this.label, top, on, grey, rowW);
    if (on) g.fill(10, top + LINE, rowW - 2 - 10, 2 * LINE - 1, T.bg);
    const v = this.value();
    if (on) {
      // focused, clipped before x (row width - 5) (Polish "Sytuacja alarmow" and a column of its
      // "a" at x 119: refs/hle-pl/msg-sos-recipients/15-message, -tracker-sender/08-message)
      g.clip(13, top + 29, rowW - 5 - 13, 16);
      text(g, Font.F16B, v, 13, top + 29, grey ? T.grey : T.text);
      g.clip(0, 17, W, 95);
      return;
    }
    const area = 105;
    const chars = [...v];
    let k = chars.length;
    while (k && width(Font.F16B, chars.slice(0, k).join('')) > area) k--;
    text(g, Font.F16B, chars.slice(0, k).join(''), 13, top + 29, grey ? T.grey : T.text);
  }
}

void W; void C; void CheckList; void after;
