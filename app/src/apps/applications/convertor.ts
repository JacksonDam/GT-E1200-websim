import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ellipsis, MASK } from '../../mmi/chrome';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { repeat } from '../../mmi/screens/editor';
import { tickAfter, TICK } from '../../model/time';
import { RateSettings, rates, setRateFormat } from './rates';

/**
 * The Convertor's units and factors, from the firmware: the units' names are its strings (in the
 * pickers' order, refs/hle/apps-conv-*), the factors its own tables of doubles at cla 0x2AA408
 * (Length, 10 x 10), 0x2AA728 (Weight, 10 x 10), 0x2AAA48 (Volume, 8 x 8) and 0x2AAC48 (Area,
 * 9 x 9): row = the unit converted from, column = the unit converted to, value_to = value_from x
 * factor. They are the firmware's own (rounded: 1 mm = 0.0032808399 feet, a mile 0.62 of a km),
 * copied here as the image holds them (tools/fw: `python3 -c` dumps of those addresses).
 * Temperature is by formula (1.8 and 32, doubles at cla 0x1F6FC).
 */
/** the unit rows' "Unit" label's room, x 5-49 (Polish: refs/hle-pl/apps-conv-length) */
const UNIT_LABEL = 45;

export interface Category {
  title: number;
  units: number[];
  factors?: number[][];
}

