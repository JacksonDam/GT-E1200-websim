import { str } from '../../gfx/res';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { after, cancel as cancelTimer, time } from '../../system/clock';
import { ICON, Popup, Question, wrap } from '../../mmi/screens/popup';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { sound } from '../../sound';
import { stores, PHONE_NAME_MAX, type Contact, type NumberType, type Storage } from '../../model/stores';
import { SIM_ADN, SIM_NAME_MAX } from '../../model/sim';
import { ContactForm, NameField, NumberField, RingtoneField, ShareField } from './form';
import { RadioList } from '../../mmi/screens/list';
import { RINGTONES } from '../settings/profiles';
import { sstr } from '../../gfx/res';
import { orderByType, book } from './book';
import { TYPE_ICONS } from './list';
import { typeName } from './view';

/** Caller ringtone's icon (contacts-create/15-add-details) */
const RINGTONE_ICON = 'cla/25bca4';

/**
 * Creating and editing contacts (contacts-create, contacts-create-ask, contacts-sim, contacts-
 * edit): the form for the memory the contact goes to, its Options, and saving.
 */

/** the info popups' sound lag (a popup's sound is asked for once it is drawn) */
const POPUP_SOUND = 12.4;

/** Saving to the phone: "Saved" 172.1 ms after the key, the screen below it 720.2 ms after the
 *  popup (contacts-create save); to the SIM: "Saved to SIM" and the records used, 113.4 ms after
 *  OK, the screen below 2015.0 ms later (contacts-sim save). From "Save?"'s Yes or OK: "Saved"
 *  277.0 ms after the key, the screen below 716.2 later (contacts-create-ask ok). The popups'
 *  lives are those less the Contacts menu's drawing time (10.8 ms). */
const SAVE_PHONE = 172.1, SAVED_PHONE_MS = 720.2 - 10.8, SAVE_SIM = 113.4, SAVED_SIM_MS = 2015.0 - 10.8;
const SAVE_ASKED = 277.0, SAVED_ASKED_MS = 716.2 - 10.8;
/** the "Save?" that End raised: "Saved" 23.5 ms after Yes, the screen below 712.7 ms later
 *  (contacts-create-ask yes; why it is so much sooner than after Cancel's is NOT ESTABLISHED) */
const SAVE_ENDED = 23.5, SAVED_ENDED_MS = 712.7 - 10.8;
/** Edit's Save (a SIM contact): "Saved" 67.8 ms after OK, the contact's view 718.4 ms after it
 *  (contacts-edit save); the view is drawn in that time */
const SAVE_EDIT = 67.8, SAVED_EDIT_MS = 718.4;

/** where Create contact saves: the Management setting (Always ask opens "Save to" first) */
export function createContact(number = '', done?: () => void) {
  // the memory new contacts go to is full: "SIM contact list full. Delete some items" (778) or
  // "Phone contact list full. ..." (431), alert, Delete / Back, no time-out, 14.3 ms after the
  // menu's move frame; Back closes it (+10.5) (wave 3B: refs/hle/cross-full). NOT ESTABLISHED:
  // Delete (nothing done); with Always ask (the full memory's row chosen)
  if (book.saveTo !== 'ask' && full(book.saveTo)) return phone.push(new FullPopup(book.saveTo));
  if (book.saveTo === 'ask') {
    // the form opens over "Save to", and Cancel returns to it (contacts-save-ask/04-back); after
    // a save both close (a GUESS: not captured)
    const l: ListScreen = saveToList((where) => phone.push(contactForm(where, number, () => {
      phone.pop(l);
      done?.();
    })));
    phone.push(l);
  } else phone.push(contactForm(book.saveTo, number, done));
}

import { ListScreen } from '../../mmi/screens/list';

function full(where: Storage): boolean {
  const c = stores.capacity('contacts', where);
  return c.used >= c.total;
}

/** the full memory's popup: its text's lines as written (a new line in the string), each wrapped */
class FullPopup extends Popup {
  lag = { enter: 14.3, update: 14.3, resume: 10.5 };
  constructor(where: Storage) {
    super(ICON.alert, str(where === 'sim' ? 778 : 431).split('\n').flatMap((l) => wrap(l)), 0);
    this.keys = [sstr(10), sstr(1)];
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'rsk') {
      phone.pop(this);
      phone.invalidate(10.5);
    } else if (k === 'end') phone.home();
  }
}

