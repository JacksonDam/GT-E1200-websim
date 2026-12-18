/**
 * The phone's T9 core (Tegic T9 V07.00.01, entry 0x5741C), ported line by line from
 * tools/fw/t9engine.py, which was checked against the firmware's own core under unicorn
 * (tools/fw/t9.py verify: every candidate list of 13,360 key sequences in both languages, and
 * random runs of letters, next / previous and clear, identical). Its data is the firmware's two
 * language databases, decoded by tools/fw/t9.py into assets/t9/t9.js (window.E1200_T9).
 *
 * The text editor (text/editor.ts) runs one Core per word it composes: the core's text is that
 * word, as the core keeps it in its own field (characters with an aux byte each: the key, case,
 * word start, explicit, chosen-before-punctuation).
 */
interface LangFields {
  nkeys: number; nmasknib: number; split: number; permkey0: number; nptr0: number; permstride: number;
  t9lo: number; t9up: number; base: number; prob: number; masks: number; ptr0: number; ptrg: number;
  instr: number; maskesc: number; instresc: number; thx: number[]; thy: number[]; thmask: number[];
  thinstr: number[]; nopermkeys: number; joinpunct: number; keystart: number[]; punctchars: string;
}
interface LangAsset { ldb: string; f: LangFields; t9: string[]; t9up: string[]; mt: string[]; mtup: string[] }
export interface T9Asset { en: LangAsset; pl: LangAsset; mtkey1: string; mtkey0: string; version: string }

declare global {
  interface Window {
    E1200_T9: T9Asset;
  }
}

export const SHIFT = 0x10, NEXT = 0x11, PREV = 0x12, CLEAR = 0x14;
const EXPLICIT = 0x80, UPPER = 0x40, START = 0x20, CHOSEN = 0x10;

/** a candidate's character: (key index, letter index or -1, the character when fixed) */
type Cell = [number, number, string | null];
type Obj = Cell[];

class Reader {
  pos = 0;
  constructor(public d: Uint8Array, public f: LangFields) {}

  nib(): number {
    const b = this.d[this.pos >> 1];
    const v = (this.pos & 1) === 0 ? b >> 4 : b & 15;
    this.pos++;
    return v;
  }

  be16(off: number) {
    return (this.d[off] << 8) | this.d[off + 1];
  }

  le16(off: number) {
    return this.d[off] | (this.d[off + 1] << 8);
  }

  le32(off: number) {
    return this.le16(off) + this.le16(off + 2) * 65536;
  }

  /** threshold-coded integers (0x25FE8) */
  thr(v: number, t: number[]): number {
    let i = 0;
    while (i < 3 && v >= t[i]) {
      v = this.nib() + ((v - t[i]) << 4);
      i++;
    }
    while (i > 0) {
      i--;
      v += t[i];
    }
    return v & 0xffff;
  }

  /** a node's child-key mask (0x589B2) */
  mask(): number {
    const f = this.f;
    const v = this.thr(this.nib(), f.thmask);
    if (v === f.maskesc) {
      let m = 0;
      for (let i = 0; i < f.nmasknib; i++) m = (m << 4) + this.nib();
      return m & 0xffff;
    }
    const w = this.be16(f.masks + ((3 * v - (v & 1)) >> 1));
    return v & 1 ? w & 0xfff : w >> 4;
  }

  /** an instruction (0x58624 + 0x247BC): [last, parent, letter] */
  instr(used: boolean[]): [boolean, number, number] {
    const f = this.f;
    const v = this.nib();
    const last = (v & 8) !== 0;
    let x = v & 7;
    if (f.split) x &= 3;
    x = this.thr(x, f.thinstr);
    if (x === f.instresc) {
      let a = this.nib() << 4;
      a = (a + this.nib()) & 0x1f;
      const b = this.nib();
      return [last, a, b];
    }
    const idx = x > f.instresc ? x - 1 : x;
    let p = 0, n = 0;
    while (p < 64) {
      if (!used[p]) {
        if (n === idx) break;
        n++;
      }
      p++;
    }
    if (p < 64) used[p] = true;
    else p = 64 + idx - n;
    const w = this.be16(f.instr + 2 * p);
    return [last, w & 0xff, w >> 8];
  }