const LENGTH: number[][] = [
  [1.0, 0.1, 0.001, 1e-06, 0.0032808399, 0.0032808333, 0.039370079, 6.2e-07, 5.4e-07, 0.001094],
  [10.0, 1.0, 0.01, 1e-05, 0.032808399, 0.032808333, 0.39370079, 6.2e-06, 5.4e-06, 0.01094],
  [1000.0, 100.0, 1.0, 0.001, 3.2808399, 3.280833, 39.370079, 0.00062, 0.00054, 1.094],
  [1000000.0, 100000.0, 1000.0, 1.0, 3280.8399, 3280.8333, 39370.079, 0.62, 0.54, 1094.0],
  [304.8, 30.48, 0.3048, 0.000305, 1.0, 0.999998, 12.0, 0.000189, 0.000165, 0.33333],
  [304.801, 30.4801, 0.304801, 0.000305, 1.000002, 1.0, 12.00004, 0.000189, 0.000165, 0.333334],
  [25.4, 2.54, 0.0254, 2.5e-05, 0.083333, 0.083333, 1.0, 1.6e-05, 1.4e-05, 0.027778],
  [1609344.0, 160934.4, 1609.344, 1.609344, 5280.0, 5279.98944, 63360.0, 1.0, 0.868961, 1760.0],
  [1852000.0, 185200.0, 1852.0, 1.852, 6076.115495, 6076.103333, 72913.38583, 1.1508, 1.0, 2025.371832],
  [914.4, 91.44, 0.9144, 0.000914, 3.0, 2.999994, 36.0, 0.000568, 0.000494, 1.0],
];
const WEIGHT: number[][] = [
  [1.0, 0.001, 1e-06, 1e-09, 9.8421e-10, 1.1023e-09, 0.015432358, 3.5273966e-05, 2.204623e-06, 1.57473e-07],
  [1000.0, 1.0, 0.001, 1e-06, 9.8421e-07, 1.1023e-06, 15.432358, 0.035273966, 0.002204623, 0.000157473],
  [1000000.0, 1000.0, 1.0, 0.001, 0.00098421, 0.0011023, 15432.358, 35.273966, 2.204623, 0.157473],
  [1000000000.0, 1000000.0, 1000.0, 1.0, 0.98421, 1.1023, 15432358.0, 35273.966, 2204.623, 157.473],
  [10166046908.8, 10166046.9088, 1016.60469088, 1.01660469088, 1.0, 1.12, 15680000.0, 35840.0, 2240.0, 160.0],
  [907184740.0, 907184.74, 907.18474, 0.90718474, 0.89285714285714, 1.0, 14000000.0, 32000.0, 2000.0, 142.85714285714],
  [64.891, 0.064891, 6.4891e-05, 6.4891e-08, 6.3776e-08, 7.1429e-08, 1.0, 0.002285714, 0.000142857, 1.02041e-05],
  [28349.52, 28.34952, 0.02834952, 2.834952e-05, 2.7902e-10, 3.125e-05, 437.5, 1.0, 0.0625, 0.004464286],
  [453592.37, 453.59237, 0.45359237, 0.00045359237, 0.00044643, 0.0005, 7000.0, 16.0, 1.0, 0.071428571],
  [6350293.18, 6350.29318, 6.35029318, 0.00635029318, 0.00625, 0.007, 98000.0, 224.0, 14.0, 1.0],
];
const VOLUME: number[][] = [
  [1.0, 1e-06, 3.532e-05, 0.00022, 0.000264, 0.061024, 0.001, 1.308e-06],
  [1000000.0, 1.0, 35.32, 220.0, 264.0, 61024.0, 1000.0, 1.308],
  [28317.0, 0.028317, 1.0, 6.228835, 7.48052, 1728.0, 28.317, 0.037037],
  [4546.0, 0.004546, 0.160544, 1.0, 1.20095, 277.4194, 4.546, 0.005946],
  [3785.0, 0.003785, 0.133681, 0.832674, 1.0, 231.0, 3.785, 0.004951],
  [16.0, 1.6e-05, 0.000579, 0.003605, 0.004329, 1.0, 0.016, 2.1e-05],
  [1000.0, 0.001, 0.03532, 0.22, 0.264, 61.024, 1.0, 0.001308],
  [764555.0, 0.764555, 27.0, 168.178557, 201.974026, 46656.0, 764.555, 1.0],
];
const AREA: number[][] = [
  [1.0, 0.0001, 2.4711e-08, 0.0010764, 1e-08, 0.155, 3.9e-11, 0.0001196, 1e-06],
  [10000.0, 1.0, 0.00024711, 10.764, 0.0001, 1550.0, 3.9e-07, 1.196, 0.01],
  [40468730.0, 4046.873, 1.0, 43560.0, 0.4046873, 6272640.0, 0.0015625, 4840.0, 40.46873],
  [929.0304, 0.09290304, 2.2956806e-05, 1.0, 9.290304e-06, 144.0, 3.587e-08, 0.11111, 0.0009290304],
  [100000000.0, 10000.0, 2.471054, 107639.11, 1.0, 15500031.0, 0.0038610217, 11959.9, 100.0],
  [6.4516, 0.00064516, 1.59422e-07, 0.006944444, 1e-08, 1.0, 2e-10, 0.000771604938, 6.4516e-06],
  [25899880000.0, 2589988.0, 640.0, 27878400.0, 258.9988, 4014489600.0, 1.0, 3097600.0, 25899.88],
  [8361.2736, 0.83612736, 0.000206611251, 9.0, 8.3612736e-05, 1296.0, 3.22831e-07, 1.0, 0.0083612736],
  [1000000.0, 100.0, 0.02471, 1076.4, 0.01, 155000.0, 3.9e-05, 119.6, 1.0],
];

/** the currencies, in the picker's order (refs/hle/apps-conv-currency) */
export const CURRENCIES = [451, 452, 454, 458, 449, 455, 456, 450, 447, 459];

export const CATEGORIES: Category[] = [
  { title: 334, units: CURRENCIES },
  { title: 461, units: [468, 462, 466, 465, 463, 782, 464, 467, 469, 470], factors: LENGTH },
  { title: 481, units: [485, 483, 401, 488, 489, 1100, 484, 486, 482, 487], factors: WEIGHT },
  { title: 475, units: [403, 479, 476, 477, 460, 478, 1101, 480], factors: VOLUME },
  { title: 437, units: [440, 443, 438, 400, 441, 442, 444, 445, 439], factors: AREA },
  { title: 471, units: [472, 473] },
];

/**
 * A converted value as the form shows it: taken to 15 significant digits, then cut to 15
 * characters (the sign counted, unlike the Calculator's), trailing zeros and the point dropped. No rounding to a
 * number of decimals (unlike the Calculator): 1 mm = 0.0032808399 feet, 123456789 mm =
 * 405041.95927708 feet (15 characters), 12987654321 mm = 42610328.785225 US feet (cut: the next
 * digit is 6). refs/hle/apps-conv-* and the scratch probes conv2, conv3.
 */