/** "Save to": Phone, SIM (a numbered list) */
export function saveToList(chosen: (where: Storage) => void): ListScreen {
  // 8.8 ms after the Contacts menu's highlight (contacts-save-ask ask)
  return new ListScreen(str(585), [str(88), str(559)], (i) => chosen(i === 0 ? 'phone' : 'sim'), { lag: { enter: 8.8, update: 7.6 } });
}

/** The Create contact form for a memory: the phone's (Name, Mobile, Telephone, Share contact)
 *  or the SIM's (Name of 14, Number). */
export function contactForm(where: Storage, number = '', done?: () => void, edit?: Contact,
                            typed?: { type: NumberType; copy?: Contact }): ContactForm {
  where = edit ? edit.storage : where;
  const title = edit || typed?.copy ? str(103) : str(545);
  const f: ContactForm = new ContactForm(title, where === 'sim' ? SIM_NAME_MAX : PHONE_NAME_MAX, edit?.name ?? typed?.copy?.name ?? '', {
    options: () => formOptions(f, where, edit, done),
    save: () => save(f, where, edit, done),
    cancel: () => cancel(f, where, edit, done),
    // End with something typed asks "Save?" too (contacts-create-ask end); with nothing, home
    // (a GUESS: not captured)
    end: () => (f.blank ? phone.home() : cancel(f, where, edit, done, true)),
  });
  if (where === 'sim') f.add(new NumberField(f, 'sim', edit ? edit.numbers[0]?.number ?? '' : number));
  else if (edit) {
    // by type, the default (the first) keeping its star (wave 3B: cross-log-create update-form)
    for (const n of orderByType(edit.numbers)) {
      const x = new NumberField(f, n.type, n.number);
      f.add(x);
      if (n === edit.numbers[0]) f.defaultNumber = x;
    }
    if (edit.ringtone) {
      const r = new RingtoneField();
      r.file = edit.ringtone;
      f.add(r);
    }
    // and Share contact (cross-log-create update-form: the thumb of eight lines)
    f.add(new ShareField());
  } else if (typed) {
    // a number of a chosen type (Copy to phone, the dialler's Create contact): Mobile and
    // Telephone as always, the number under its type, that field the default (contacts-copy:
    // Fax or Etc. are added after Telephone, a GUESS)
    const fields = (['mobile', 'telephone'] as NumberType[]).map((t) => new NumberField(f, t, t === typed.type ? number : ''));
    if (typed.type === 'fax' || typed.type === 'etc') fields.push(new NumberField(f, typed.type, number));
    for (const x of fields) f.add(x);
    f.defaultNumber = fields.find((x) => x.type === typed.type);
    f.add(new ShareField());
  } else {
    f.add(new NumberField(f, 'mobile', number));
    f.add(new NumberField(f, 'telephone'));
    f.add(new ShareField());
  }
  if (where === 'sim') f.lag = { ...f.lag, enter: 23.8 };   // contacts-sim open
  // Edit: the form 22.3 ms after the Options' highlight, the first blink 504.0 after it
  // (contacts-edit open)
  if (edit) {
    f.lag = { ...f.lag, enter: 22.3 };
    f.firstBlink = 504.0;
  }
  return f;
}

/** the form's Options, by the focused field (contacts-create, contacts-sim): the name: Save, Add
 *  symbol, Writing options, (the phone's) Add details, Exit; a number: Save, (the phone's) Add
 *  details, Delete details, Change type, Exit */
