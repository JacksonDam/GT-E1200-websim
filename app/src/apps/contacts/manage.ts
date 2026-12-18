import { str, sstr } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { after } from '../../system/clock';
import { activity } from '../../mmi/system';
import { ListScreen, RadioList, CheckList } from '../../mmi/screens/list';
import { ICON, Popup, Wait, WAIT_ICONS, wrap } from '../../mmi/screens/popup';
import { sound } from '../../sound';
import { stores, type Storage } from '../../model/stores';
import { OptionsPopup } from '../../mmi/screens/options';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { ContactList } from './list';
import { book, saved, type SaveTo, type ViewOn } from './book';
import { phonebookList } from './phonebooks';
import { entry } from '../entry';

/**
 * Contacts > Management (contacts-mgmt): View contacts on, Save new contacts to (greyed while
 * only the phone's contacts are shown), Multi-phonebook, Copy all, Delete all.
 */
let mgmt: ListScreen | null = null;

export function management(): ListScreen {
  mgmt ??= new ListScreen(str(708), [str(735), str(724), str(715), str(698), str(1)], (i) => {
    if (i === 0) phone.push(viewOn());
    else if (i === 1) phone.push(saveTo());
    else if (i === 2) phone.push(multiPhonebook());
    else if (i === 3) phone.push(copyAll());
    else if (i === 4) phone.push(deleteAll());
  });
  // a digit's highlight 10.8 ms after it (contacts-mgmt save-to)
  mgmt.lag = { ...mgmt.lag, update: 10.8 };
  // Save new contacts to is greyed while View contacts on is Phone (contacts-mgmt/08)
  mgmt.rows[1].greyed = book.viewOn === 'phone';
  return mgmt;
}

/** Settings > Applications > Contacts (wave 2K): the same list titled "Contacts settings" (1134;
 *  scratch probe b3), its rows and their screens shared with Management */
let settingsCopy: ListScreen | null = null;
export function contactSettings(): ListScreen {
  const m = management();
  settingsCopy ??= new ListScreen(str(1134), [], m.select);
  settingsCopy.rows = m.rows;
  settingsCopy.lag = m.lag;
  return settingsCopy;
}
entry.contactSettings = () => phone.push(contactSettings());

/** an error popup ("Entry is empty", "Nothing selected") with its sound */
export function alert(text: number, lag = 10.9) {
  const p = new Popup(ICON.alert, [str(text)]);
  p.lag = { enter: lag, update: lag };
  phone.push(p);
  sound.play('error', { lag });
}

/**
 * A radio list of Management (View contacts on, Save new contacts to, Set phonebook style): Select
 * / Back; it opens on the chosen row (on the other one when there are two). Select
 * moves the dot at once, then the list closes `back` ms after the key (no popup).
 */
class SettingRadio extends RadioList {
  constructor(title: string, rows: string[], chosen: number, set: (i: number) => void, back: number, start?: number) {
    super(title, rows, chosen, (i) => {
      this.chosen = i;
      set(i);
      // the title stops scrolling (contacts-mgmt save-to-select: no step after Select)
      this.titleMarquee.stop();
      saved();
      phone.invalidate();
      // the list below is drawn when this closes: its own 10.8 ms before the frame
      after(back - 10.8, () => {
        if (phone.top === this) phone.pop(this);
      });
    }, { keys: [sstr(7), sstr(1)], start });
  }
}

const VIEW: ViewOn[] = ['both', 'phone', 'sim'];
const SAVE: SaveTo[] = ['ask', 'phone', 'sim'];

/** View contacts on: Phone and SIM, Phone, SIM (contacts-mgmt view-on: the list 10.0 ms after the
 *  1, the dot 5.4 ms after Select, Management 494.2 ms after it) */
function viewOn(): RadioList {
  const r = new SettingRadio(str(735), [str(723), str(88), str(559)], VIEW.indexOf(book.viewOn), (i) => {
    book.viewOn = VIEW[i];
    if (mgmt) mgmt.rows[1].greyed = book.viewOn === 'phone';
  }, 494.2);
  r.lag = { enter: 10.0, update: 5.4, resume: 10.0 };
  return r;
}

/** Save new contacts to: Always ask, Phone, SIM (save-to: the list 9.2 ms after Management's
 *  frame, the dot 6.2 ms after Select, Management 346.2 ms after it) */
function saveTo(): RadioList {
  const r = new SettingRadio(str(724), [str(71), str(88), str(559)], SAVE.indexOf(book.saveTo), (i) => {
    book.saveTo = SAVE[i];
  }, 346.2);
  r.lag = { enter: 9.2, update: 6.2, resume: 9.2 };
  return r;
}

let multi: ListScreen | null = null;

/** Multi-phonebook: Set phonebook style (Normal phonebook, Multi-phonebook), Phonebook list (none:
 *  "No phonebook", Create / Back), Manage contacts ("Entry is empty" with no phonebook) */
function multiPhonebook(): ListScreen {
  multi ??= new ListScreen(str(715), [str(726), str(721), str(709)], (i) => {
    if (i === 0) {
      const chosen = book.multi ? 1 : 0;
      phone.push(new SettingRadio(str(726), [str(716), str(715)], chosen, (k) => {
        book.multi = k === 1;
      }, 494.2, 1 - chosen));
    } else if (i === 1) phone.push(phonebookList());
    else alert(764, 12.3);
  });
  return multi;
}


