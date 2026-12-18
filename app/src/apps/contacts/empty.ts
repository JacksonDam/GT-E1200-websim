import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { longTitle, Marquee, TITLE_FIT } from '../../mmi/chrome';
import { wrap } from '../../mmi/screens/popup';

/** A list with nothing in it: the menu frame, its title, the text in regular 16 px white centred
 *  at y 56 (contacts-mgmt/18-phonebooks: "No phonebook", Create / Back). A text too wide is
 *  wrapped, its lines 16 apart round y 56 (Polish "Brak książki / telefonicznej" at y 48 and 64:
 *  refs/hle-pl/cross-phonebook/01-list; the width it wraps at is between 74 and 144: 118 used, as
 *  popups'); a title too wide scrolls as the lists' do. */
export class EmptyList implements Screen {
  lag = { enter: 10.8, update: 10.8 };

  constructor(public title: string, public what: string, public left = '', public create?: () => void) {}

  readonly titleMarquee = new Marquee();

  enter() {
    this.titleMarquee.start(width(Font.F16B, this.title), TITLE_FIT, this.lag.enter - 9.7, () => phone.top === this);
  }

  resume() {
    this.enter();
  }

  leave() {
    this.titleMarquee.stop();
  }

  paint(g: Gfx) {
    const long = width(Font.F16B, this.title) > TITLE_FIT;
    menuFrame(g, long ? '' : this.title, this.left, sstr(1), true);
    if (long) longTitle(g, this.title, this.titleMarquee);
    const lines = wrap(this.what, 118, Font.F16);
    lines.forEach((s, i) => text(g, Font.F16, s, (W - width(Font.F16, s)) >> 1, 56 - 8 * (lines.length - 1) + 16 * i, C.text));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'lsk') this.create?.();
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
