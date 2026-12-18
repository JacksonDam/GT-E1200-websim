import { otherCallers } from '../caller';
import { type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ellipsis } from '../../mmi/chrome';
import { label, type FormField } from '../../mmi/screens/form';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question, wrap } from '../../mmi/screens/popup';
import { repeat } from '../../mmi/screens/editor';
import { writingList } from '../../mmi/screens/writing';
import { drawText, TEXT, type TextBox } from '../../text/editor';
import { stores } from '../../model/stores';
import { ContactForm, NameField } from '../contacts/form';
import { entry } from '../entry';
import { msgSettings } from './store';
import { sound } from '../../sound';
import { NumberCursor, cursorX, invertColumn } from '../../mmi/screens/numentry';

/**
 * The voice server (Messages > Settings > Voicemail number; refs/hle/msg-voiceserver,
 * msg-voiceserver-ask, msg-voiceserver-idle; probes vs2-vs7 in scratch/p): Voice server number's
 * one-row list and the editor its Edit, Connect to voice server and the idle screen's `1` held
 * open while none is set.
 *
 * The editor is the contact form's (contacts/form.ts) without icons: "Change name" (a name of 20
 * letters, multi-tap Abc; while it is focused the title bar is the editor's: "20 Voice server"
 * scrolling, the badge) and "Edit number" (40 digits in a two-line box; the title "Voice server"
 * centred). Labels regular at (5, top + 1); the name's entry box black over x 10 to row width - 3
 * on its value line, the text bold 16 px from x 13 (drawn further left to keep the cursor at
 * x 111 at most: vs7/01-name-long); the number's box x 10 to row width - 3 over rows top + 20 to
 * top + 54, 15 digits a line, lines 16 apart from top + 20, the view showing the cursor's line
 * last (vs7/02-num15 .. 10-num-full). Unfocused: the name bold at x 13 cut with "...", the number's
 * lines as the box showed them, white.
 */

const LINE = 19;
/** the cursor never goes past x 111 in the name's box (vs7/01-name-long, as the contact form's) */
const CURSOR_MAX = 111;
const NAME_BOX: TextBox = { font: Font.F16B, x: 13, y: 0, rows: 1, fit: 1000, caret: 1000, get color() { return TEXT.color; }, wordDx: -1 };
/** the name's 20 letters (the counter "20 Voice server": msg-voiceserver/03-editor) */
export const VS_NAME_MAX = 20;
/** 40 digits (a 41st is not taken: vs7/09-num41) */
const NUMBER_MAX = 40;
/** digits a line in the number's box (vs7/02-num15: the 16th starts the second line; a count or
 *  a width is not established: every character typed was a 7-px digit) */
const PER_LINE = 15;

class VsName extends NameField {
  constructor(form: VoiceServerEditor) {
    super(form, str(743), '');
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + LINE + 1;
    if (!on) {
      text(g, Font.F16B, ellipsis(Font.F16B, this.ed.text, rowW - 2 - 13), 13, y, C.text);
      return;
    }
    g.fill(10, y, rowW - 3 - 10 + 1, 16, T.entry);
    const w = width(Font.F16B, this.ed.chars.slice(0, this.ed.cursor).join(''));
    this.ed.box = { ...NAME_BOX, x: Math.min(13, CURSOR_MAX - w), y };
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(10, y, rowW - 3 - 10 + 1, 16);
    drawText(g, this.ed, { first: 0 }, false);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
  }
}

class VsNumber implements FormField {
  lines = 3;
  constructor(public form: VoiceServerEditor, public number = '') {}

