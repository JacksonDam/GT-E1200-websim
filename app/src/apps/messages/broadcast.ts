import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ellipsis, MASK } from '../../mmi/chrome';
import { label, type FormField } from '../../mmi/screens/form';
import { CheckList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question, wrap } from '../../mmi/screens/popup';
import { repeat } from '../../mmi/screens/editor';
import { writingList } from '../../mmi/screens/writing';
import { drawText, TEXT, type TextBox } from '../../text/editor';
import { sound } from '../../sound';
import { ContactForm, NameField } from '../contacts/form';
import { msgSettings, touched, type Channel } from './store';
import { NumberCursor, cursorX, invertColumn } from '../../mmi/screens/numentry';

/**
 * Broadcast messages' My channels and Language (Messages > Settings > Broadcast messages with
 * Activation On; refs/hle/msg-bcast-channels, -edit, -language; probes cb1-cb3 in scratch/p).
 *
 * - **My channels** (606): a checkbox list of the channels by title (the code when there is
 *   none), "Empty" (regular 16 px centred at y 56) when there are none; Options / the tick /
 *   Back (no tick while empty). OK ticks or unticks a copy; Back leaves it (the ticks as they
 *   were: msg-bcast-channels/17-relist); Options > Save keeps them and returns to the form.
 *   Options: Save, Delete channel, Edit, Add channel (the first three greyed and the highlight on
 *   Add channel while empty: 03-opts-empty).
 * - **Add channel** / **Edit**: the voice server editor's kind of form (contacts/form.ts): Code (3
 *   digits in a one-line box: msg-bcast-edit/01-code-long) and Title (15 letters, multi-tap Abc,
 *   a two-line box, the title bar the editor's while it is focused: "15 Add channel"). Soft keys
 *   on Code Save / Back (Clear with digits), on Title Options / Back (Clear); Title's Options:
 *   Save, Writing options, Exit. Save with no code: "Enter code" (991); a code already in the list:
 *   "Code already exists" (669); else "Channel added" (929) / "Channel changed" (962) and the
 *   list, the new channel ticked and highlighted.
 * - **Delete channel**: "Delete?" over the options, Yes: "Channel deleted" (963), the list.
 * - The form's My channels: "Empty", the one ticked channel's title, or "%d channels" (680);
 *   Language: "All" (0) or "%d languages" (1109).
 * - **Language** (605): All and the 17 languages (names not in the text tables: drawn as the
 *   captures show them), all ticked on a fresh phone; OK keeps the ticks for the form.
 */

/** the languages' names, in the list's order (msg-bcast-language/02-list .. 09-cesky-off; probe
 *  cb2/08-lang .. 24-l16: they are not in the firmware's text tables) */
export const CB_LANGUAGES = ['Deutsch', 'English', 'Italiano', 'Français', 'Español', 'Nederlands', 'Svenska',
  'Dansk', 'Português', 'Suomi', 'Norsk', 'Ελληνικά', 'Türkçe', 'Magyar', 'Polski', 'Česky', 'Русский'];

/** the form's My channels value */
export function channelsValue(list: Channel[]): string {
  const on = list.filter((c) => c.on);
  if (!on.length) return str(5);
  if (on.length === 1) return channelName(on[0]);
  return str(680).replace('%d', String(on.length));
}

/** the form's Language value */
export function languagesValue(on: boolean[]): string {
  const n = on.filter(Boolean).length;
  return n === CB_LANGUAGES.length ? str(0) : str(1109).replace('%d', String(n));
}

function channelName(c: Channel): string {
  return c.title || c.code;
}

const LINE = 19;
const CURSOR_MAX = 111;
const TITLE_BOX: TextBox = { font: Font.F16B, x: 13, y: 0, rows: 1, fit: 1000, caret: 1000, get color() { return TEXT.color; }, wordDx: -1 };
/** Code: 3 digits (a 4th is not taken: msg-bcast-edit/01-code-long) */
const CODE_MAX = 3;
/** Title: 15 letters (the counter "15 Add channel": msg-bcast-channels/07-title) */
const TITLE_MAX = 15;

