import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, menuFrame } from '../ui';
import { Marquee, tabArrows } from '../chrome';

/** What a tab shows under the title: a body that paints rows 17-111 and takes the keys the
 *  tabbed screen does not (up, down, Select...). An empty tab has none. */
export interface TabBody {
  paint(g: Gfx): void;
  key?(k: Key, how: 'down' | 'up' | 'long'): void;
  /** soft keys while it shows (default Options / Back) */
  keys?: [string, string];
}

export interface Tab {
  title: string;
  /** what the tab holds now, or null when it is empty ("Empty") */
  body(): TabBody | null;
}

/**
 * A tabbed screen (refs/hle/lists-tabs: the Call log's Recent contacts, Missed calls, Received
 * calls, Dialled calls): the title centred with an arrow on each side; left and right go to the
 * previous and next tab and wrap (Dialled -> Recent, Recent -> Dialled); a tab switch frames
 * 4.8 ms after the key. An empty tab shows "Empty" in regular 16 px white, centred at y 56, and
 * only Back; OK and the left soft key do nothing then (07-ok, 08-lsk).
 */
export class TabList implements Screen {
  lag = { enter: 10.8, update: 4.8 } as { enter: number; update: number; resume?: number };

  /** `left` runs when it closes, with the tab it was on (the Call log's list then highlights
   *  that list: refs/hle/lists-tabs/09-back) */
  constructor(public tabs: Tab[], public index = 0, public left?: (index: number) => void) {}

  /** A title too wide for x 12-115 (104 px, between the arrows) starts at x 12 and scrolls there
   *  as a highlighted row does (Polish "Skrzynka odbiorcza", 114, and "Domyślne melodie", 105;
   *  "Domyślny alarm", 94, is centred): its first step 1218.0 ms after the screen's frame, 1220.8
   *  after a tab switch's (probe tabs: refs/hle-pl/msg-inbox, alarms-tone) */
  readonly titleMarquee = new Marquee();

  protected startTitle(drawn: number) {
    this.titleMarquee.start(width(Font.F16B, this.tab.title), TITLE_W, drawn, () => phone.top === this);
  }

  enter() {
    this.startTitle(this.lag.enter - 8.3);
  }

  resume() {
    this.startTitle((this.lag.resume ?? this.lag.enter) - 8.3);
  }

  leave() {
    this.titleMarquee.stop();
    this.left?.(this.index);
  }

  get tab(): Tab {
    return this.tabs[this.index];
  }

  paint(g: Gfx) {
    const body = this.tab.body();
    const keys = body ? body.keys ?? [sstr(5), sstr(1)] : ['', sstr(1)];
    const long = width(Font.F16B, this.tab.title) > TITLE_W;
    menuFrame(g, long ? '' : this.tab.title, keys[0], keys[1], true);
    if (long) {
      g.clip(TITLE_X, 0, TITLE_W, 16);
      text(g, Font.F16B, this.tab.title, TITLE_X + this.titleMarquee.pos, 0, C.text);
      g.unclip();
    }
    tabArrows(g);
    if (body) body.paint(g);
    else {
      const s = EMPTY();
      text(g, Font.F16, s, (W - width(Font.F16, s)) >> 1, 56, C.text);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down') {
      const n = this.tabs.length;
      if (k === 'left' || k === 'right') {
        this.index = (this.index + (k === 'right' ? 1 : n - 1)) % n;
        this.startTitle(this.lag.update - 5.5);
        phone.invalidate();
        return;
      }
      if (k === 'rsk') return phone.pop(this);
      if (k === 'end') return phone.home();
    }
    this.tab.body()?.key?.(k, how);
  }
}

const TITLE_X = 12, TITLE_W = 104;

/** "Empty" (string 5; the same text is also 320 and 493) */
const EMPTY = () => str(5);