  node(): Array<[number, number]> {
    const used: boolean[] = new Array(64).fill(false);
    const out: Array<[number, number]> = [];
    for (;;) {
      const [last, a, b] = this.instr(used);
      out.push([a, b]);
      if (last) return out;
    }
  }

  /** a child block's pointer (0x58888) */
  pointer(): number {
    const f = this.f;
    const n = this.nib();
    if (n === 0) return 0;
    if (n <= f.nptr0) return f.base + this.le32(f.ptr0 + 4 * (n - 1));
    const x = this.thr(n - f.nptr0 - 1, f.thx);
    const y = this.thr(this.nib(), f.thy);
    const g = f.ptrg + 6 * x;
    return f.base + this.le32(g + 2) + this.le16(g) * y;
  }
}

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** One language database: the trie walk (0x1E73E) and what the core derives from it. */
export class Ldb {
  f: LangFields;
  data: Uint8Array;
  r: Reader;
  punct: string;

  constructor(public lang: LangAsset) {
    this.f = lang.f;
    this.data = b64(lang.ldb);
    this.r = new Reader(this.data, this.f);
    this.punct = lang.f.punctchars;
  }

  /** the context-dependent letter order (0x58D76) */
  perm(prevkey: number, prevletter: number, key: number, letter: number): number {
    const f = this.f;
    if (prevkey < 0 || letter > 3 || prevletter > 3) return letter;
    if ((f.nopermkeys >> prevkey) & 1 || (f.nopermkeys >> key) & 1) return letter;
    const b = this.data[f.prob + (prevkey - f.permkey0) * 4 * f.permstride + prevletter * f.permstride + key - f.permkey0];
    return (b >> (2 * letter)) & 3;
  }

  char(key: number, letter: number, upper: boolean): string {
    const f = this.f;
    return String.fromCharCode(this.r.le16((upper ? f.t9up : f.t9lo) + 2 * (f.keystart[key] + letter)));
  }

  private walk(keys: number[]): [Array<Array<[number, number]>>, number] | null {
    const r = this.r, f = this.f;
    r.pos = f.base;
    const nodes: Array<Array<[number, number]>> = [];
    let after = 0;
    for (let d = 0; d < keys.length; d++) {
      const k = keys[d];
      const m = r.mask();
      if (!((m >> k) & 1)) return null;
      let nk = 0;
      for (let i = 0; i < f.nkeys; i++) if ((m >> i) & 1) nk++;
      let idx = 1;
      for (let x = 0; x < k; x++)
        if ((m >> x) & 1) {
          idx++;
          r.node();
          r.pointer();
        }
      nodes.push(r.node());
      after = nk - idx;
      if (d < keys.length - 1) {
        const p = r.pointer();
        if (p) r.pos = p;
        else
          for (let i = 0; i < after; i++) {
            r.node();
            r.pointer();
          }
      }
    }
    return [nodes, after];
  }

  /** the valid objects at the end of the key sequence, and how many count as words (0x394FA) */
  candidates(keys: number[]): [Obj[], number] {
    if (keys.length === 0 || keys.length > 32) return [[], 0];
    const w = this.walk(keys);
    if (!w) return [[], 0];
    const [nodes, after] = w;
    let prev: Obj[] = [[]];
    let n = 0x20;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], node = nodes[i];
      let c = 0;
      for (const [a] of node) {
        if (a < n) c++;
        else break;
      }
      const cur: Obj[] = [];
      for (let j = 0; j < c; j++) {
        const [a, b] = node[j];
        const par = i > 0 ? prev[a] : [];
        const pk = i > 0 ? par[par.length - 1][0] : -1;
        const pl = i > 0 ? par[par.length - 1][1] : 0;
        cur.push([...par, [k, this.perm(pk, pl, k, b), null]]);
      }
      prev = cur;
      n = c;
      if (c === 0) return [[], 0];
    }
    const r = this.r;
    const p = r.pointer();
    if (p) r.pos = p;
    else
      for (let i = 0; i < after; i++) {
        r.node();
        r.pointer();
      }
    const m = r.mask();
    let cont = 0;
    for (let i = 0; i < this.f.nkeys; i++)
      if ((m >> i) & 1) {
        for (const [a] of r.node()) if (a < 32) cont |= 1 << a;
        r.pointer();
      }
    let words = 0;
    for (let i = n - 1; i >= 0; i--)
      if (!((cont >> i) & 1)) {
        words = i + 1;
        break;
      }
    return [prev, words];
  }
}