/** Code: a one-line box (x 10 to row width - 3 on the value line), digits bold from x 13 */
class CodeField implements FormField {
  lines = 2;
  constructor(public form: ChannelForm, public code = '') {}

  get empty() {
    return !this.code;
  }

  get lsk() {
    return sstr(6);
  }

  get rsk() {
    return this.code ? sstr(9) : sstr(1);
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    text(g, Font.F16, str(887), 5, top + 1, on ? C.hiText : C.text);
    const y = top + LINE + 1;
    if (!on) {
      text(g, Font.F16B, this.code, 13, y, C.text);
      return;
    }
    g.fill(10, y, rowW - 3 - 10 + 1, 16, T.entry);
    text(g, Font.F16B, this.code, 13, y, TEXT.color);
    if (this.form.ed.cursorOn) invertColumn(g, cursorX(Font.F16B, this.code, this.cur.at(this.code), 13), y, 16, T.entry, TEXT.cursor);
  }

  /** the cursor (mmi/screens/numentry.ts: refs/hle/msg-bcast-cursor) */
  cur = new NumberCursor();

  blur() {
    this.cur.reset();
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how !== 'down') return k.length === 1 || k === 'left' || k === 'right';
    if (k.length === 1 && k >= '0' && k <= '9') {
      // a digit past the third is not taken and does not restart the cursor's blink
      // (msg-bcast-edit/01-code-long: the cursor off as the untouched blink has it)
      if (this.code.length < CODE_MAX) {
        this.code = this.cur.insert(this.code, k);
        this.changed();
      }
      return true;
    }
    if (this.cur.move(this.code, k)) {
      this.changed();
      return true;
    }
    if (k === 'rsk' && this.code) {
      const del = () => {
        this.code = this.cur.del(this.code);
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

/** Title: the text in a two-line box (x 10 to row width - 3, rows top + 20 to top + 54), bold
 *  from x 13 on its first line (a title too wide for it: NOT ESTABLISHED, drawn further left as
 *  the voice server's name) */
class TitleField extends NameField {
  lines = 3;
  constructor(form: ChannelForm) {
    super(form, str(76), '');
  }

  get lsk() {
    return sstr(5);
  }

  get rsk() {
    return this.ed.empty ? sstr(1) : sstr(9);
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + LINE + 1;
    if (!on) {
      text(g, Font.F16B, ellipsis(Font.F16B, this.ed.text, rowW - 2 - 13), 13, y, C.text);
      return;
    }
    g.fill(10, y, rowW - 3 - 10 + 1, 2 * LINE - 3, T.entry);
    const w = width(Font.F16B, this.ed.chars.slice(0, this.ed.cursor).join(''));
    this.ed.box = { ...TITLE_BOX, x: Math.min(13, CURSOR_MAX - w), y };
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(10, y, rowW - 3 - 10 + 1, 16);
    drawText(g, this.ed, { first: 0 }, false);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
  }
}

/**
 * Add channel and Edit. Times (ms after the key; msg-bcast-channels frames): the form 11.1 after
 * Add channel's digit (add; Edit 10.9 after the options' move frame: edit), its first blink 510.6
 * after its frame; Title 20.0 after down (title), its blink 506.3 later; "Enter code" 10.3 after
 * Save (nocode), "Code already exists" 11.0 (exists), the form 2017.2 / 2017.6 after them, its
 * blink 506.5 / 506.9 later; "Channel added" 11.5 (save), "Channel changed" 12.4
 * (msg-bcast-edit editsave), the list 713.2 / 720.0 after them.
 */
class ChannelForm extends ContactForm {
  code: CodeField;
  title2: TitleField;

  constructor(public list: ChannelList, public editing: Channel | null) {
    super(editing ? str(103) : str(604), TITLE_MAX, editing?.title ?? '', {});
    this.code = new CodeField(this, editing?.code ?? '');
    this.title2 = new TitleField(this);
    this.name = this.title2;
    this.fields.length = 0;
    this.fields.push(this.code, this.title2);
    this.lag = { enter: 11.1, update: 11.1, resume: 11.1 };
    this.hooks = {
      options: () => (this.field === this.code ? this.save() : this.options()),
      save: () => this.save(),
      cancel: () => this.cancel(),
      end: () => phone.home(),
    };
  }

  enter() {
    super.enter();
    // the first blink 510.6 ms after the form's frame (add)
    this.input.startBlink(510.6 + this.lag.enter - this.lag.update);
  }

  /** Title 20.0 ms after down, with the editor's title bar (title); the blink 506.3 ms after the
   *  field's frame */
  focusOn(i: number) {
    const u = this.lag.update;
    if (this.fields[i] === this.title2) this.lag.update = 20.0;
    super.focusOn(i);
    this.lag.update = u;
    this.input.startBlink(506.3 + (this.fields[i] === this.title2 ? 20.0 - u : 0));
  }

  options() {
    const p: OptionsPopup = new OptionsPopup([str(62), str(317), str(283)].map((t) => ({ text: t })), (path) => {
      if (path[0] === 0) this.save(p);
      else if (path[0] === 1) {
        phone.pop(p);
        phone.push(writingList(this));
      } else {
        phone.pop(p);
        phone.pop(this);
      }
    });
    phone.push(p);
  }

  /** a popup over the form for 2017 ms from its frame, then the form again (its blink restarted) */
  private refuse(s: number, lag: number, over?: Screen) {
    const p = new Popup(ICON.alert, wrap(str(s)), lag + REFUSED_MS - this.lag.resume!, () => {
      if (over) phone.pop(over);
      this.focusOn(this.sel);
      this.input.startBlink(REFUSED_BLINK);
    });
    p.lag = { enter: lag, update: lag };
    phone.push(p);
    sound.dropKeyTone();
    // the error sound as a popup's (msg-bcast-channels nocode: 158.8 ms after Save); "Code
    // already exists" 64 ms sooner (exists: 100.3 after Save; one sample, why NOT ESTABLISHED:
    // the lag is a fit, -54 to -40 ms)
    sound.play('error', { lag: s === 669 ? -47 : 0 });
  }

  save(over?: Screen) {
    this.ed.commit();
    const code = this.code.code;
    if (!code) return this.refuse(991, 10.3, over);
    const all = msgSettings.cbList;
    if (all.some((c) => c.code === code && c !== this.editing)) return this.refuse(669, 11.0, over);
    const title = this.ed.text;
    let at: number;
    if (this.editing) {
      this.editing.code = code;
      this.editing.title = title;
      this.editing.on = true;
      at = all.indexOf(this.editing);
    } else {
      all.push({ code, title, on: true });
      at = all.length - 1;
    }
    touched();
    const lag = this.editing ? 12.4 : 11.5, life = this.editing ? 720.0 : 713.2;
    const d = new Popup(ICON.info, wrap(str(this.editing ? 962 : 929)), lag + life - this.list.lag.enter, () => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      phone.pop(this);
      this.list.reload(at);
    });
    d.lag = { enter: lag, update: lag };
    phone.push(d);
    sound.dropKeyTone();
    sound.play('info');
  }

  /** Back on an empty field: with a change "Save?" (Yes saves, No leaves) */
  cancel() {
    const was = this.editing;
    if (this.code.code === (was?.code ?? '') && this.ed.text === (was?.title ?? '')) return phone.pop(this);
    const q: Question = new Question([str(68)], () => {
      phone.pop(q);
      this.save();
    }, () => {
      phone.pop(q);
      phone.pop(this);
    }, () => phone.home());
    phone.push(q);
  }
}
/** "Enter code" and "Code already exists": the form 2017.2 / 2017.6 ms after their frame, the
 *  cursor's blink 506.5 / 506.9 after the form's */
const REFUSED_MS = 2017.4, REFUSED_BLINK = 506.7;

/** My channels' list */
class ChannelList extends CheckList {
  constructor(public done: () => void) {
    super(str(606), [], [], sstr(5), () => this.options(), false, { lag: { enter: 4.9, update: 6.3, resume: 11.0 } });
    this.keys = [sstr(5), sstr(1)];
    this.reload(0);
  }

  reload(sel: number) {
    const all = msgSettings.cbList;
    this.rows = all.map((c) => ({ text: channelName(c) }));
    this.ticked = all.map((c) => c.on);
    this.sel = Math.min(sel, Math.max(0, this.rows.length - 1));
    if (this.sel < this.topRow) this.topRow = this.sel;
    if (this.sel >= this.topRow + 5) this.topRow = this.sel - 4;
    this.centre = this.rows.length ? CENTRE : undefined;
    phone.invalidate();
  }

  paint(g: Gfx) {
    super.paint(g);
    if (!this.rows.length) {
      const e = str(5);
      text(g, Font.F16, e, (W - width(Font.F16, e)) >> 1, 56, C.text);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'ok' && !this.rows.length) return;
    super.key(k, how);
  }

  options() {
    const none = !this.rows.length;
    const p: OptionsPopup = new OptionsPopup([str(62), str(659), str(103), str(604)].map((t, i) => ({ text: t, greyed: none && i < 3 })), (path) => {
      const i = path[0];
      if (i === 0) {
        // Save: the ticks kept, the form 328.3 ms after the key (msg-bcast-channels listsave)
        msgSettings.cbList.forEach((c, k) => (c.on = this.ticked[k]));
        touched();
        this.sel = 0;
        this.topRow = 0;
        after(LIST_SAVE_MS, () => {
          phone.pop(p);
          phone.pop(this);
          this.done();
        });
      } else if (i === 1) {
        const c = msgSettings.cbList[this.sel];
        const q: Question = new Question([str(4)], () => {
          phone.pop(q);
          msgSettings.cbList.splice(msgSettings.cbList.indexOf(c), 1);
          touched();
          // "Channel deleted" 6.2 ms after Yes, the list 720.1 after it (deleted)
          const d = new Popup(ICON.info, wrap(str(963)), 6.2 + 720.1 - this.lag.resume!, () => {
            phone.pop(d);
            phone.pop(p);
            this.reload(this.sel);
          });
          d.lag = { enter: 6.2, update: 6.2 };
          phone.push(d);
          sound.play('info');
        }, () => phone.pop(q));
        phone.push(q);
      } else if (i === 2) {
        phone.pop(p);
        phone.push(new ChannelForm(this, msgSettings.cbList[this.sel]));
      } else {
        phone.pop(p);
        phone.push(new ChannelForm(this, null));
      }
    });
    if (none) p.sel = 3;
    phone.push(p);
  }
}
const CENTRE = MASK.tick;
/** the form 328.3 ms after Options > Save's key (a flash write), its 17.0 of it */
const LIST_SAVE_MS = 328.3 - 17.0;

/** My channels from the form's field (msg-bcast-channels open: the list 4.9 ms after OK) */
export function openChannels(done: () => void) {
  // kept for the session: Back and reopening keep the highlight (msg-bcast-channels/17-relist);
  // Options > Save brings it back to the first row (19-list-again)
  channels ??= new ChannelList(done);
  channels.done = done;
  channels.reload(channels.sel);
  phone.push(channels);
}
let channels: ChannelList | null = null;

/** Language: the checklist with All (msg-bcast-language open: 12.4 ms after OK); OK hands the
 *  ticks to the form (16.1 ms after the key: ok) */
export function openLanguages(on: boolean[], done: (on: boolean[]) => void) {
  const ticked = [on.every(Boolean), ...on];
  const l: CheckList = new CheckList(str(605), [str(0), ...CB_LANGUAGES], ticked, sstr(4), (t) => {
    phone.pop(l);
    done(t.slice(1));
  }, true, { lag: { enter: 12.4, update: 6.3, resume: 16.1 } });
  l.keys = [sstr(4), sstr(1)];
  // the box at x 2, the names at x 22 (msg-bcast-language/02-list)
  l.markX = 2;
  l.markText = 22;
  phone.push(l);
}
