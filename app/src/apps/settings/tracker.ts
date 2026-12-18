import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { ellipsis, K, Marquee, scrollThumb } from '../../mmi/chrome';
import { TextViewer } from '../../mmi/screens/viewer';
import { T } from '../../mmi/theme';
import { BoxField, FormScreen, label, PickerField, type FormField } from '../../mmi/screens/form';
import { ICON, Popup, POPUP_MS, Question } from '../../mmi/screens/popup';
import { OptionsPopup } from '../../mmi/screens/options';
import { drawBadge, badgeOf, TextInput, type EditorHost } from '../../mmi/screens/editor';
import { writingList } from '../../mmi/screens/writing';
import { drawText, TEXT, type TextBox, type TextEditor, writingLang } from '../../text/editor';
import { TextBoxField } from '../messages/settings';
import { NumberRows } from '../messages/numrows';
import { afterSaved, Chain, popupSound, withPassword } from './security';
import { settings } from './store';
import { sound } from '../../sound';

/**
 * Security > Mobile tracker (wave 2K; refs/hle/settings-security-tracker, and wave 3C's
 * -tracker-recipients, -tracker-sender): the phone password first (with none yet: a new one,
 * "New password saved", and the form 3026.4 ms after that popup), then a form: Mobile tracker
 * (Off / On), Recipients ("Empty", or the numbers joined by ";"), Sender and Message; with Off the
 * last three are greyed and skipped. Save / Back. Save with On and no recipient: "No recipient"
 * (+11.4 ms), then the form with Recipients focused (+2034.6); else "Saved" and the Security list.
 * Back or End with changes: "Save?".
 *
 * - Recipients: OK opens the two-row editor (messages/numrows.ts); its OK saves into the form,
 *   asking "Enter country code?" (856) first when a number has no "+": Yes goes back to that
 *   number, No keeps them (-tracker-recipients ask, yes, ask2, no).
 * - Sender: a text field of 15 letters (multi-tap Abc), the editor's title bar while focused
 *   ("15 Mobile tracker" scrolling, the badge), Options: Save, Writing options, Exit.
 * - Message: the firmware's "Keep this message" (623), fixed (OK saves the form): drawn as
 *   SOS's Message (messages/settings.ts TextBoxField: -tracker-sender/08-message, 09-up).
 *
 * What the tracker does when another SIM is put in (an SMS to the recipients) is not reachable:
 * the test SIM never changes.
 */

const LINE = 19;

/** Recipients: a value box (focused, the bevelled box) whose OK opens the editor */
class RecipientsField extends BoxField {
  constructor(public form: TrackerForm) {
    super(str(562), () => (form.recipients.length ? form.recipients.join(';') : str(5)));
    this.lsk = sstr(6);   // the form's Save (05-recipients)
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down' || k !== 'ok') return false;
    this.form.openRecipients();
    return true;
  }

  greyed() {
    return !this.form.on;
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    if (this.form.on) return super.paint(g, top, on, rowW);
    label(g, this.label, top, false, true, rowW);
    text(g, Font.F16B, this.value(), 13, top + LINE + 1, K.grey);
  }
}

/** the Sender's 15 letters (the counter "15 Mobile tracker": -tracker-sender/01-sender) */
const SENDER_MAX = 15;
const SENDER_BOX: TextBox = { font: Font.F16B, x: 13, y: 0, rows: 1, fit: 1000, caret: 1000, get color() { return TEXT.color; }, wordDx: -1 };
/** the cursor's furthest place in the box (the contact form's 111 less the scroll bar's 3: a
 *  GUESS, no sender long enough was typed) */
const CURSOR_MAX = 108;

/** Sender: the label regular at (5, top + 1); focused a black box from x 10 to row width - 3 on
 *  the value line with the text bold 16 px from x 13 (0xDF1B) and the cursor; unfocused the text
 *  bold at x 13 (-tracker-sender/03-typed, 09-up) */
class SenderField implements FormField {
  lines = 2;
  constructor(public form: TrackerForm) {}