function formOptions(f: ContactForm, where: Storage, edit: Contact | undefined, done?: () => void) {
  // Save keeps the popup up: "Saved" comes over it (contacts-create/21-saving)
  const rows: Array<[Option, () => void]> = [[{ text: str(62) }, () => save(f, where, edit, done)]];
  const field = f.field;
  if (field instanceof NameField) {
    rows.push([{ text: str(576) }, () => phone.push(new SymbolPicker(f))]);
    rows.push([{ text: str(317) }, () => phone.push(writingList(f))]);
    if (where === 'phone') rows.push([{ text: str(740) }, () => addDetails(f)]);
  } else if (field instanceof NumberField && where === 'phone') {
    rows.push([{ text: str(740) }, () => addDetails(f)]);
    rows.push([{ text: str(748) }, () => deleteDetails(f, field)]);
    rows.push([{ text: str(742) }, () => changeType(field)]);
  } else if (field instanceof ShareField) {
    // Share contact: Save, Add details only (contacts-copy save)
    rows.push([{ text: str(740) }, () => addDetails(f)]);
  }
  if (!(field instanceof ShareField)) rows.push([{ text: str(283) }, () => leave(f)]);
  const p: OptionsPopup = new OptionsPopup(rows.map((r) => r[0]), (path) => {
    if (path[0] !== 0) phone.pop(p);
    rows[path[0]][1]();
  });
  phone.push(p);
}

/** Add details (contacts-create add-details): Mobile, Telephone, Fax, Etc., Caller ringtone, each
 *  with its icon, no numbers; Back returns to the form */
function addDetails(f: ContactForm) {
  const types: NumberType[] = ['mobile', 'telephone', 'fax', 'etc'];
  const l = new ListScreen(str(740), [
    ...types.map((t) => ({ text: typeName(t), icon: TYPE_ICONS[t] })),
    { text: str(544), icon: RINGTONE_ICON },
  ], (i) => {
    if (i === 4) return ringtoneList(f, l);
    if (i < 4) {
      // the new number goes after the numbers, before Share contact, and is focused
      // (contacts-details fax)
      phone.pop(l);
      const at = f.fields.findIndex((x) => x instanceof ShareField);
      const k = at < 0 ? f.fields.length : at;
      f.fields.splice(k, 0, new NumberField(f, types[i]));
      f.focusOn(k);
    }
  }, { mark: 'none' });
  phone.push(l);
}

/**
 * Caller ringtone (wave 3B, refs/hle/cross-ringtone): "Ringtone" (1 Default melodies, 9.3 ms
 * after Select), then "Default melodies", the nine files by name as radio rows with none chosen
 * (18.5 ms after Select), each previewed as in a profile's Call ringtone list (the highlighted one
 * 374 ms after the list opens or the highlight moves); Select marks it (+10.4) and the form shows a
 * Caller ringtone field after the numbers, before Share contact, focused (+26.6).
 */
function ringtoneList(f: ContactForm, details: ListScreen) {
  const r: ListScreen = new ListScreen(str(547), [str(43)], () => {
    let timer = 0;
    const preview = () => {
      cancelTimer(timer);
      sound.cancelPending();
      if (sound.playing()) sound.stop({ start: time() + PREVIEW_STOP });
      timer = after(PREVIEW_AFTER, () => sound.play(RINGTONES[m.sel][0]));
    };
    const stop = () => {
      cancelTimer(timer);
      sound.cancelPending();
      if (sound.playing()) sound.stop({ start: time() + PREVIEW_STOP });
    };
    const m: RadioList = new RadioList(str(43), RINGTONES.map(([, t]) => t), -1, (j) => {
      stop();
      m.chosen = j;
      phone.invalidate(10.4);
      after(10.4, () => {
        phone.flush();
        let field = f.fields.find((x): x is RingtoneField => x instanceof RingtoneField);
        if (!field) {
          field = new RingtoneField();
          const at = f.fields.findIndex((x) => x instanceof ShareField);
          f.fields.splice(at < 0 ? f.fields.length : at, 0, field);
        }
        field.file = RINGTONES[j][1];
        while (phone.top !== f && phone.stack.includes(f)) phone.pop();
        f.focusOn(f.fields.indexOf(field));
      });
    }, { keys: [sstr(7), sstr(1)], start: 0, lag: { enter: 18.5, update: 10.0, resume: 10.8 } });
    const key = m.key.bind(m);
    m.key = (k: Key, how: 'down' | 'up' | 'long') => {
      if (how === 'down' && (k === 'up' || k === 'down')) {
        sound.cancelKeyTone();
        key(k, how);
        return preview();
      }
      if (how === 'down' && (k === 'rsk' || k === 'end')) stop();
      key(k, how);
    };
    phone.push(m);
    preview();
  }, { lag: { enter: 9.3, update: 7.6 } });
  void details;
  phone.push(r);
}
/** the profiles' preview timing (apps/settings/profiles.ts: 374 ms after the key; stopped 85 ms
 *  after the key that leaves) */
