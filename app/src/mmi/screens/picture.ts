import type { Gfx } from '../../gfx/fb';
import { img } from '../../gfx/res';
import type { Screen } from '../phone';

/** A full-screen picture: the power-on's splash, logo and greeting. */
export class Picture implements Screen {
  constructor(public name: string) {}
  paint(g: Gfx) {
    g.blit(img(this.name), 0, 0, true);
  }
}
