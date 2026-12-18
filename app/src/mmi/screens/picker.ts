import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, outlined, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, softKeys } from '../ui';
import { blitBlend } from '../chrome';

/** the picker's arrows: white with a black edge, drawn at 229/256 over the picture */
export const PICKER_ARROWS = ['cla/26b690', 'cla/26b6ea'];

/**
 * A full-screen picker (refs/hle/forms-wallpaper: Display > Wallpaper): each choice fills the
 * panel (`draw`), with its name in bold 16 px white on a black outline centred at y 0, the
 * arrows at (2, 3) and (119, 3), and soft keys Save / Cancel white on a black outline. Left
 * and right go through the choices and wrap (04-wrap: Random -> Wallpaper 1). Save runs `save`
 * with the choice; Cancel closes it.
 */
export class Picker implements Screen {
  /** opening 22.4 ms after the digit's frame (forms-wallpaper open: 30.0 after the 1) */
  lag = { enter: 22.4, update: 7.6 } as { enter: number; update: number; resume?: number };

  constructor(public names: string[], public index: number, public draw: (g: Gfx, i: number) => void,
              public save: (i: number) => void) {}

  paint(g: Gfx) {
    this.draw(g, this.index);
    const s = this.names[this.index];
    outlined(g, Font.F16B, s, (W - width(Font.F16B, s)) >> 1, 0, C.white, C.black);
    blitBlend(g, PICKER_ARROWS[0], 2, 3);
    blitBlend(g, PICKER_ARROWS[1], 119, 3);
    softKeys(g, sstr(6), sstr(2), C.white, C.black);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.names.length;
    if (k === 'left' || k === 'right') {
      this.index = (this.index + (k === 'right' ? 1 : n - 1)) % n;
      phone.invalidate();
    } else if (k === 'lsk' || k === 'ok') this.save(this.index);
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