  get empty() {
    return !this.number;
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    text(g, Font.F16, str(699), 5, top + 1, on ? C.hiText : C.text);
    const y = top + LINE + 1;
    if (on) g.fill(10, y, rowW - 3 - 10 + 1, 2 * LINE - 3, T.entry);
    const lines: string[] = [];
    for (let i = 0; i <= this.number.length; i += PER_LINE) lines.push(this.number.slice(i, i + PER_LINE));
    // the cursor's line: the last at the end, else the one it is in (msg-voiceserver-cursor); the
    // two lines shown keep it in view (NOT ESTABLISHED: a number of three lines, moved back)
    const at = this.cur.at(this.number);
    const cl = at === this.number.length ? lines.length - 1 : Math.floor(at / PER_LINE);
    const first = Math.min(Math.max(0, lines.length - 2), cl);
    for (let k = 0; k < 2 && first + k < lines.length; k++) {
      text(g, Font.F16B, lines[first + k], 13, y + 16 * k, on ? TEXT.color : C.text);
      if (on && first + k === cl && this.form.ed.cursorOn)
        invertColumn(g, cursorX(Font.F16B, lines[cl], at - cl * PER_LINE, 13), y + 16 * k, 16, T.entry, TEXT.cursor);
    }
  }

  /** the cursor (mmi/screens/numentry.ts: refs/hle/msg-voiceserver-cursor) */
  cur = new NumberCursor();

  blur() {
    this.cur.reset();
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how !== 'down') return k.length === 1 || k === 'star' || k === 'hash' || k === 'left' || k === 'right';
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      // a digit past the 40th is not taken and does not restart the blink (as Code's in
      // broadcast.ts: msg-bcast-edit/01-code-long)
      if (this.number.length < NUMBER_MAX) {
        this.number = this.cur.insert(this.number, ch);
        this.changed();
      }
      return true;
    }
    if (this.cur.move(this.number, k)) {
      this.changed();
      return true;
    }
    if (k === 'rsk' && this.number) {
      const del = () => {
        this.number = this.cur.del(this.number);
        this.changed();
      };
      del();
      repeat(k, del);
      return true;
    }
    return false;
  }

  private changed() {
    this.form.restartBlink();
    phone.invalidate();
  }
}

/** "No number": 10.8 ms after Save, the editor with the number focused 2026.2 ms after its frame
 *  (msg-voiceserver nonum); 3.8 after "Save?"'s Yes, the editor 2022.6 after it
 *  (msg-voiceserver-ask yes); the editor's first blink then 513.0 / 514.7 after its frame */
const NO_NUMBER = { lag: 10.8, life: 2026.2 }, NO_NUMBER_ASKED = { lag: 3.8, life: 2022.6 };
const NO_NUMBER_BLINK = 513.9;
/** the screen below 471.1 ms after Save's key (msg-voiceserver save; 474 in probe vs3, 560-593
 *  for OK in other runs: a flash write, whose time varies) */
const SAVE_MS = 471.1;
/** Connect's OK: the call 559.6 ms after the key ("Dialling..." 601.0 ms after it, 41.4 of them
 *  the dialling screen's own: probe vsok; msg-voiceserver-idle/03-ok still shows the editor at
 *  +580) */
const SAVE_CALL_MS = 559.6;

/**
 * The editor. `connect`: opened to call the voice server (Connect to voice server, the idle
 * screen's `1` held: msg-voiceserver-idle): OK saves and calls it. Times (ms after the key;
 * msg-voiceserver frames): the editor 22.7 after Edit's digit (edit), 23.3 with a voice server
 * set (reopen), its first blink 507.3 after its frame; Connect's 2031.6 / 2030.0 after "Voice
 * server not entered" (msg-voiceserver-idle popup, -ask connect), its blink 504.4 later; a field 11.2 after up or down (down), the blink 505.8 after that; a digit
 * 10.0-10.8 (digits); "No number" 10.8 after Save (nonum), 3.8 after "Save?"'s Yes
 * (msg-voiceserver-ask yes), then the editor with the number focused; "Save?" 10.2 after
 * Cancel (ask), No: the list 7.7 later (no); Exit: the list 8.5 after its digit's frame (exit).
 */
export class VoiceServerEditor extends ContactForm {
  num: VsNumber;

  constructor(public connect: boolean, public done: () => void = () => undefined, enter = 22.7) {
    super(str(739), VS_NAME_MAX, msgSettings.voiceServerName, {});
    this.name = new VsName(this);
    this.num = new VsNumber(this, msgSettings.voiceServer);
    this.fields.length = 0;
    this.fields.push(this.name, this.num);
    this.lag = { enter, update: 11.2, resume: 22.7 };
    this.firstBlink = connect ? 504.4 : 507.3;
    this.hooks = {
      options: () => this.options(),
      save: () => this.save(this.connect),
      cancel: () => this.cancel(),
      end: () => phone.home(),
    };
  }

