import type { Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, menuFrame } from '../ui';
import { K, scrollThumb } from '../chrome';
import { wrap } from './popup';

const LINE = 16, LINES = 5, Y0 = 17;

/** How a text page is drawn and closed: `plain` is the Help pages under Settings (regular 16 px
 *  at x 4, the thumb at x 124, only Back: lists-viewer), `help` the Help of an options popup
 *  (bold 16 px at x 3, the thumb at x 126, only OK, which closes it; Back and digits do
 *  nothing: lists-options/09-12). */
export const PAGE = {
  plain: { font: Font.F16, x: 4, thumb: 124, ok: false },
  help: { font: Font.F16B, x: 3, thumb: 126, ok: true },
};

/**
 * A page of text (refs/hle/lists-viewer: Settings > Applications > Call > Fake call > Help;
 * lists-options: Power saving mode's Help): lines 16 px apart from y 17, five shown, wrapped at
 * spaces to 120 px ("4 times continuously", 119 px regular, fits; "In an emergency, you", 126,
 * does not); paragraphs (the firmware's separate strings) start new lines. Down and up scroll a
 * line, stopping at either end (07-down15, 08-up); the scroll thumb is 2 px on the 95-row track.
 * A scroll is drawn 12 ms after the key is let go (release + 11.8 for a 120 ms press, + 12.4 for
 * 400 ms; a 30 ms press and a 2 s hold were later still, not modelled).
 */
export class TextViewer implements Screen {
  /** opening 15.8 ms (lists-viewer open, after the digit's frame), a scroll 12 ms after the
   *  release */
  lag = { enter: 15.8, update: 12.0 } as { enter: number; update: number; resume?: number };
  top = 0;
  lines: string[];

  constructor(public title: string, paragraphs: string[], public kind = PAGE.plain, public closed?: () => void) {
    // wrapped to end by x 125: "sounds every minute" (bold, from x 3) fits, its ink to x 123
    // (refs/hle/settings-calls-tones/04-help); "In an emergency, you" (126, regular) does not
    this.lines = paragraphs.flatMap((p) => wrap(p, 125 - kind.x, kind.font));
  }

  paint(g: Gfx) {
    menuFrame(g, this.title, this.kind.ok ? sstr(4) : '', this.kind.ok ? '' : sstr(1), true);
    for (let k = 0; k < LINES && this.top + k < this.lines.length; k++)
      text(g, this.kind.font, this.lines[this.top + k], this.kind.x, Y0 + LINE * k, C.text);
    if (this.lines.length > LINES) scrollThumb(g, this.top, LINES, this.lines.length, Y0, 95, K.thumb, this.kind.thumb);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'up' && (k === 'down' || k === 'up')) {
      const max = Math.max(0, this.lines.length - LINES);
      const t = Math.max(0, Math.min(max, this.top + (k === 'down' ? 1 : -1)));
      if (t !== this.top) {
        this.top = t;
        phone.invalidate();
      }
    } else if (how !== 'down') return;
    // OK: the left soft key or the centre key (refs/hle/settings-calls-tones help: the centre
    // key closed it)
    else if (k === (this.kind.ok ? 'lsk' : 'rsk') || (this.kind.ok && k === 'ok')) {
      phone.pop(this);
      this.closed?.();
    } else if (k === 'end') phone.home();
  }
}
