import type { Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { phone, type Screen } from '../phone';
import { after } from '../../system/clock';
import type { Key } from '../keys';
import { menuFrame } from '../ui';
import { T } from '../theme';

const DIR = 'tfi/images/menu/00_mainmenu_';
/** the cells' titles, row by row (refs/hle/menu-grid: every cell visited) */
export const MENU_TITLES = [328, 358, 298, 517, 106, 303, 373, 29, 92];
export const enum Cell { CallLog, Contacts, Calendar, Game, Messages, Memo, Applications, Alarms, Settings }

/**
 * The main menu (refs/hle/menu-grid): the menu frame with the focused cell's name as the title,
 * the nine icons (00_mainmenu_bg, 128 x 96, at y 16), and the focused cell drawn bigger: the focus
 * background 00_mainmenu_focus_bg_01 and the cell's 00_mainmenu_NN_focus (40 x 34 each) at
 * x 2 + 42 * column, y 16 + 31 * row. It opens on Messages.
 *
 * Keys: left and right step through the cells in order and wrap; down goes to the next row, and
 * from the bottom row to the top of the next column (Settings -> Call log); up the reverse (the
 * top of a column -> the bottom of the previous one); Select or OK opens a cell, Back and End
 * leave; digits open a cell directly.
 */
export class MainMenu implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-options menu) */
  backLag = 3.9;
  /** opening 17.0 ms after the key, moving 14.9 ms */
  lag = { enter: 17.0, update: 14.9 };
  /** a move asks for its key tone once it is drawn, 16 ms after the key; other keys at once
   *  (E1200_TRACE_POST: MEL's request; refs/hle/sound-keys-slot menu) */
  toneLag = (k: Key) => (k === 'up' || k === 'down' || k === 'left' || k === 'right' ? 15 : 0);
  focus = Cell.Messages;

  constructor(public open: (cell: Cell, digit: boolean) => void) {}

  paint(g: Gfx) {
    menuFrame(g, str(MENU_TITLES[this.focus]), sstr(7), sstr(1));
    g.blit(img(DIR + 'bg'), 0, 16);
    const col = this.focus % 3, row = (this.focus / 3) | 0;
    const x = 2 + 42 * col, y = 16 + 31 * row;
    // the focus tile: an image, or a colour in its place (mmi/theme.ts)
    if (typeof T.menuTile === 'string') g.blit(img(T.menuTile), x, y);
    else g.fill(x, y, 40, 34, T.menuTile);
    g.blit(img(DIR + '0' + (this.focus + 1) + '_focus'), x, y);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const f = this.focus, col = f % 3, row = (f / 3) | 0;
    switch (k) {
      case 'left': this.focus = (f + 8) % 9; break;
      case 'right': this.focus = (f + 1) % 9; break;
      case 'down': this.focus = row < 2 ? f + 3 : (col + 1) % 3; break;
      case 'up': this.focus = row > 0 ? f - 3 : 6 + (col + 2) % 3; break;
      case 'lsk': case 'ok': this.open(this.focus, false); return;
      case 'rsk': phone.pop(this); return;
      case 'end': phone.home(); return;
      default:
        // digits 1-9 open the cells row by row, and the focus stays on the one opened
        // (refs/hle/lists-digits; scratch probe p_saves: the menu after 9 is on Settings)
        // (the menu is drawn with the focus moved, 15.4 ms after the 9, then Settings opens
        // 10.9 ms after that frame, as after OK: lists-digits digit)
        if (k.length === 1 && k >= '1' && k <= '9') {
          // on the cell already focused nothing is redrawn: it opens at once (calendar-month
          // reopen: the Calendar 13.4 ms after the 3, against 30.0 from another cell)
          if (this.focus === +k - 1) return this.open(this.focus, true);
          this.focus = (+k - 1) as Cell;
          phone.invalidate();
          after(this.lag.update, () => {
            phone.flush();
            if (phone.top === this) this.open(this.focus, true);
          });
        }
        return;
    }
    phone.invalidate();
  }
}