  get ed(): TextEditor {
    return this.form.ed;
  }

  greyed() {
    return !this.form.on;
  }

  get lsk() {
    return sstr(5);
  }

  get rsk() {
    return this.ed.empty ? sstr(1) : sstr(9);
  }

  focus() {
    this.ed.cursorOn = true;
    this.form.input.startBlink(this.form.blinkFirst);
  }

  blur() {
    this.ed.commit();
    this.form.input.stopBlink();
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    const grey = !this.form.on;
    text(g, Font.F16, str(626), 5, top + 1, grey ? K.grey : on ? T.hiText : T.text);
    const y = top + LINE + 1;
    if (!on) {
      text(g, Font.F16B, ellipsis(Font.F16B, this.ed.text, rowW - 2 - 13), 13, y, grey ? K.grey : T.text);
      return;
    }
    g.fill(10, y, rowW - 3 - 10 + 1, 16, T.entry);
    const w = width(Font.F16B, this.ed.chars.slice(0, this.ed.cursor).join(''));
    this.ed.box = { ...SENDER_BOX, x: Math.min(13, CURSOR_MAX - w), y };
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(10, y, rowW - 3 - 10 + 1, 16);
    drawText(g, this.ed, { first: 0 }, false);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how === 'down' && k === 'lsk') {
      this.form.senderOptions();
      return true;
    }
    return this.form.input.key(k, how);
  }
}

const SENDER_FOCUS = 22.9;

/** the title's place between the counter and the badge (as the contact form's: x 31, 67 wide) */
const TITLE_X = 31, TITLE_W = 67;

class TrackerForm extends FormScreen implements EditorHost {
  on = settings.tracker.on;
  recipients = settings.tracker.recipients.slice();
  input: TextInput;
  sender: SenderField;
  changed = false;
  readonly titleMarquee = new Marquee();
  /** the sender's first blink 508.4 ms after its focus frame (-tracker-sender sender, up 505.6),
   *  each blink drawn 12.5 ms after its timer */
  blinkFirst = SENDER_FOCUS + 507.0 - 12.5;