const PREVIEW_AFTER = 374, PREVIEW_STOP = 85;

/** Change type: "Select type" (Mobile, Telephone, Fax, Etc.) on the number's type; Select gives
 *  the field that type, where it is (contacts-details changed) */
function changeType(field: NumberField) {
  const l = typeList((t) => {
    phone.pop(l);
    field.type = t;
    phone.invalidate();
  });
  l.title = str(738);
  l.sel = Math.max(0, ['mobile', 'telephone', 'fax', 'etc'].indexOf(field.type));
  phone.push(l);
}

/** Delete details: the number's field goes, the one before it is focused (contacts-details
 *  deleted) */
function deleteDetails(f: ContactForm, field: NumberField) {
  const i = f.fields.indexOf(field);
  if (i < 0) return;
  f.fields.splice(i, 1);
  if (f.defaultNumber === field) f.defaultNumber = undefined;
  // laid out again: the focused field at the bottom of the view (07-deleted: from the name's
  // value line)
  f.sel = Math.max(0, i - 1);
  f.topLine = 0;
  f.focusOn(f.sel);
}

/** close the form, back to what opened it (`done` after a save) */
function leave(f: ContactForm, done?: () => void) {
  // `done` may open a screen in front (an edit's view): then the form and what is over it go
  // without a frame of their own (contacts-edit save: "Saved", then the view)
  const n = phone.stack.length;
  done?.();
  const front = phone.stack.length > n ? phone.top : null;
  if (front) {
    const i = phone.stack.indexOf(f), j = phone.stack.indexOf(front);
    for (const s of phone.stack.slice(i, j)) phone.pop(s);
    return;
  }
  while (phone.stack.includes(f) && phone.top !== f) phone.pop();
  phone.pop(f);
}

/** Cancel on an empty field: leave, or with something typed, "Save?" (contacts-create-ask: Yes
 *  and OK save, No and End leave without saving) */
function cancel(f: ContactForm, where: Storage, edit: Contact | undefined, done?: () => void, ended = false) {
  if (f.blank) return leave(f);
  // No after End's question goes home, as End does (wave 3B: refs/hle/cross-log-number create-no,
  // the idle screen)
  const q = new SaveQuestion(() => save(f, where, edit, done, ended ? 'ended' : 'asked'), ended ? () => phone.home() : () => leave(f));
  // it frames 10.8 ms after End, 14.5 ms after Cancel (contacts-create-ask end, ask)
  q.lag = ended ? { enter: 10.8, update: 10.8 } : { enter: 14.5, update: 14.5 };
  phone.push(q);
}

/** "Save?": Yes (or OK) saves with the question still up, "Saved" coming over it
 *  (contacts-create-ask yes: no frame between them); No and End leave without saving */
class SaveQuestion extends Question {
  constructor(yes: () => void, no: () => void) {
    super([str(68)], yes, no, no);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'lsk' || k === 'ok')) this.yes();
    else super.key(k, how);
  }
}

