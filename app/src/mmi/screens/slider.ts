import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, menuFrame } from '../ui';
import { T } from '../theme';

/**
 * A horizontal slider (refs/hle/forms-slider: Display > LCD brightness, 1 to 5): the value in
 * bold 16 px white centred at y 36; a track from x 4 to 123 over rows 64-70 (a white frame, a
 * 0x18C3 frame inside it, 0x9D18 inside that) and a thumb 9 px wide over rows 57-77 (white
 * frame, 0x18C3 frame, white inside) at x THUMB[value - 1], not evenly spaced. Left and right
 * change the value and stop at the ends (05-left5); `changed` runs at once (the light follows
 * the level). Save / Cancel.
 */
const THUMB = [4, 30, 60, 89, 115];

export class Slider implements Screen {
  /** opening 5.7 ms after the digit's frame (forms-slider open), a move 6.2 ms */
  lag = { enter: 5.7, update: 6.2 } as { enter: number; update: number; resume?: number };

  constructor(public title: string, public value: number, public changed: (v: number) => void,
              public save: (v: number) => void, public cancel: () => void, public min = 1, public max = 5) {}

  paint(g: Gfx) {
    menuFrame(g, this.title, sstr(6), sstr(2), true);
    const s = String(this.value);
    text(g, Font.F16B, s, (W - width(Font.F16B, s)) >> 1, 36, C.text);
    frame(g, 4, 64, 120, 7, T.trackOuter, T.trackInner, T.trackIn);
    frame(g, THUMB[this.value - this.min], 57, 9, 21, T.thumbOuter, T.thumbInner, T.thumbIn);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'left' || k === 'right') {
      // at an end nothing moves, but the level is applied again (forms-slider/04-right3: the
      // light stays at 5's step, where any other key would light it as usual)
      const v = Math.max(this.min, Math.min(this.max, this.value + (k === 'right' ? 1 : -1)));
      this.changed(v);
      if (v === this.value) return;
      this.value = v;
      phone.invalidate();
    } else if (k === 'lsk' || k === 'ok') this.save(this.value);
    else if (k === 'rsk') this.cancel();
    else if (k === 'end') phone.home();
  }
}

/** a frame (Ocean: white), a frame inside it (Ocean: 0x18C3), `fill` inside that */
function frame(g: Gfx, x: number, y: number, w: number, h: number, outer: number, inner: number, fill: number) {
  g.fill(x, y, w, h, outer);
  g.fill(x + 1, y + 1, w - 2, h - 2, inner);
  g.fill(x + 2, y + 2, w - 4, h - 4, fill);
}