  constructor() {
    const fields: FormField[] = [];
    super(str(884), fields, { keys: [sstr(6), sstr(1)], lag: { enter: 17.1, update: 12.5 } });
    this.input = new TextInput({ lang: writingLang(), max: SENDER_MAX, box: SENDER_BOX, t9: false, kase: 'Ab' }, this, false);
    for (const ch of settings.tracker.sender) this.input.ed.put(ch);
    this.sender = new SenderField(this);
    fields.push(
      new PickerField(str(884), [str(45), str(46)], this.on ? 1 : 0, (i) => {
        this.on = i === 1;
        this.changed = true;
      }),
      new RecipientsField(this),
      this.sender,
      new TextBoxField(str(176), () => str(623), () => !this.on),
    );
    this.opts.save = () => this.save();
    this.opts.back = () => this.leaveForm();
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  restartBlink() {
    this.input.restartBlink();
  }

  /** the sender focused: the form 22.9 ms after up or down (-tracker-sender sender 23.1, up 22.7:
   *  the editor's title bar), else 12.5 */
  focusOn(i: number) {
    const lag = this.fields[i] === this.sender ? SENDER_FOCUS : 12.5;
    this.lag.update = lag;
    super.focusOn(i);
    this.lag.update = 12.5;
    this.startTitle(lag);
  }

  /** on top again with the sender focused: 25.4 ms (-tracker-sender opts-back), else 17.1 */
  resume() {
    this.lag.resume = this.field === this.sender ? 25.4 : 17.1;
    super.resume();
    // the cursor's first blink 510.1 ms after that frame (opts-back)
    if (this.field === this.sender) {
      this.ed.cursorOn = true;
      this.input.startBlink(25.4 + 510.1 - 12.5);
    }
    this.startTitle(this.lag.resume ?? this.lag.enter);
  }

  leave() {
    super.leave();
    this.input.stopBlink();
    this.titleMarquee.stop();
  }

  /** the title scrolls while the sender is focused (as the contact form's name) */
  private startTitle(drawn: number) {
    if (this.field === this.sender && width(Font.F16B, this.title) > TITLE_W)
      this.titleMarquee.start(width(Font.F16B, this.title), TITLE_W, drawn - 10.9, () => phone.top === this);
    else this.titleMarquee.stop();
  }

  paint(g: Gfx) {
    super.paint(g);
    if (this.field !== this.sender) return;
    // the editor's title bar: the letters left (centred on x 14), the title, the badge
    g.fill(0, 0, W, 16, C.menuBg);
    const n = String(this.ed.left);
    text(g, Font.F16B, n, 14 - (width(Font.F16B, n) >> 1), 0, C.text);
    const w = width(Font.F16B, this.title);
    if (w <= TITLE_W) text(g, Font.F16B, this.title, (W - w) >> 1, 0, C.text);
    else {
      g.clip(TITLE_X, 0, TITLE_W, 16);
      text(g, Font.F16B, this.title, TITLE_X + this.titleMarquee.pos, 0, C.text);
      g.unclip();
    }
    drawBadge(g, badgeOf(this.ed));
  }

  /** the Sender's Options: Save, Writing options, Exit (-tracker-sender/05-opts; Exit leaves as
   *  Back does: NOT ESTABLISHED) */
  senderOptions() {
    const p: OptionsPopup = new OptionsPopup([str(62), str(317), str(283)].map((t) => ({ text: t })), (path) => {
      phone.pop(p);
      if (path[0] === 0) this.save();
      else if (path[0] === 1) phone.push(writingList(this));
      else this.leaveForm();
    });
    phone.push(p);
  }

  openRecipients() {
    // the editor 21.3 ms after OK (-tracker-recipients open)
    const ed: NumberRows = new NumberRows(this.recipients, {
      count: 2, labelX: 5, boxX: 26, contacts: 358, okSaves: true, emptyKey: sstr(2),
      save: (nums) => {
        const bare = nums.findIndex((n) => !n.startsWith('+'));
        const keep = () => {
          this.recipients = nums;
          this.changed = true;
          phone.pop(ed);
        };
        if (bare < 0) return keep();
        // "Enter country code?" (Yes: back to that number; No: kept): -tracker-recipients ask
        // the question 140.0 ms after OK (-tracker-recipients ask, ask2: the numbers are checked
        // first); No: the form 17.0 ms after the key (no)
        const q: Question = new Question(wrapQ(str(856)), () => {
          phone.pop(q);
          ed.moveTo(ed.nums.indexOf(nums[bare]));
        }, () => {
          phone.pop(q);
          keep();
        }, () => phone.home());
        // the editor stays in front (its cursor blinks) until the question is drawn; OK's key
        // tone is asked for then (277.1 ms after OK: -tracker-recipients ask)
        sound.cancelKeyTone();
        after(140.0 - 10.7, () => {
          phone.push(q);
          sound.keyTone('ok');
        });
      },
    });
    phone.push(ed);
  }

  get dirty(): boolean {
    return this.changed || this.ed.text !== settings.tracker.sender;
  }

  save() {
    this.ed.commit();
    if (this.on && !this.recipients.length) {
      const p = new Popup(ICON.alert, [str(591)], POPUP_MS, () => this.focusOn(1));
      p.lag = { enter: 11.4, update: 11.4 };
      phone.push(p);
      return popupSound(ICON.alert);
    }
    if (this.on) {
      // switching it on: the warning first (990, 15.9 ms after the key), Accept keeps it
      // ("Activated" (415) 161.8 ms after the key, the flash written first), Reject turns it off
      // in the form (+15.9) (-tracker-recipients warning, reject, accept)
      phone.push(new WarningPage(() => after(150.4, () => this.keep(str(415), true)), () => {
        this.on = false;
        (this.fields[0] as PickerField).index = 0;
        this.changed = true;
        this.focusOn(0);
      }));
      return;
    }
    this.keep(str(69));
  }

  /** kept: "Saved" or "Activated", then the Security list. "Activated"'s info sound is asked for
   *  as it is pushed (305.9 ms after Accept, the key's tone cut short before it: -tracker-recipients
   *  accept; the cut is not modelled) */
  private keep(msg: string, now = false) {
    settings.tracker = { on: this.on, recipients: this.recipients.slice(), sender: this.ed.text };
    const p = new Popup(ICON.info, [msg], POPUP_MS, () => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      phone.pop(this);
    });
    p.lag = { enter: 11.4, update: 11.4 };
    phone.push(p);
    if (now) sound.play('info');
    else popupSound(ICON.info);
  }

