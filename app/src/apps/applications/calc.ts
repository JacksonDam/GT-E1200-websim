/**
 * The Calculator's arithmetic, as the firmware does it (refs/hle/apps-calc-*, and the scratch
 * probes calc3-calc7 this was worked out from). Pure functions: no screen here.
 *
 * - An expression is numbers (at most 15 characters each, digits and the point, and at most 5
 *   decimals), the operators + - X / and parentheses; X and / bind tighter than + and -, both
 *   left to right ("12+3.5X2" = 19, "1/3X3" = 1); a minus may start the expression ("-5").
 * - The value is a double (IEEE, as JavaScript's): "0.1+0.2" = 0.3 and "1/3+1/3+1/3" = 1 come out
 *   right either way, and no probe tells the firmware's arithmetic from a double's.
 * - The answer is the value taken to 15 significant digits, rounded half up to 5 decimals,
 *   then cut to 15 characters (the sign not counted), its trailing zeros and point dropped:
 *   2/3 = 0.66667, 1/7 = 0.14286, 7/200000 = 0.00004 (a double's 3.4999999999999996e-05 read
 *   at 15 digits; rounding the double itself gives 0.00003), 1.49999/100000 = 0.00001 (so not
 *   rounded at 6 decimals first), 2/3+1234567890123 = 1234567890123.6 (cut, not rounded),
 *   123456789012345/7 = 17636684144620, -1/300000 = 0 (no "-0"), -123456789012345 shown whole.
 * - 1e15 or more (either sign) is "Overflow. Not allowed" (999999999999999+1; 99999999999999+1
 *   = 100000000000000 is shown); a division by zero "Unable to divide by zero"; anything else
 *   that does not parse "Syntax error" ("5+", "1X(2+3", ".", "1.5)2").
 */

export type CalcResult = { ok: true; text: string } | { ok: false; error: 'syntax' | 'zero' | 'overflow' };

export const OPS = '+-X/';

class Parser {
  i = 0;
  zero = false;
  constructor(public s: string) {}

  peek(): string {
    return this.s[this.i] ?? '';
  }

  /** sum := term (('+' | '-') term)* */
  sum(): number {
    let v = this.term();
    for (;;) {
      const c = this.peek();
      if (c !== '+' && c !== '-') return v;
      this.i++;
      const r = this.term();
      v = c === '+' ? v + r : v - r;
    }
  }

  /** term := factor (('X' | '/') factor)* */
  term(): number {
    let v = this.factor();
    for (;;) {
      const c = this.peek();
      if (c !== 'X' && c !== '/') return v;
      this.i++;
      const r = this.factor();
      if (c === '/' && r === 0) this.zero = true;
      v = c === 'X' ? v * r : v / r;
    }
  }

  /** factor := '-' factor | '(' sum ')' | number (a minus only where the firmware lets one be
   *  typed: at the start; after an operator it replaces the operator) */
  factor(): number {
    const c = this.peek();
    if (c === '-' && this.i === 0) {
      this.i++;
      return -this.factor();
    }
    if (c === '(') {
      this.i++;
      const v = this.sum();
      if (this.peek() !== ')') throw new Error('syntax');
      this.i++;
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(this.s.slice(this.i));
    if (!m) throw new Error('syntax');
    this.i += m[0].length;
    return parseFloat(m[0]);
  }
}

export function evaluate(expr: string): CalcResult {
  const p = new Parser(expr);
  let v: number;
  try {
    v = p.sum();
    if (p.i !== expr.length) throw new Error('syntax');
  } catch {
    return { ok: false, error: 'syntax' };
  }
  if (p.zero) return { ok: false, error: 'zero' };
  if (!isFinite(v) || Math.abs(v) >= 1e15) return { ok: false, error: 'overflow' };
  return { ok: true, text: format(v) };
}

/** a value as the answer shows it (see the top of the file) */
export function format(v: number): string {
  if (v === 0) return '0';
  const neg = v < 0;
  // 15 significant digits as an exact decimal: digits and the power of ten of the last one
  const [mant, ex] = Math.abs(v).toExponential(14).split('e');
  const digits = mant.replace('.', '');
  let exp = +ex - 14;   // value = digits * 10^exp
  let n = BigInt(digits);
  // to 5 decimals, half up
  if (exp < -5) {
    const cut = BigInt(10) ** BigInt(-5 - exp);
    n = (n + cut / BigInt(2)) / cut;
    exp = -5;
  }
  let s = n.toString();
  // place the point
  if (exp < 0) {
    s = s.padStart(-exp + 1, '0');
    s = s.slice(0, s.length + exp) + '.' + s.slice(s.length + exp);
  } else s = s + '0'.repeat(exp);
  // at most 15 characters, then no trailing zeros or point
  s = s.slice(0, 15);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '' || /^0*$/.test(s)) return '0';
  return (neg ? '-' : '') + s;
}

/** the number around position i of the expression (for the digit and decimal limits) */
export function numberAt(expr: string, i: number): string {
  let a = i, b = i;
  while (a > 0 && /[\d.]/.test(expr[a - 1])) a--;
  while (b < expr.length && /[\d.]/.test(expr[b])) b++;
  return expr.slice(a, b);
}
