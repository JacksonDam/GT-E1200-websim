import type { Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { after } from '../../system/clock';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup } from '../../mmi/screens/popup';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { sound } from '../../sound';
import { sim, SIM_NAME_MAX, SIM_MSISDN } from '../../model/sim';
import { changed } from '../../model/persist';
import { ContactForm, NameField, NumberField } from './form';
import { ContactView } from './view';

/**
 * Own numbers (Contacts 4; contacts-own): the SIM's MSISDN records, "Empty" or the name; Edit /
 * Back on an empty one (Edit opens the form at once), Options / Back on a filled one (View,
 * Edit). The form: "Edit", Name (14 characters) and Number (the mobile icon); Options on the
 * name: Save, Add symbol, Writing options, Exit; on the number: Save, Exit. Save: "Saved" 63.8 ms
 * after OK, the list 710.8 ms after it.
 */
class OwnList extends ListScreen {
  paint(g: Gfx) {
    this.keys = [sim.msisdn[this.sel] ? sstr(5) : sstr(31), sstr(1)];
    super.paint(g);
  }
}

let list: OwnList | null = null;

function rows(): string[] {
  return Array.from({ length: SIM_MSISDN }, (_, i) => sim.msisdn[i]?.name || str(5));
}

export function ownNumbers(): ListScreen {
  // 9.2 ms after the Contacts menu's highlight (contacts-own open)
  list ??= new OwnList(str(720), rows(), (i) => {
    if (sim.msisdn[i]) options(i);
    else phone.push(ownForm(i));
  }, { lag: { enter: 9.2, update: 7.6 } });
  list.rows = rows().map((t) => ({ text: t }));
  return list;
}

/** a filled entry's Options (11.4 ms after the key): View (10.0 ms after its key), Edit */
function options(i: number) {
  const o: OptionsPopup = new OptionsPopup([{ text: str(111) }, { text: str(103) }], (path) => {
    phone.pop(o);
    const e = sim.msisdn[i]!;
    if (path[0] === 0) {
      const v = new ContactView([{ id: 'own:' + i, storage: 'sim', name: e.name, numbers: [{ type: 'mobile', number: e.number }] }], 0);
      v.own = true;
      v.lag = { ...v.lag, enter: 10.0 };
      phone.push(v);
    } else phone.push(ownForm(i));
  });
  o.lag = { enter: 11.4, update: 7.6 };
  phone.push(o);
}

function ownForm(i: number): ContactForm {
  const e = sim.msisdn[i];
  const f: ContactForm = new ContactForm(str(103), SIM_NAME_MAX, e?.name ?? '', {
    options: () => {
      const name = f.field instanceof NameField;
      const items = name ? [str(62), str(576), str(317), str(283)] : [str(62), str(283)];
      const o: OptionsPopup = new OptionsPopup(items.map((text) => ({ text })), (path) => {
        const k = path[0];
        if (k === 0) return save();
        phone.pop(o);
        if (name && k === 1) phone.push(new SymbolPicker(f));
        else if (name && k === 2) phone.push(writingList(f));
        else close();
      });
      phone.push(o);
    },
    save: () => save(),
    cancel: () => close(),
    end: () => phone.home(),
  });
  f.add(new NumberField(f, 'own', e?.number ?? ''));
  // the form 21.6 ms after Edit, its first blink 508.4 ms after that (contacts-own edit)
  f.lag = { ...f.lag, enter: 21.6 };
  f.firstBlink = 508.4;
  const close = () => {
    while (phone.stack.includes(f) && phone.top !== f) phone.pop();
    phone.pop(f);
  };
  const save = () => {
    f.ed.commit();
    after(63.8, () => {
      sim.msisdn[i] = { name: f.ed.text, number: f.numbers()[0]?.number ?? '' };
      changed();
      if (list) list.rows = rows().map((t) => ({ text: t }));
      const p = new Popup(ICON.info, [str(69)], 710.8 - 10.8, close);
      p.lag = { enter: 0, update: 0 };
      phone.push(p);
      sound.play('info', { lag: 12.4 });
    });
  };
  return f;
}
