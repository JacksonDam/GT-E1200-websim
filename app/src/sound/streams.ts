import { inflateRaw } from './inflate';

/**
 * The phone's melodies and alerts: per sound, the frames the firmware's Sonivox EAS hands the DSP
 * every 6.4 ms, recorded on e1200-hle by tools/fw/sounds.py into assets/sounds/sounds.js (its
 * docstring has the encoding). Decoded on first use.
 */
export interface NoteOn {
  slot: number;
  gain: number[];    // 4 x Q15: envelope x operator level
  out: number[];     // 4 x Q15: the operators' output levels
  vgain: number;     // Q15
  alg: number;       // byte 18 (& 7: the algorithm)
  feedback: number;  // byte 19
}
export interface Update {
  slot: number;
  gain: number[];    // 4 x Q15
  pitch: number[];   // 4 x cents (u16, as e1200-hle reads them), MIDI note 69 = 6900
  vgain: number;
}
export interface Frame {
  notes: NoteOn[];
  ups: Update[];        // the slots with an update, low first
  pcm0: Int16Array | null;   // the MCU's own wavetable voices (+0x7D4); null: none or all zero
  pcm1: Int16Array | null;   // the second chunk (+0x8D4)
}
export interface SoundInfo {
  name: string;      // as the phone names it ("Tripping.mid", "Message tone 1")
  source: string;    // the file or the .cla table entry
  frames: number;
}

interface Doc {
  rate: number;
  frame: number;
  sounds: Record<string, SoundInfo & { data: string }>;
}

function doc(): Doc | null {
  return (window as unknown as { E1200_SOUNDS?: Doc }).E1200_SOUNDS ?? null;
}

export function soundIds(): string[] {
  return Object.keys(doc()?.sounds ?? {});
}

export function soundInfo(id: string): SoundInfo | null {
  const s = doc()?.sounds[id];
  return s ? { name: s.name, source: s.source, frames: s.frames } : null;
}

const cache = new Map<string, Frame[]>();

export function frames(id: string): Frame[] | null {
  const hit = cache.get(id);
  if (hit) return hit;
  const s = doc()?.sounds[id];
  if (!s) return null;
  const bin = atob(s.data);
  const z = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) z[i] = bin.charCodeAt(i);
  const b = inflateRaw(z);
  let p = 0;
  const u8 = () => b[p++];
  const u16 = () => {
    const v = b[p] | (b[p + 1] << 8);
    p += 2;
    return v;
  };
  const s16 = (v: number) => (v << 16) >> 16;
  const prevUp: number[][] = [];
  const prevPcm = [0, 0];
  const out: Frame[] = [];
  for (let f = 0; f < s.frames; f++) {
    const notes: NoteOn[] = [];
    for (let n = u8(); n > 0; n--) {
      const slot = u8();
      const w: number[] = [];
      for (let i = 0; i < 8; i++) w.push(u16());
      const vgain = u16(), alg = u8(), feedback = u8();
      notes.push({ slot, gain: w.slice(0, 4), out: w.slice(4, 8), vgain, alg, feedback });
    }
    const mask = (u16() | (u16() << 16)) >>> 0;
    const ups: Update[] = [];
    for (let k = 0; k < 32; k++) {
      if (!((mask >>> k) & 1)) continue;
      const prev = prevUp[k] ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const cur = prev.map((v) => (v + u16()) & 0xffff);
      prevUp[k] = cur;
      ups.push({ slot: k, gain: cur.slice(0, 4), pitch: cur.slice(4, 8), vgain: cur[8] });
    }
    const chunks = u8();
    const pcm: Array<Int16Array | null> = [null, null];
    for (let j = 0; j < 2; j++) {
      if (!((chunks >> j) & 1)) continue;
      const a = new Int16Array(128);
      for (let i = 0; i < 128; i++) {
        prevPcm[j] = s16((prevPcm[j] + u16()) & 0xffff);
        a[i] = prevPcm[j];
      }
      pcm[j] = a;
    }
    out.push({ notes, ups, pcm0: pcm[0], pcm1: pcm[1] });
  }
  if (p !== b.length) throw new Error(`sounds: ${id} decoded ${p} of ${b.length} bytes`);
  cache.set(id, out);
  return out;
}
