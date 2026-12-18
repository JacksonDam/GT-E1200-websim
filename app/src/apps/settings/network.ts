import type { Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone } from '../../mmi/phone';
import { C } from '../../mmi/ui';
import { icon } from '../../mmi/chrome';
import { ListScreen, RadioList, ROW_H, ROW_Y } from '../../mmi/screens/list';
import { ICON, Popup, Wait } from '../../mmi/screens/popup';
import { markSaved } from './menus';
import { settings } from './store';
import { popupSound } from './security';

/**
 * Settings > Network (wave 2K; refs/hle/settings-network): Automatic / Manual, opening on the one
 * chosen. Automatic's Save marks it and returns to Settings (+17.0 ms); Manual's marks it (+4.8),
 * "Scanning network..." (a wait popup with Cancel, +16.5) and at once the networks found
 * ("Network selection": the test network's "001 01 (GSM)" with an antenna, +25.2); its Cancel
 * goes back to the list as it was (+8.3), its Save "Registering..." (+10.8), "Registered"
 * (+16.5), then the Network list with Manual chosen 2035.5 ms after the key. There is one cell, so
 * the choice changes nothing else (the phone stays on 001 01).
 */

/** the antenna before a network's name (settings-network/02-list: cla/23f850 at (2, row + 2));
 *  the name as the idle screen shows it, "(GSM)" after it as drawn (not in the text tables) */
const ANTENNA = 'cla/23f850';

/** the networks found: an icon and the name at x 19, no number or mark */
class NetworkList extends ListScreen {
  lag = { enter: 8.7, update: 7.6 } as { enter: number; update: number; resume?: number };

  paintRows(g: Gfx) {
    this.rows.forEach((r, i) => {
      const y = ROW_Y + ROW_H * i, on = i === this.sel;
      if (on) g.fill(0, y, 128, ROW_H, C.hi);
      icon(g, ANTENNA, 2, y + 2);
      text(g, Font.F16B, r.text, 19, y + 1, on ? C.hiText : C.text);
    });
  }
}

export function networkSelection() {
  const was = settings.network;
  const r: RadioList = new RadioList(str(82), [str(812), str(638)], was, (i) => {
    if (i === 0) {
      settings.network = 0;
      return markSaved(r, 0, 17.0);
    }
    r.chosen = 1;
    phone.invalidate(4.8);
    after(4.8, () => {
      phone.flush();
      const scan = new Wait([str(1025)]);
      scan.keys = ['', sstr(2)];
      scan.lag = { enter: 11.7, update: 12.4 };
      phone.push(scan);
      const back = () => {
        // Cancel: the list as it was, its chosen row highlighted (03-cancel)
        phone.pop(list);
        phone.pop(scan);
        r.chosen = settings.network;
        r.moveTo(settings.network);
      };
      const list: NetworkList = new NetworkList(str(890), ['001 01 (GSM)'], () => {
        const reg = new Wait([str(259)]);
        reg.keys = ['', sstr(2)];
        reg.lag = { enter: 10.8, update: 12.4 };
        phone.push(reg);
        after(10.8, () => {
          phone.flush();
          const ok = new Popup(ICON.info, [str(322)], 2023.1 - 6.7, () => {
            settings.network = 1;
            phone.pop(reg);
            phone.pop(list);
            phone.pop(scan);
            r.chosen = 1;
            r.moveTo(1);
          });
          ok.lag = { enter: 5.7, update: 5.7 };
          phone.push(ok);
          popupSound(ICON.info);
        });
      }, { keys: [sstr(6), sstr(2)] });
      list.key = ((base) => (k: Parameters<ListScreen['key']>[0], how: Parameters<ListScreen['key']>[1]) => {
        if (how === 'down' && k === 'rsk') return back();
        base(k, how);
      })(list.key.bind(list));
      // the list 25.2 ms after the key: 8.7 after the scanning popup's frame
      after(16.5 - 4.8, () => {
        phone.flush();
        phone.push(list);
      });
    });
  }, { lag: { enter: 8.4, update: 6.5, resume: 8.3 } });
  phone.push(r);
}