  focusOn(i: number) {
    super.focusOn(i);
    // the blink 505.8 ms after the field's frame (msg-voiceserver down)
    this.input.startBlink(505.8);
  }

  /** Options: Save, Writing options, Exit on the name; Save, Contact list, Exit on the number
   *  (msg-voiceserver name-opts, num-opts) */
  options() {
    const onName = this.field === this.name;
    const p: OptionsPopup = new OptionsPopup([str(62), onName ? str(317) : str(660), str(283)].map((t) => ({ text: t })), (path) => {
      if (path[0] === 0) this.save(false, p);
      else if (path[0] === 1 && onName) {
        phone.pop(p);
        phone.push(writingList(this));
      } else if (path[0] === 1) this.contactList(p);
      else {
        // Exit leaves at once, changed or not (msg-voiceserver exit)
        phone.pop(p);
        phone.pop(this);
      }
    });
    phone.push(p);
  }

  /** Contact list: the Contacts app's picker; with no contacts "Entry is empty" over the options
   *  (as Messages' Add recipients: compose.ts; NOT ESTABLISHED here) */
  private contactList(p: OptionsPopup) {
    if (!stores.contacts().length || !entry.pickContact) {
      phone.push(new Popup(ICON.alert, [str(764)], undefined, () => phone.pop(p)));
      return;
    }
    phone.pop(p);
    entry.pickContact((n) => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      this.num.number = n.slice(0, NUMBER_MAX);
      phone.invalidate();
    });
  }

  /** Save (Options, OK, "Save?"'s Yes): with no number "No number" (alert), then the number
   *  focused; else the voice server kept and the screen below again with no popup (the options
   *  stay up until then: msg-voiceserver save) */
  save(call: boolean, over?: Screen, asked = false) {
    this.ed.commit();
    if (!this.num.number) {
      // the popup's time runs from its push; the editor frames 11.2 ms after it closes. Over the
      // options, which stay in the picture under it (the editor dimmed twice above the box:
      // msg-voiceserver nonum) and go with it
      const t = asked ? NO_NUMBER_ASKED : NO_NUMBER;
      const p = new Popup(ICON.alert, wrap(str(243)), t.lag + t.life - this.lag.update, () => {
        if (over) phone.pop(over);
        this.focusOn(this.fields.indexOf(this.num));
        this.input.startBlink(NO_NUMBER_BLINK);
      });
      p.lag = { enter: t.lag, update: t.lag };
      phone.push(p);
      popupSound(ICON.alert);
      return;
    }
    msgSettings.voiceServerName = this.ed.text;
    msgSettings.voiceServer = this.num.number;
    const number = this.num.number;
    // the cursor stands still while the flash is written (msg-voiceserver-idle/03-ok: on, 580 ms
    // after OK, as it was at the key)
    this.input.stopBlink();
    // the screen below draws in 10.8 ms (a list's)
    after(call ? SAVE_CALL_MS : SAVE_MS - 10.8, () => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      // a call goes over the editor, which leaves under it (the idle screen is not drawn between)
      if (call) entry.call?.(number);
      phone.pop(this);
      this.done();
    });
  }

  /** Cancel (an empty field): with a change "Save?" (Yes saves, No leaves); else it leaves */
  cancel() {
    if (this.ed.text === msgSettings.voiceServerName && this.num.number === msgSettings.voiceServer) return phone.pop(this);
    const q: Question = new Question([str(68)], () => {
      phone.pop(q);
      this.save(false, undefined, true);
    }, () => {
      phone.pop(q);
      phone.pop(this);
    }, () => phone.home());
    phone.push(q);
  }
}

/** the voice server as its list shows it: the name, "No name" (85) with a number alone, "Empty"
 *  (5) (msg-voiceserver/15-saved, msg-voiceserver-ask/05-ok-saved) */