  leaveForm() {
    if (!this.dirty) return phone.pop(this);
    phone.push(new Question([str(68)], () => this.save(), () => phone.pop(this), () => phone.pop(this)));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'end' && this.dirty) return this.leaveForm();
    super.key(k, how);
  }
}

/**
 * The tracker's warning (990) before it is switched on (-tracker-recipients/21-warning,
 * 24-scroll, 25-scroll-end): the title bar, a white page (x 0-124, rows 17-111) with the text in
 * regular 16 px black at x 2, lines 16 apart from y 17, wrapped to x 125, scrolling a line at a
 * time as a text page does (on the key's release); the thumb at x 126 on the background; Accept /
 * Reject.
 */
class WarningPage extends TextViewer {
  constructor(public accept: () => void, public reject: () => void) {
    super(str(884), [str(990)], { font: Font.F16, x: 2, thumb: 126, ok: false });
  }

  paint(g: Gfx) {
    menuFrame(g, this.title, sstr(17), sstr(20), true);
    g.fill(0, 17, 125, 95, C.white);
    // a line too long (Polish "osobowe użytkownika", its space a non-breaking one) is clipped at
    // the page's edge (refs/hle-pl/settings-security-tracker-recipients/21-warning)
    g.clip(0, 17, 125, 95);
    for (let k = 0; k < 5 && this.top + k < this.lines.length; k++)
      text(g, Font.F16, this.lines[this.top + k], 2, 17 + 16 * k, C.black);
    g.unclip();
    scrollThumb(g, this.top, 5, this.lines.length, 17, 95, K.thumb, 126);
  }

  /** opening 15.9 ms after the key (-tracker-recipients warning) */
  lag = { enter: 15.9, update: 10.6 } as { enter: number; update: number; resume?: number };

  key(k: Key, how: 'down' | 'up' | 'long') {
    // it scrolls on the press, 10.6 ms after it (-tracker-recipients scroll), not on the release
    // as the Help pages
    if (how === 'down' && (k === 'down' || k === 'up')) {
      const t = Math.max(0, Math.min(Math.max(0, this.lines.length - 5), this.top + (k === 'down' ? 1 : -1)));
      if (t !== this.top) {
        this.top = t;
        phone.invalidate();
      }
      return;
    }
    if (how === 'up' && (k === 'down' || k === 'up')) return;
    // "Activated" is drawn over the page, which goes with it (-tracker-recipients/26-accept)
    if (how === 'down' && k === 'lsk') return this.accept();
    if (how === 'down' && k === 'rsk') {
      phone.pop(this);
      return this.reject();
    }
    super.key(k, how);
  }
}

/** the question's text in one line when it fits (856 is "Enter country code?" in English, two
 *  lines in Polish) */
function wrapQ(s: string): string[] {
  return s.split('\n');
}

function form() {
  return new TrackerForm();
}

export function mobileTracker() {
  const c = new Chain();
  c.emptyKey = sstr(1);   // "Phone password" with Back (12-again)
  withPassword(c, (created) => {
    // the form 135.9 ms after the phone password's OK (-tracker again-ok)
    after(created ? afterSaved(3026.4) + 12.4 - 17.1 : 135.9 - 17.1, () => {
      if (!c.alive()) return;
      c.end();
      phone.push(form());
    });
  });
}
