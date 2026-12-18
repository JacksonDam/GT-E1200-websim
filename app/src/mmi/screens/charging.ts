import { W, type Gfx } from '../../gfx/fb';
import { str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import type { Screen } from '../phone';
import { blitMask, C } from '../ui';
import { wrap } from './popup';

/** The ring's four pictures (60 x 60 alpha masks, a bright arc a quarter further round each) and
 *  the empty battery (60 x 60 mask), all tinted white at (34, 15) over black. */
const RING = ['cla/26bab2', 'cla/26bdee', 'cla/26c110', 'cla/26c446'];
const BATTERY = 'cla/268507';

/**
 * The charging screen while the phone is off (refs/hle/model-charging): black; the ring and the
 * battery as white alpha masks at (34, 15) (the ring first, the battery over it: exact on every
 * pixel); the battery's bars as white 15 x 4 fills at x 56, from y 57 upwards every 6 rows;
 * "Charging..." (418) in regular 16 px white, centred (one pixel right of (128 - w) / 2), at
 * y 93. The ring turns a quarter every 34 ticks (313.85 ms). Unplugged: the battery with its bars and no ring, "Charger unplugged"
 * (1143) in its place, until the power goes.
 */
export class ChargingScreen implements Screen {
  lag = { enter: 0, update: 0 };
  ring = 0;
  /** bars inside the battery: null before the first measurement */
  bars: number | null = null;
  unplugged = false;

  paint(g: Gfx) {
    g.fill(0, 0, W, 128, C.black);
    if (!this.unplugged) blitMask(g, RING[this.ring & 3], 34, 15, C.white);
    blitMask(g, BATTERY, 34, 15, C.white);
    for (let i = 0; i < (this.bars ?? 0); i++) g.fill(56, 57 - 6 * i, 15, 4, C.white);
    // centred as (130 - width) / 2: "Charging..." (59 px) at x 35, "Charger unplugged" (108) at 11;
    // a text too wide is wrapped, its lines 16 apart round y 93 (Polish "Ładowarka / odłączona",
    // 127 px, at y 85 and 101: refs/hle-pl/model-charging-unplug; wrapped between 108 and 126: 118
    // used, as popups)
    const lines = wrap(str(this.unplugged ? 1143 : 418), 118, Font.F16);
    lines.forEach((s, i) => text(g, Font.F16, s, (W + 2 - width(Font.F16, s)) >> 1, 93 - 8 * (lines.length - 1) + 16 * i, C.white));
  }
}