/** Copy all: To phone, To SIM; with nothing to copy, "Entry is empty" (contacts-mgmt copy-empty).
 *  Else the other memory's contacts, every one ticked (contacts-copy-all: 30.8 ms after the key);
 *  its Options: Copy, Tick all, Untick all, Add symbol, Writing options, Exit. Copy: "Copying..."
 *  10.2 ms after the key, "<N> Contacts copied" 194.3 ms later (three), Management 2020.0 ms
 *  after that */
function copyAll(): ListScreen {
  const l: ListScreen = new ListScreen(str(698), [str(734), str(758)], (i) => {
    const from = i === 0 ? 'sim' : 'phone', to = i === 0 ? 'phone' : 'sim';
    if (!stores.contacts(from).length) return alert(764);
    const pick = new ContactList({
      options: () => {
        const o: OptionsPopup = new OptionsPopup([540, 757, 759, 576, 317, 283].map((k) => ({ text: str(k) })), (path) => {
          const k = path[0];
          if (k === 0) return copy(pick, o, to, l);
          phone.pop(o);
          if (k === 1) pick.list.forEach((c) => pick.ticks!.add(c.id));
          else if (k === 2) pick.ticks!.clear();
          else if (k === 3) phone.push(new SymbolPicker(pick));
          else if (k === 4) phone.push(writingList(pick));
          else return phone.pop(pick);
          phone.invalidate();
        });
        o.lag = { enter: 15.0, update: 7.6 };
        phone.push(o);
      },
    }, from);
    pick.ticks = new Set(pick.list.map((c) => c.id));
    phone.push(pick);
  });
  return l;
}

/** copy the ticked contacts to the other memory, then back to Management */
/** a contact's copy (cross-full: 13090.4 and 13264.3 ms for 200 in two runs, the flash's state:
 *  their mean) */
const COPY_EACH = 65.9;
function copy(pick: ContactList, over: OptionsPopup, to: Storage, from: ListScreen) {
  const chosen = pick.list.filter((c) => pick.ticks!.has(c.id));
  if (!chosen.length) return alert(6, 11.4);
  void over;
  // as many as the other memory has room for (wave 3B: refs/hle/cross-full, 250 SIM contacts to
  // the phone's 200: "<200> Contacts copied", no other word), COPY_EACH ms each past the three of
  // contacts-copy-all; the hourglass turns meanwhile (its steps stretched by the flash's writes:
  // 206-352 ms in cross-full, 212.3 used); the result lights the panel (cross-full lights)
  const cap = stores.capacity('contacts', to);
  const copied = chosen.slice(0, Math.max(0, cap.total - cap.used));
  const w = new Wait([str(549)]);
  w.lag = { enter: 10.2, update: 10.2 };
  phone.push(w);
  after(10.2 + 194.3 + COPY_EACH * Math.max(0, copied.length - 3), () => {
    for (const c of copied) stores.addContact(to, { name: c.name, numbers: c.numbers.map((n) => ({ ...n })) });
    phone.pop(w);
    // the count as the firmware prints it: "<3> Contacts copied" (contacts-copy-all copy)
    // then Management: the ticked list and Copy all close (contacts-copy-all/10-copied)
    const p = new Popup(ICON.info, wrap(`<${copied.length}> ${str(762)}`), 2020.0 - 10.8, () => {
      while (phone.stack.includes(pick)) phone.pop();
      if (phone.top === from) phone.pop(from);
    });
    p.lag = { enter: 0, update: 0 };
    phone.push(p);
    activity();
    sound.play('info', { lag: 12.4 });
  });
}

/** Delete all: All, Phone, SIM ticked with OK; Delete with nothing ticked: "Nothing selected";
 *  with nothing in what is ticked: "Entry is empty" (contacts-mgmt nothing, delete-empty). With
 *  contacts there: no question, "Deleting..." (the hourglass still: the SIM's writes hold the
 *  MMI) 10.6 ms after Delete, "Deleted" 1034.2 ms later, then what opened it, 712.7 ms after that
 *  (contacts-delete delete-sim, seven SIM contacts; how the wait grows with the count is NOT
 *  ESTABLISHED) */
export function deleteAll(done?: () => void): CheckList {
  const l: CheckList = new CheckList(str(1), [str(293), str(88), str(559)], [], sstr(10), (ticked) => {
    if (!ticked[1] && !ticked[2]) return alert(6, 11.4);
    const gone = [...(ticked[1] ? stores.contacts('phone') : []), ...(ticked[2] ? stores.contacts('sim') : [])];
    if (!gone.length) return alert(764);
    const w = new Popup(WAIT_ICONS[0], [str(319)], 0);
    w.lag = { enter: 10.6, update: 10.6 };
    phone.push(w);
    after(10.6 + 1034.2, () => {
      for (const c of gone) stores.deleteContact(c.id);
      phone.pop(w);
      const p = new Popup(ICON.info, [str(116)], 712.7 - 30.0, () => {
        phone.pop(l);
        done?.();
      });
      p.lag = { enter: 0, update: 0 };
      phone.push(p);
      sound.play('info', { lag: 12.4 });
    });
  }, true, { keys: [sstr(10), sstr(1)] });
  // from the list's Options: 10.5 ms after the Options' highlight (contacts-delete delete-all)
  l.lag = { ...l.lag, enter: 10.5 };
  return l;
}