/** The user database (the core keeps it at 0xA80769E8, 1 KB, outside the field: it outlives an
 *  editor): each kept word counts a use; later lists of its keys offer the used words first,
 *  most used first, ties in LDB order (spelled words the LDB lacks before LDB words). Not
 *  modelled: its capacity and any ageing. */
export class Udb {
  entries: Array<{ keys: number[]; word: string; count: number; cells: Obj }> = [];

  use(keys: number[], word: string, cells: Obj) {
    for (const e of this.entries)
      if (same(e.keys, keys) && e.word === word) {
        e.count++;
        return;
      }
    this.entries.push({ keys: keys.slice(), word, count: 1, cells });
  }
}

function same(a: number[], b: number[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** The core's state for one word (t9engine.py Engine): text and aux bytes, the cursor at the
 *  end, the composed run (`word` characters before the cursor), the candidate list and the
 *  selection, the shift (bit 0 one-shot upper, bit 1 caps lock). */
export class Core {
  text: string[] = [];
  aux: number[] = [];
  cur = 0;
  word = 0;
  sel = 0;
  lst: Obj[] = [];
  shift: number;

  constructor(public ldb: Ldb, public udb: Udb, public asset: LangAsset, shift: number, public maxlen = 64) {
    this.shift = shift;
  }

  private cellChar(cell: Cell, upper: boolean): string {
    const [key, letter, ch] = cell;
    return ch !== null ? ch : this.ldb.char(key, letter, upper);
  }

  private render(cells: Obj, start: number): string[] {
    const out: string[] = [];
    for (let i = 0; i < cells.length; i++) {
      const up = start + i < this.aux.length ? (this.aux[start + i] & UPPER) !== 0 : false;
      out.push(this.cellChar(cells[i], up));
    }
    return out;
  }

  private compKeys(): number[] {
    const s = this.cur - this.word;
    const out: number[] = [];
    for (let i = s; i < this.cur; i++) out.push(this.aux[i] & 15);
    return out;
  }

  private lower(cells: Obj): string {
    return cells.map((c) => this.cellChar(c, false)).join('').toLowerCase();
  }

  private punctList(): [Obj[], number] {
    const [objs] = this.ldb.candidates([0]);
    const out: Obj[] = [...this.ldb.punct].map((ch) => [[0, -1, ch] as Cell]);
    const seen = new Set(out.map((o) => this.lower(o)));
    for (const o of objs)
      if (!seen.has(this.lower(o))) {
        seen.add(this.lower(o));
        out.push(o);
      }
    return [out, this.ldb.punct.length];
  }

  private keeps(o: Obj, fixed: Array<[number, string]>) {
    const lo = this.lower(o);
    for (const [i, ch] of fixed) if (i >= lo.length || lo[i] !== ch) return false;
    return true;
  }

  /** the candidate list (0x3394C), filtered by what the word must keep; null: split */
  private build(keys: number[], fixed: Array<[number, string]>, comp: string[] | null): Obj[] | null {
    const out = this.buildRaw(keys, fixed, comp);
    if (out === null || !fixed.length) return out;
    const kept = out.filter((o) => this.keeps(o, fixed));
    return kept.length ? kept : null;
  }

  private buildRaw(keys: number[], fixed: Array<[number, string]>, comp: string[] | null): Obj[] | null {
    let [objs, words] = this.ldb.candidates(keys);
    if (fixed.length) {
      const objs2 = objs.filter((o) => this.keeps(o, fixed));
      words = objs2.length < objs.length ? 0 : words;
      objs = objs2;
    }
    const n = keys.length;
    const out: Obj[] = [];
    const seen = new Set<string>();
    const add = (o: Obj) => {
      const s = this.lower(o);
      if (!seen.has(s)) {
        seen.add(s);
        out.push(o);
      }
    };
    const has0 = (a: number[]) => a.includes(0);
    if (keys[n - 1] === 0) {
      let i0 = n - 1;
      while (i0 > 0 && keys[i0 - 1] === 0) i0--;
      if (n === 1) {
        for (const o of this.punctList()[0]) add(o);
        return out;
      }
      if (i0 === 0) {
        if (!objs.length) return null;
        i0 = n - 1;
      } else if (n - i0 > 1) return null;
      else if (has0(keys.slice(1, i0)) && !objs.length) return null;
      const prefix = this.prefixCells(keys.slice(0, i0), comp);
      let pl: Obj[], first: number;
      if (n - i0 === 1) [pl, first] = this.punctList();
      else {
        pl = this.build(keys.slice(i0), [], comp === null ? null : comp.slice(i0)) ?? [];
        first = pl.length;
      }
      for (const o of objs.slice(0, words)) add(o);
      for (const o of pl.slice(0, first)) add([...prefix, ...o]);
      for (const o of objs.slice(words)) add(o);
      for (const o of pl.slice(first)) add([...prefix, ...o]);
      return out;
    }
    if (has0(keys)) {
      if (!objs.length) return null;
      let i1 = n;
      while (keys[i1 - 1] !== 0) i1--;
      let i0 = i1 - 1;
      while (i0 > 0 && keys[i0 - 1] === 0) i0--;
      for (const o of objs) add(o);
      const prefix = this.prefixCells(keys.slice(0, i0), comp);
      const [tail] = this.ldb.candidates(keys.slice(i0));
      const best = this.joined(keys.slice(i0, i1), comp === null ? null : comp.slice(i0, i1));
      const [xobjs] = this.ldb.candidates(keys.slice(i1));
      for (const o of tail) add([...prefix, ...o]);
      for (const o of xobjs) add([...prefix, ...best, ...o]);
      return out;
    }
    if (!objs.length && keys.includes(9) && keys.length > 1) return null;
    if (this.udb.entries.length) {
      const learned: Array<[number, number, Obj]> = [];
      for (let i = 0; i < objs.length; i++)
        for (const e of this.udb.entries)
          if (same(e.keys, keys) && e.word === this.lower(objs[i])) learned.push([-e.count, i, objs[i]]);
      for (const e of this.udb.entries)
        if (same(e.keys, keys) && !objs.some((o) => this.lower(o) === e.word)) learned.push([-e.count, -1, e.cells]);
      learned.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (const t of learned) add(t[2]);
    }
    for (const o of objs) add(o);
    for (const e of this.udb.entries)
      if (e.keys.length > n && same(e.keys.slice(0, n), keys)) add(e.cells.slice(0, n));
    return out;
  }

  private prefixCells(keys: number[], comp: string[] | null): Obj {
    if (comp === null) return this.settle(keys, null);
    return keys.map((k, i) => [k, -1, comp[i]] as Cell);
  }

  private joined(keys: number[], text: string[] | null): Obj {
    if (keys.length === 1) return [[0, -1, String.fromCharCode(this.ldb.f.joinpunct)]];
    const p = this.build(keys, [], text) ?? [];
    return p.length ? p[0] : [];
  }

  private settle(keys: number[], text: string[] | null): Obj {
    const n = keys.length;
    if (n === 0) return [];
    if (keys[n - 1] === 0) {
      let i0 = n - 1;
      while (i0 > 0 && keys[i0 - 1] === 0) i0--;
      if (i0 > 0) {
        const w = this.build(keys.slice(0, i0), [], text === null ? null : text.slice(0, i0)) ?? [];
        return [...(w.length ? w[0] : []), ...this.joined(keys.slice(i0), text === null ? null : text.slice(i0))];
      }
      return this.joined(keys, text);
    }
    const p = this.build(keys, [], text) ?? [];
    return p.length ? p[0] : [];
  }

  private place(cells: Obj) {
    const s = this.cur - this.word;
    this.text.splice(s, this.cur - s, ...this.render(cells, s));
  }

  private flags(key: number) {
    return this.shift & 3 ? key | UPPER : key;
  }

  /** a letter or punctuation key (key index: 0 = key 1 .. 8 = key 9); 0 ok, 6 full, 7 no word */
  key(kidx: number): number {
    if (this.text.length >= this.maxlen || this.word >= 64) return 6;
    if (this.cur > 0 && this.word > 0) {
      const prevkey = this.aux[this.cur - 1];
      const punct = kidx === 0 || (prevkey & 15) === 0 || (prevkey & EXPLICIT) !== 0;
      if (punct && this.sel > 1) this.aux[this.cur - 1] |= CHOSEN;
      else this.aux[this.cur - 1] &= ~CHOSEN & 0xff;
    }
    let flags = this.flags(kidx);
    if (this.word === 0) flags |= START;
    const save = { text: this.text.slice(), aux: this.aux.slice(), cur: this.cur, word: this.word, sel: this.sel, lst: this.lst.slice() };
    this.text.splice(this.cur, 0, '?');
    this.aux.splice(this.cur, 0, flags);
    this.cur++;
    this.word++;
    const keys = this.compKeys();
    const s = this.cur - this.word;
    let lst = this.build(keys, this.fixedText(s), this.text.slice(s, this.cur));
    if (lst === null) lst = this.split(keys);
    if (this.shift === 1) this.shift = 0;   // a rejected key still uses up the shift
    if (!lst.length) {
      ({ text: this.text, aux: this.aux, cur: this.cur, word: this.word, sel: this.sel, lst: this.lst } = save);
      return 7;
    }
    this.lst = lst;
    this.sel = 1;
    this.place(lst[0]);
    return 0;
  }

  private fixedText(s: number): Array<[number, string]> {
    let last = -1;
    for (let i = s; i < this.cur - 1; i++) if (this.aux[i] & CHOSEN) last = i;
    const out: Array<[number, string]> = [];
    for (let i = s; i < this.cur; i++)
      if (i <= last || this.aux[i] & EXPLICIT) out.push([i - s, this.text[i].toLowerCase()]);
    return out;
  }

  private split(keys: number[]): Obj[] {
    const n = keys.length;
    const s = this.cur - this.word;
    let i1 = n;
    while (i1 > 0 && keys[i1 - 1] !== 0) i1--;
    let i0 = i1;
    while (i0 > 0 && keys[i0 - 1] === 0) i0--;
    const starts: number[] = [];
    if (i1 > 0 && !(this.aux[s + i1 - 1] & CHOSEN) && i0 > 0) starts.push(i0);
    if (i1 > 0 && i1 < n) starts.push(i1);
    if (!starts.includes(n - 1)) starts.push(n - 1);
    for (const st of starts) {
      const lst = this.build(keys.slice(st), [], this.text.slice(s + st, this.cur));
      if (lst && lst.length) {
        let chosen = false;
        for (let i = s; i < s + st; i++) if (this.aux[i] & (CHOSEN | EXPLICIT)) chosen = true;
        if (!chosen) {
          const pre = this.settle(keys.slice(0, st), this.text.slice(s, s + st));
          if (pre.length) this.text.splice(s, st, ...this.render(pre, s));
        }
        this.word = n - st;
        this.aux[this.cur - this.word] |= START;
        return lst;
      }
    }
    return [];
  }

  /** next (1) / previous (-1) candidate, wrapping */
  cycle(d: 1 | -1): number {
    if (this.word === 0 || !this.lst.length) return 7;
    const n = this.lst.length;
    this.sel = ((this.sel - 1 + d + n) % n) + 1;
    this.place(this.lst[this.sel - 1]);
    return 0;
  }

  /** Clear: the word's last key (its list rebuilt), or with one key left the character */
  clear(): number {
    this.shift &= 2;
    if (this.word > 1) {
      this.text.splice(this.cur - 1, 1);
      this.aux.splice(this.cur - 1, 1);
      this.cur--;
      this.word--;
      const keys = this.compKeys();
      const s = this.cur - this.word;
      const lst = this.build(keys, [], null) ?? [];
      this.lst = lst;
      this.sel = 1;
      if (this.aux[this.cur - 1] & CHOSEN) {
        const want = this.text.slice(s, this.cur).join('').toLowerCase();
        for (let i = 0; i < lst.length; i++) if (this.lower(lst[i]) === want) this.sel = i + 1;
      }
      if (lst.length) this.place(lst[this.sel - 1]);
      return 0;
    }
    if (this.cur === 0) return 3;
    this.text.splice(this.cur - 1, 1);
    this.aux.splice(this.cur - 1, 1);
    this.cur--;
    this.word = 0;
    this.sel = 0;
    this.lst = [];
    return 0;
  }

  private keyOf(c: string): number {
    for (let k = 0; k < 10; k++) if (this.asset.t9[k].includes(c.toLowerCase()) || this.asset.t9up[k].includes(c)) return k;
    return 0;
  }

  /** event 4: an explicit character (a held digit) fixed inside the word */
  char(c: string): number {
    if (this.text.length >= this.maxlen || this.word >= 64) return 6;
    const kidx = this.keyOf(c);
    let flags = EXPLICIT | kidx;
    if (this.word === 0) flags |= START;
    this.text.splice(this.cur, 0, c);
    this.aux.splice(this.cur, 0, flags);
    this.cur++;
    this.word++;
    const keys = this.compKeys();
    const s = this.cur - this.word;
    let lst = this.build(keys, this.fixedText(s), this.text.slice(s, this.cur));
    if (!lst || !lst.length) {
      this.word = 1;
      this.aux[this.cur - 1] |= START;
      lst = [[[kidx, -1, c]]];
    }
    this.lst = lst;
    this.sel = 1;
    this.place(lst[0]);
    return 0;
  }

  /** A word already in the text composed again (t9engine.py reactivate_span): its keys from its
   *  letters, its case as it is, the selection on it in its list; false if it is not in it. */
  reopen(chars: string[]): boolean {
    const keys: number[] = [];
    for (const c of chars) {
      const k = this.keyOf(c);
      if (!this.asset.t9[k].includes(c.toLowerCase()) && !this.asset.t9up[k].includes(c)) return false;
      keys.push(k);
    }
    this.text = chars.slice();
    this.aux = chars.map((c, i) => keys[i] | (c !== c.toLowerCase() ? UPPER : 0) | (i === 0 ? START : 0));
    this.cur = this.word = chars.length;
    const lst = this.build(keys, [], chars) ?? [];
    const want = chars.join('').toLowerCase();
    for (let i = 0; i < lst.length; i++)
      if (this.lower(lst[i]) === want) {
        this.lst = lst;
        this.sel = i + 1;
        return true;
      }
    return false;
  }

  /** Spell > Add: kept as a user word (as typed; t9engine.py add_word) */
  learnWord(word: string) {
    const keys: number[] = [];
    const cells: Obj = [];
    for (const c of word) {
      const k = this.keyOf(c);
      keys.push(k);
      cells.push([k, -1, c.toLowerCase()]);
    }
    if ([...word].length >= 2 && !keys.includes(0)) this.udb.use(keys, word.toLowerCase(), cells);
  }
}
