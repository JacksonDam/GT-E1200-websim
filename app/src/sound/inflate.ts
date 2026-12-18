/**
 * Raw DEFLATE (RFC 1951) decoding, synchronous, for assets/sounds/sounds.js: the page opens from
 * file://, so the sound data is a plain script, and a decoder of our own keeps loading synchronous
 * and deterministic (DecompressionStream is asynchronous).
 */
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163,
  195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** canonical Huffman code: counts per length, symbols in code order */
interface Huff { counts: Uint16Array; symbols: Uint16Array }

function huff(lengths: ArrayLike<number>, n: number): Huff {
  const counts = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(n);
  for (let i = 0; i < n; i++) counts[lengths[i]]++;
  counts[0] = 0;
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  for (let i = 0; i < n; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
  return { counts, symbols };
}

let FIXED_LIT: Huff | null = null, FIXED_DIST: Huff | null = null;

export function inflateRaw(src: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(1024, src.length * 4));
  let n = 0, pos = 0, bit = 0, bits = 0;
  const need = (k: number) => {
    while (bits < k) {
      if (pos >= src.length) throw new Error('inflate: truncated');
      bit |= src[pos++] << bits;
      bits += 8;
    }
  };
  const get = (k: number) => {
    if (!k) return 0;
    need(k);
    const v = bit & ((1 << k) - 1);
    bit >>>= k;
    bits -= k;
    return v;
  };
  const grow = (k: number) => {
    if (n + k <= out.length) return;
    const o = new Uint8Array(Math.max(out.length * 2, n + k));
    o.set(out.subarray(0, n));
    out = o;
  };
  const decode = (h: Huff) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= get(1);
      const c = h.counts[len];
      if (code - first < c) return h.symbols[index + code - first];
      index += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    throw new Error('inflate: bad code');
  };
  for (;;) {
    const final = get(1), type = get(2);
    if (type === 0) {
      bit = 0;
      bits = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      grow(len);
      out.set(src.subarray(pos, pos + len), n);
      n += len;
      pos += len;
    } else {
      let lit: Huff, dist: Huff;
      if (type === 1) {
        if (!FIXED_LIT) {
          const l = new Uint8Array(288);
          l.fill(8, 0, 144);
          l.fill(9, 144, 256);
          l.fill(7, 256, 280);
          l.fill(8, 280, 288);
          FIXED_LIT = huff(l, 288);
          FIXED_DIST = huff(new Uint8Array(30).fill(5), 30);
        }
        lit = FIXED_LIT;
        dist = FIXED_DIST!;
      } else if (type === 2) {
        const hlit = get(5) + 257, hdist = get(5) + 1, hclen = get(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) cl[CL_ORDER[i]] = get(3);
        const clh = huff(cl, 19);
        const lens = new Uint8Array(hlit + hdist);
        for (let i = 0; i < hlit + hdist;) {
          const sym = decode(clh);
          if (sym < 16) lens[i++] = sym;
          else {
            let rep = 0, val = 0;
            if (sym === 16) {
              val = lens[i - 1];
              rep = 3 + get(2);
            } else if (sym === 17) rep = 3 + get(3);
            else rep = 11 + get(7);
            while (rep--) lens[i++] = val;
          }
        }
        lit = huff(lens.subarray(0, hlit), hlit);
        dist = huff(lens.subarray(hlit), hdist);
      } else throw new Error('inflate: bad block');
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) {
          grow(1);
          out[n++] = sym;
        } else if (sym === 256) break;
        else {
          const s = sym - 257, len = LEN_BASE[s] + get(LEN_EXTRA[s]);
          const d = decode(dist), back = DIST_BASE[d] + get(DIST_EXTRA[d]);
          grow(len);
          for (let i = 0; i < len; i++, n++) out[n] = out[n - back];
        }
      }
    }
    if (final) break;
  }
  return out.subarray(0, n);
}