export function format15(v: number): string {
  if (!isFinite(v)) return '';
  if (v === 0) return '0';
  const neg = v < 0;
  const [mant, ex] = Math.abs(v).toExponential(14).split('e');
  const digits = mant.replace('.', '');
  const exp = +ex - 14;
  let s: string;
  if (exp < 0) {
    const d = digits.padStart(-exp + 1, '0');
    s = d.slice(0, d.length + exp) + '.' + d.slice(d.length + exp);
  } else s = digits + '0'.repeat(exp);
  // 15 characters with the sign (apps-conv-temp/07: -100 F is "-73.33333333333", 100 px)
  s = s.slice(0, neg ? 14 : 15);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (/^0*$/.test(s)) return '0';
  return (neg ? '-' : '') + s;
}

setRateFormat(format15);

/** the units chosen, per category, kept for the session (apps-conv-length/24-reopened) */
const chosen: Array<[number, number]> = CATEGORIES.map(() => [0, 0]);

/** a category's units: Currency's are Rate settings' list, the firmware's ten and those added
 *  (apps-conv-rate-add/39-added: the added one after KRW, then EUR again) */
function unitCount(c: number): number {
  return c === 0 ? rates.n : CATEGORIES[c].units.length;
}
function unitName(c: number, i: number): string {
  return c === 0 ? rates.name(i) : str(CATEGORIES[c].units[i]);
}
// a currency deleted: a chosen unit past the list's end goes back to the first (NOT ESTABLISHED:
// what the firmware's pickers show then was not captured)
rates.onChange = () => {
  chosen[0] = chosen[0].map((u) => (u < rates.n ? u : 0)) as [number, number];
};

/** the converted value of `v` from unit a to unit b in category c */
export function convert(c: number, a: number, b: number, v: number): number {
  const cat = CATEGORIES[c];
  if (cat.factors) return v * cat.factors[a][b];
  if (c === 0) return (v * rates.of(b)) / rates.of(a);
  if (a === b) return v;
  return a === 0 ? v * 1.8 + 32 : (v - 32) / 1.8;
}

const ROW = 19, Y0 = 17;
/** the cursor blinks every 56 ticks from the last key, drawn 4.7 ms into its tick
 *  (apps-conv-length value: 28537.0 for down at 28020) */
const BLINK_TICKS = 56, BLINK_LAG = 4.7;

/**
 * A converter (Convertor 1-6; refs/hle/apps-conv-*): the menu frame titled with the category;
 * four rows of 19 px from y 17: "Unit" and the unit, the value, "Unit" and the unit, the value;
 * the hint "* ." (mask 2abdf8, white, at (7, 95)) and for Temperature "# +-" (2abe74 at (92, 95)).
 *
 * A unit row: "Unit" (474) regular at (5, row + 1), the unit bold at x 55; focused, the row white,
 * the text black, the tab arrows black at (57, row + 4) and (115, row + 4) and the unit centred
 * between them at (178 - w) >> 1 ("mm" at 78, "cm" 80, "yard" 75). A value row: bold at (5, row + 1); focused, a white frame (the
 * row's top line, its last two lines, two columns each side) round black, the value in 0xDF1B
 * and a 1-px white cursor after it, blinking.
 *
 * Keys: up and down move through the four rows and wrap; left and right change a unit; digits
 * type a value (15 characters at most, more are ignored), * a point (once), # the sign
 * (Temperature); the other value follows. Clear deletes the last character (held, repeating as
 * the text editor's), Back with nothing to delete. The left soft key: Reverse on a unit row
 * (swaps the units, the first value kept), Options on a value row (Reverse, Exit; Currency:
 * Reverse, Rate settings, Exit) and, in Currency, on the unit rows too.
 */
export class Converter implements Screen {
  /** opening 10.3 ms after the list's digit frame (apps-conv-length open); a unit 5.6 ms, a
   *  digit 6.2, a move 9.3, Reverse 11.6 */
  lag = { enter: 10.3, update: 6.2, resume: 11.6 };
  focus = 0;
  values = ['', ''];
  /** the value typed (0 or 1); the other is computed */
  source = 0;
  cursor = true;
  /** * or # held: its hint drawn pressed */
  pressed: Key | null = null;
  private blink = 0;

