import { sstr, str } from '../../gfx/res';
import { writingLang } from '../../text/editor';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { ListScreen } from '../../mmi/screens/list';
import { EditorScreen, type EditorHost } from '../../mmi/screens/editor';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question } from '../../mmi/screens/popup';
import { writingList } from '../../mmi/screens/writing';
import { gsm } from '../../mmi/screens/fields';
import { msgSettings, touched } from './store';
import { after } from '../../system/clock';
import { createMessage } from './compose';

/**
 * Templates (570; refs/hle/msg-templates): ten slots, "Empty" (5) or the template's text, Create /
 * Back on an empty slot (OK too opens the editor), Options / Back on a filled one: Send message,
 * Edit, Delete ("Delete?", 4). The editor: "Text templates" (571), 160 characters, its long title
 * scrolling between the counter and the badge; Options: Save, Writing options, Exit. Every
 * template is the user's: the firmware has none of its own.
 */
let list: TemplatesList | null = null;

class TemplatesList extends ListScreen {
  constructor() {
    super(str(570), [], undefined);
    this.refresh();
  }

  refresh() {
    this.rows = msgSettings.templates.map((t) => ({ text: t || str(5) }));
  }

  paint(g: Parameters<ListScreen['paint']>[0]) {
    this.refresh();
    const filled = !!msgSettings.templates[this.sel];
    this.keys = [sstr(filled ? 5 : 29), sstr(1)];
    super.paint(g);
  }

  choose(i: number) {
    const t = msgSettings.templates[i];
    if (!t) return void phone.push(templateEditor(i));
    const p: OptionsPopup = new OptionsPopup([{ text: str(586) }, { text: str(103) }, { text: str(99) }], (path) => {
      if (path[0] === 2) {
        // "Delete?" (4) over the options (msg-templates/19-delete: the list dimmed twice)
        phone.push(new Question([str(4)], () => {
          phone.pop(p);
          setTemplate(i, '');
        }, () => phone.pop(p)));
        return;
      }
      phone.pop(p);
      // the digit that chose it does not type into the editor when let go
      phone.swallowHeld();
      if (path[0] === 0) createMessage([], t);
      else phone.push(templateEditor(i));
    });
    phone.push(p);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'ok' && msgSettings.templates[this.sel]) return this.choose(this.sel);
    super.key(k, how);
  }
}

function setTemplate(i: number, t: string) {
  const l = msgSettings.templates.slice();
  l[i] = t;
  msgSettings.templates = l;
  touched();
}

export function templatesList(): ListScreen {
  list ??= new TemplatesList();
  return list;
}

/** the template editor: Options Save, Writing options, Exit; Save keeps the text in its slot and
 *  goes back to the list (msg-templates/13-saved) */
function templateEditor(i: number): EditorScreen {
  const s: EditorScreen = new EditorScreen(str(571), { lang: writingLang(), max: 160, measure: gsm }, {
    options: (ed) => {
      const p: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(317) }, { text: str(283) }], (path) => {
        if (path[0] === 0) {
          ed.ed.commit();
          setTemplate(i, ed.ed.text);
          // the list 474.8 ms after Save's digit (msg-templates frames save: the highlighted
          // row's digit acts at once, the list's own 10.8 last)
          after(464.0, () => {
            phone.pop(p);
            phone.pop(ed);
          });
          return;
        }
        phone.pop(p);
        if (path[0] === 1) phone.push(writingList(ed));
        else phone.pop(ed);
        return;
      });
      phone.push(p);
    },
  });
  const t = msgSettings.templates[i];
  if (t) {
    s.ed.chars = [...t];
    s.ed.cursor = s.ed.chars.length;
    // after the text the case is lower (msg-templates/15-edit: T9 ab after "Hi")
    s.ed.kase = 'ab';
  }
  return s;
}

/** Add text > Template in the message editor: the templates as "Text templates" (571), Select /
 *  Back, 11.9 ms after the submenu's digit (wave 3C: refs/hle/msg-addtext template); a template
 *  goes into the text at the cursor with a space after it ("On " and "Hi" leave 912: 06-inserted),
 *  the editor 32.9 ms after Select (insert); an empty slot: "Empty" (alert) 10.8 ms after Select,
 *  the list again 2019.2 ms after its frame (empty) */
export function templatePicker(host: EditorHost): ListScreen {
  const l: ListScreen = new ListScreen(str(571), msgSettings.templates.map((t) => t || str(5)), (i) => {
    const t = msgSettings.templates[i];
    if (!t) {
      const p = new Popup(ICON.alert, [str(5)], 10.8 + 2019.2 - l.lag.enter);
      p.lag = { enter: 10.8, update: 10.8 };
      phone.push(p);
      return;
    }
    // (the editor's frame 32.9 ms after Select: the work done before its own drawing time)
    const draw = (host as { lag?: { resume?: number } }).lag?.resume ?? 0;
    after(Math.max(0, 32.9 - draw), () => {
      while (phone.stack.length > 1 && phone.top !== host) phone.pop();
      for (const ch of t + ' ') host.ed.put(ch, false);
      host.restartBlink();
    });
  }, { lag: { enter: 11.9, update: 7.6 } });
  return l;
}