function vsRow(): string {
  if (!msgSettings.voiceServer) return str(5);
  return msgSettings.voiceServerName || str(85);
}

/**
 * Voice server number (653): one row, Options / Back; OK and Options open Edit, Delete. Delete:
 * "Deleted" (info) 28.1 ms after the options' move frame, then the Voicemail number list 717.6 ms
 * after it (msg-voiceserver-ask delete).
 */
export function voiceServerList(): ListScreen {
  const l: ListScreen = new ListScreen(str(653), [vsRow()], () => {
    const p: OptionsPopup = new OptionsPopup([{ text: str(103) }, { text: str(99) }], (path) => {
      if (path[0] === 0) {
        phone.pop(p);
        phone.push(new VoiceServerEditor(false, () => {
          l.rows = [{ text: vsRow() }];
        }));
      } else {
        msgSettings.voiceServer = '';
        msgSettings.voiceServerName = '';
        const d = new Popup(ICON.info, [str(116)], DELETED_MS, () => {
          phone.pop(p);
          phone.pop(l);
        });
        d.lag = { enter: 28.1, update: 28.1 };
        phone.push(d);
        popupSound(ICON.info);
      }
    });
    phone.push(p);
  }, { keys: [sstr(5), sstr(1)] });
  return l;
}
/** "Deleted": the list below 717.6 ms after its frame (the popup's time runs from its push, 28.1
 *  before its frame; the list draws in 10.8) */
const DELETED_MS = 28.1 + 717.6 - 10.8;

/**
 * Connect to voice server, and the idle screen's `1` held: the voice server's number called; with
 * none set "Voice server not entered" (780) then the editor (`fromIdle`: the idle screen's
 * popup is 2A's, apps/idle/idle.ts, which opens the editor through `entry.voiceServer`). The
 * call screen of a voice server call shows its icon cla/25bf9a at (2, 78) and its name (or
 * number) at x 20 (msg-voiceserver-idle again): the call screens do not draw it yet.
 */
export function connectVoiceServer() {
  if (msgSettings.voiceServer) {
    entry.call?.(msgSettings.voiceServer);
    return;
  }
  // the editor 2030.0 ms after the popup's frame (msg-voiceserver-ask connect), 24.4 after its
  // end (the popup's time runs from its push, 12.4 before its frame)
  phone.push(new Popup(ICON.info, wrap(str(780)), undefined, () => phone.push(new VoiceServerEditor(true, undefined, 24.4))));
  popupSound(ICON.info);
}

/** 2A's entry: the editor after its popup; with a voice server set its `1` held calls it at once
 *  (msg-voiceserver-idle again: "Dialling..." 46.7 ms after the long press) */
//  the editor 2031.6 ms after 2A's popup's frame (msg-voiceserver-idle popup), 26.4 after its end
entry.voiceServer = () => phone.push(new VoiceServerEditor(true, undefined, 26.4));

/** 2A's `1` held with a voice server set: called at once, no popup */
entry.voiceCall = () => {
  if (!msgSettings.voiceServer) return false;
  // timed as speed dial's long press (wave 3B: refs/hle/cross-voicemail again, "Dialling..." 36.2
  // ms after the web's long press)
  entry.call?.(msgSettings.voiceServer, { k: time(), from: 'speedDial' });
  return true;
};

/** A popup's sound, asked for as it is pushed, in place of the key's tone (msg-voiceserver-ask
 *  delete, nonumber: "Deleted" and "Voice server not entered" the info sound 160.8 / 158.2 ms after
 *  their push, "No number" the error sound 160.2 after it; no key tone for their keys) */
function popupSound(icon: string) {
  sound.dropKeyTone();
  sound.play(icon === ICON.alert ? 'error' : 'info');
}

// a call to the voice server names it with the voicemail icon (wave 3B: refs/hle/cross-voicemail
// dialling, incall, log: "Mail"). NOT ESTABLISHED: with no name set (the number shown here)
otherCallers.push((number) => (msgSettings.voiceServer && number === msgSettings.voiceServer && msgSettings.voiceServerName
  ? { name: msgSettings.voiceServerName, icon: 'cla/25bf9a' } : null));