  constructor(public cat: number) {}

  get units(): [number, number] {
    return chosen[this.cat];
  }

  enter() {
    this.restartBlink();
  }

  resume() {
    this.restartBlink();
  }

  leave() {
    cancel(this.blink);
  }

  private restartBlink() {
    cancel(this.blink);
    this.cursor = true;
    const step = (at: number) => {
      this.blink = after(at - time(), () => {
        // under a popup the cursor stays as it was when the popup came (apps-conv-length/
        // 19-options shows it, apps-conv-volume/09 not)
        if (phone.top !== this) return step(at + BLINK_TICKS * TICK);
        this.cursor = !this.cursor;
        if (this.focus % 2 === 1) phone.invalidate(BLINK_LAG);
        step(at + BLINK_TICKS * TICK);
      });
    };
    step(tickAfter(time(), BLINK_TICKS));
  }

  private recompute() {
    const other = 1 - this.source, v = this.values[this.source];
    const n = parseFloat(v);
    if (v === '' || isNaN(n)) {
      this.values[other] = '';
      return;
    }
    const [a, b] = this.units;
    this.values[other] = this.source === 0 ? format15(convert(this.cat, a, b, n)) : format15(convert(this.cat, b, a, n));
  }

  paint(g: Gfx) {
    const cat = CATEGORIES[this.cat];
    const onValue = this.focus % 2 === 1;
    const left = onValue || this.cat === 0 ? sstr(5) : str(491);
    const right = onValue && this.values[(this.focus - 1) >> 1] ? sstr(9) : sstr(1);
    menuFrame(g, str(cat.title), left, right, true);
    for (let i = 0; i < 4; i++) {
      const y = Y0 + ROW * i, on = i === this.focus;
      if (i % 2 === 0) {
        const u = unitName(this.cat, this.units[i >> 1]);
        if (on) {
          g.fill(0, y, W, ROW, C.hi);
          // "Unit" in 45 px (x 5-49): Polish "Jednostka" clipped to "Jednost" focused, cut to
          // "Jedno..." otherwise (refs/hle-pl/apps-conv-length/04-length)
          g.clip(5, y, UNIT_LABEL, ROW);
          text(g, Font.F16, str(474), 5, y + 1, C.hiText);
          g.unclip();
          blitMask(g, MASK.left, 57, y + 4, T.pickArrow);
          blitMask(g, MASK.right, 115, y + 4, T.pickArrow);
          // the name is cut to x 65-112; one too long for that starts at x 65 (apps-conv-weight/
          // 06-u5 "Tons (U", apps-conv-volume/04-u3 "Gallon (L")
          const w = width(Font.F16B, u);
          g.clip(65, y, 113 - 65, ROW);
          text(g, Font.F16B, u, w > 48 ? 65 : (178 - w) >> 1, y + 1, C.hiText);
          g.unclip();
        } else {
          text(g, Font.F16, ellipsis(Font.F16, str(474), UNIT_LABEL), 5, y + 1, C.text);
          // cut with "..." to end by x 126 (apps-conv-rate-add/41-converted "ADGJMPT...", 66 px;
          // with W it would be 77)
          text(g, Font.F16B, ellipsis(Font.F16B, u, 71), 55, y + 1, C.text);
        }
      } else {
        const v = this.values[i >> 1];
        if (on) {
          g.fill(0, y, W, ROW, T.fieldFrame);
          g.fill(2, y + 1, W - 4, 16, T.field);
          const w = text(g, Font.F16B, v, 5, y + 1, T.stars);
          if (this.cursor) g.fill(5 + w, y + 1, 1, 16, T.cursor);
        } else text(g, Font.F16B, v, 5, y + 1, C.text);
      }
    }
    blitMask(g, this.pressed === 'star' ? 'cla/2abf14' : 'cla/2abdf8', 7, 95, C.text);
    if (this.cat === 5) blitMask(g, this.pressed === 'hash' ? 'cla/2abf90' : 'cla/2abe74', 92, 95, C.text);
  }