/** Save: the contact into its memory, then the popup, then back */
function save(f: ContactForm, where: Storage, edit: Contact | undefined, done: (() => void) | undefined,
              asked: false | 'asked' | 'ended' = false) {
  if (f.copying) return saveCopy(f, done);
  if (f.blank) return leave(f);
  f.ed.commit();
  const fields = f.fields.filter((x): x is NumberField => x instanceof NumberField && !!x.number);
  // the default number first (it is the one the list shows and calls)
  fields.sort((a, b) => (b === f.defaultNumber ? 1 : 0) - (a === f.defaultNumber ? 1 : 0));
  const numbers = fields.map((n) => ({ type: (n.type === 'sim' || n.type === 'own' ? 'mobile' : n.type) as NumberType, number: n.number }));
  const share = f.fields.find((x) => x instanceof ShareField) as ShareField | undefined;
  void share;
  const ring = f.fields.find((x): x is RingtoneField => x instanceof RingtoneField);
  const c = { name: f.ed.text, numbers, ...(ring ? { ringtone: ring.file } : {}) };
  const sim = where === 'sim';
  const wait = edit ? SAVE_EDIT : sim ? SAVE_SIM : asked === 'asked' ? SAVE_ASKED : asked === 'ended' ? SAVE_ENDED : SAVE_PHONE;
  const ms = edit ? SAVED_EDIT_MS : sim ? SAVED_SIM_MS : asked === 'asked' ? SAVED_ASKED_MS : asked === 'ended' ? SAVED_ENDED_MS : SAVED_PHONE_MS;
  after(wait, () => {
    if (edit) stores.updateContact(edit.id, c);
    else stores.addContact(where, c);
    // the count as "%3d/%d": "  1/250" (contacts-sim/08-saving: "1/250" 4 px right of centred;
    // the format is a GUESS that fits it)
    const lines = sim && !edit ? [str(1103), `${String(stores.capacity('contacts', 'sim').used).padStart(3, ' ')}/${SIM_ADN}`] : [str(69)];
    const p = new Popup(ICON.info, lines, ms, () => leave(f, done));
    p.lag = { enter: 0, update: 0 };
    phone.push(p);
    sound.play('info', { lag: POPUP_SOUND });
  });
}

export type { Screen };

/** The "Type" list (Copy to phone; the dialler's Create contact): Mobile, Telephone, Fax, Etc.
 *  with their icons, Select / Back (contacts-copy type: 10.0 ms after its key) */
export function typeList(chosen: (t: NumberType) => void): ListScreen {
  const types: NumberType[] = ['mobile', 'telephone', 'fax', 'etc'];
  return new ListScreen(str(435), types.map((t) => ({ text: typeName(t), icon: TYPE_ICONS[t] })), (i) => chosen(types[i]),
    { mark: 'none', lag: { enter: 10.0, update: 7.6 } });
}

/** a number from elsewhere (the dialler's Options > Create contact): its type, then the phone's
 *  form with the number under it */
export function createWithNumber(number: string) {
  const l: ListScreen = typeList((t) => {
    const f = contactForm('phone', number, () => phone.pop(l), undefined, { type: t });
    f.lag = { ...f.lag, enter: 24.0 };
    phone.push(f);
  });
  phone.push(l);
}

/** Copy to phone (a SIM contact): its number's type, then the phone's form titled "Edit" with the
 *  name and the number (contacts-copy: the form 24.0 ms after Select, its blink 509.9 later);
 *  Save: "Copy completed" 160.3 ms after Options' 1, the list 742.5 ms
 *  after it with the copy highlighted, its cursor blinking 511.1 ms after that */
export function copyToPhone(c: Contact, done: (id: string | null) => void) {
  const l: ListScreen = typeList((t) => {
    const f = contactForm('phone', c.numbers[0]?.number ?? '', () => undefined, undefined, { type: t, copy: c });
    f.copying = (id) => {
      phone.pop(l);
      done(id);
    };
    f.lag = { ...f.lag, enter: 24.0 };
    f.firstBlink = 509.9;
    phone.push(f);
  });
  phone.push(l);
}

function saveCopy(f: ContactForm, done?: () => void) {
  f.ed.commit();
  const numbers = f.fields.filter((x): x is NumberField => x instanceof NumberField && !!x.number)
    .sort((a, b) => (b === f.defaultNumber ? 1 : 0) - (a === f.defaultNumber ? 1 : 0))
    .map((n) => ({ type: n.type as NumberType, number: n.number }));
  after(160.3, () => {
    const id = stores.addContact('phone', { name: f.ed.text, numbers });
    const p = new Popup(ICON.info, [str(763)], 742.5 - 30.0, () => {
      // the Type list below goes first, without a frame; then the form and the popups
      f.copying?.(id);
      while (phone.stack.includes(f) && phone.top !== f) phone.pop();
      phone.pop(f);
      done?.();
    });
    p.lag = { enter: 0, update: 0 };
    phone.push(p);
    sound.play('info', { lag: POPUP_SOUND });
  });
}