  private moved(lag: number) {
    this.restartBlink();
    phone.invalidate(lag);
  }

  reverse() {
    const u = this.units;
    [u[0], u[1]] = [u[1], u[0]];
    this.source = 0;
    this.recompute();
  }

  private options() {
    // Currency: Reverse, Rate settings, and Exit on a value row (apps-conv-currency/02-options:
    // two rows on the unit row; the probe cur2: three on the value row); the others Reverse, Exit
    const what = this.cat === 0 ? ['reverse', 'rates', 'exit'].slice(0, this.focus % 2 ? 3 : 2) : ['reverse', 'exit'];
    const label: Record<string, string> = { reverse: str(491), rates: str(12), exit: sstr(11) };
    const o: OptionsPopup = new OptionsPopup(what.map((w) => ({ text: label[w] })), ([i]) => {
      if (what[i] === 'reverse') {
        phone.pop(o);
        this.reverse();
        phone.invalidate();
      } else if (what[i] === 'rates') {
        phone.pop(o);
        phone.push(new RateSettings(() => {
          this.recompute();
        }));
      } else {
        phone.pop(o);
        phone.pop(this);
      }
    });
    phone.push(o);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    const onValue = this.focus % 2 === 1, vi = this.focus >> 1;
    // * and #: their hint shows pressed while the key is held (cla/2abf14, 2abf90), and is drawn
    // again 1.6 ms after the release (apps-conv-temp hash: the sign and the pressed hint 6.8 ms
    // after the press; NOT ESTABLISHED for *, by analogy)
    if ((k === 'star' || k === 'hash') && how === 'up' && this.pressed === k) {
      this.pressed = null;
      return phone.invalidate(1.6);
    }
    if (how !== 'down') return;
    if (onValue && (k === 'star' || (k === 'hash' && this.cat === 5))) this.pressed = k;
    if (k === 'end') return phone.home();
    if (k === 'up' || k === 'down') {
      this.focus = (this.focus + (k === 'down' ? 1 : 3)) % 4;
      return this.moved(9.3);
    }
    if (!onValue) {
      if (k === 'left' || k === 'right') {
        const n = unitCount(this.cat), u = this.units;
        u[vi] = (u[vi] + (k === 'right' ? 1 : n - 1)) % n;
        this.recompute();
        return this.moved(5.6);
      }
      if (k === 'lsk' || k === 'ok') {
        if (this.cat === 0) return this.options();
        this.reverse();
        return this.moved(11.6);
      }
      if (k === 'rsk') return phone.pop(this);
      return;
    }
    const v = this.values[vi];
    if (k === 'lsk' || k === 'ok') return this.options();
    if (k === 'rsk') {
      if (!v) return phone.pop(this);
      const del = () => {
        const cur = this.values[vi];
        if (!cur) return;
        this.values[vi] = cur.slice(0, -1);
        this.source = vi;
        this.recompute();
        this.moved(6.2);
      };
      del();
      repeat('rsk', del);
      return;
    }
    let nv: string | null = null;
    if (k.length === 1 && k >= '0' && k <= '9') nv = v.length < 15 ? v + k : v;
    else if (k === 'star') nv = !v.includes('.') && v.length < 15 ? v + '.' : v;
    else if (k === 'hash' && this.cat === 5) nv = v.startsWith('-') ? v.slice(1) : '-' + v;
    if (nv === null) return;
    this.values[vi] = nv;
    this.source = vi;
    this.recompute();
    this.moved(k === 'hash' ? 6.8 : 6.2);
  }
}

/** The Convertor list (Applications 2): Currency, Length, Weight, Volume, Area, Temperature,
 *  kept for the session (apps-conv-length/21-options-exit: back on Length). */
let list: ListScreen | null = null;
export function convertorList(): ListScreen {
  // opening 10.5 ms after the Applications list's digit frame (apps-conv-length list)
  list ??= new ListScreen(str(446), CATEGORIES.map((c) => str(c.title)), (i) => phone.push(new Converter(i)),
    { lag: { enter: 10.5, update: 7.7 } });
  return list;
}
