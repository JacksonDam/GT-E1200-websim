import type { Frame } from './streams';

/**
 * The DSP's sound side, as e1200-hle stands in for it (its src/devices/sound.cpp, ported line by
 * line, in single precision like the C++: every float operation is rounded with Math.fround, and
 * the multiply-adds the compiler fuses on arm64 are fused here too, so the samples are e1200-hle's
 * own).
 *
 * - The frame clock: a tick every 6.4 ms (128 samples at 20 kHz) while anything sounds or the MCU
 *   hands over frames; it starts when something is written (a frame waiting, a tone) and stops
 *   after 16 silent ticks.
 * - Each tick takes the MCU's frame if one is waiting (note-on and update records of up to 32 FM
 *   voices and the MCU's own 128 PCM samples), renders the FM voices with a 4-operator engine whose
 *   routing, modulation depth and feedback scale e1200-hle infers (the DSP's code is not in the
 *   image), adds the tone generator's three sines and the network's in-band tone, and hands 128
 *   samples to the sink.
 * - A voice the MCU stops updating fades out over the next frame; a voice still on when the MCU
 *   stops handing over frames keeps sounding at its last gains (e1200-hle's behaviour, kept).
 *
 * Times are integer nanoseconds of the phone's time (ms since power-on x 1e6), as e1200-hle's.
 */
export const RATE = 20000;
export const FRAME = 128;
export const FRAME_NS = 6_400_000;

const f32 = Math.fround;
/** a * b + c rounded once (arm64 fmadd; the product of two floats is exact in a double) */
const fma = (a: number, b: number, c: number) => f32(a * b + c);

// Which operators reach the output for each algorithm: the firmware's table at 0x106F8.
const CARRIERS = [0xf, 0xe, 0xa, 0x6, 0x2, 0x2, 0x0, 0x0];
// e1200-hle's inferred routing [I]: per operator, the operators that modulate it.
const MODS = [[0, 0, 0, 0], [0, 1, 1, 1], [0, 1, 0, 4], [0, 1, 8, 0], [4, 1, 8, 0], [0, 0xd, 0, 0], [0, 0, 0, 0],
  [0, 0, 0, 0]];
const ORDER = [[0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 3, 2], [3, 2, 0, 1], [0, 2, 3, 1], [0, 1, 2, 3],
  [0, 1, 2, 3]];
const MOD_DEPTH = 0.5;
const FB_DEPTH = f32(0.5 / 256);
const TWO32 = 4294967296;

const SINE_BITS = 12;
const SINE = new Float32Array((1 << SINE_BITS) + 1);
for (let i = 0; i <= 1 << SINE_BITS; i++) SINE[i] = Math.sin((2 * Math.PI * i) / (1 << SINE_BITS));
const FRAC = 1 / (1 << (32 - SINE_BITS));

/** e1200-hle's table sine of a 32-bit phase, linearly interpolated */
function sine(phase: number): number {
  const i = phase >>> (32 - SINE_BITS);
  const f = f32((phase & ((1 << (32 - SINE_BITS)) - 1)) * FRAC);
  const a = SINE[i];
  return fma(f32(SINE[i + 1] - a), f, a);
}

function phaseInc(cents: number): number {
  const hz = 440.0 * Math.pow(2.0, (cents - 6900.0) / 1200.0);
  const inc = (hz / RATE) * TWO32;
  return inc >= 4294967295.0 ? 0xffffffff : Math.trunc(inc) >>> 0;
}

/** float to s32 as arm64's fcvtzs does it: truncate toward zero, saturate */
function toS32(x: number): number {
  if (x >= 2147483647) return 2147483647;
  if (x <= -2147483648) return -2147483648;
  return Math.trunc(x) | 0;
}

/** round to nearest, ties to even (lrint) */
function lrint(x: number): number {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

class Op {
  phase = 0;
  gain = 0;
  target = 0;
  out = 0;
  pitch = 0;
}

class Voice {
  on = false;
  ending = false;
  /** the audio path closed under it (closePath): rendered as ever, not heard */
  muted = false;
  alg = 0;
  feedback = 0;
  vgain = 0;
  vtarget = 0;
  op = [new Op(), new Op(), new Op(), new Op()];
  fb1 = 0;
  fb2 = 0;
}

interface Tone { phase: number; freq: number; amp: number }

/** What the MCU has waiting for the DSP at a tick: the empty frame of a mode switch, a frame, or
 *  nothing. */
export type Waiting = 'empty' | Frame | null;

export class Dsp {
  /** the MCU's side: asked once per tick for the frame waiting then (and that frame is taken) */
  mcu: ((atNs: number) => Waiting) | null = null;
  /** the network's in-band tone on the traffic channel: adds to mix, true while it has sound */
  downlink: ((atNs: number, mix: Float32Array) => boolean) | null = null;
  /** schedule fn at a phone time in ns (system/clock) */
  schedule: (atNs: number, fn: () => void) => void = () => undefined;
  /** 128 samples, the first due at atNs */
  sink: (atNs: number, out: Int16Array) => void = () => undefined;

  private voices = Array.from({ length: 32 }, () => new Voice());
  private tones: Tone[] = [{ phase: 0, freq: 0, amp: 0 }, { phase: 0, freq: 0, amp: 0 }, { phase: 0, freq: 0, amp: 0 }];
  private ticking = false;
  private nextTick = 0;
  private idleTicks = 0;
  private mix = new Float32Array(FRAME);

  get running() {
    return this.ticking;
  }

  /** the time of the next tick if the clock runs */
  get next() {
    return this.ticking ? this.nextTick : null;
  }

  /** The tone generator's three {frequency Hz, amplitude Q15} pairs, as the L1 writes them. */
  setTones(nowNs: number, pairs: Array<[number, number]>) {
    let start = false;
    for (let i = 0; i < 3; i++) {
      const [f, a] = pairs[i] ?? [0, 0];
      const t = this.tones[i];
      if (a && !t.amp) t.phase = 0;
      t.freq = f;
      t.amp = a;
      if (a) start = true;
    }
    if (start) this.kick(nowNs);
  }

  /** The audio path closed (the web's own, not e1200-hle's: sound/index.ts closePath): the FM
   *  voices still on are no longer heard. They go on otherwise as e1200-hle's do (rendered,
   *  keeping the frame clock running, ended by the next stream's first frame), so every later
   *  sound comes out exactly as e1200-hle's; a frame that updates one makes it heard again. The
   *  tone generator is the L1's and keeps its tones. */
  closePath() {
    for (const v of this.voices) if (v.on) v.muted = true;
  }
  private unheard = new Float32Array(FRAME);

  /** Something was written (a frame waiting, a tone, the network's tone): start the clock. */
  kick(nowNs: number) {
    if (this.ticking) return;
    this.ticking = true;
    this.idleTicks = 0;
    this.nextTick = nowNs;
    this.schedule(nowNs, () => this.tick());
  }

  private busy() {
    for (const v of this.voices) if (v.on) return true;
    for (const t of this.tones) if (t.amp) return true;
    return false;
  }

  private takeFrame(fr: Frame, mix: Float32Array) {
    const noted = new Map<number, Frame['notes'][number]>();
    for (const n of fr.notes) noted.set(n.slot, n);
    const updated = new Map<number, Frame['ups'][number]>();
    for (const u of fr.ups) updated.set(u.slot, u);
    for (let k = 0; k < 32; k++) {
      let v = this.voices[k];
      const n = noted.get(k);
      if (n) {
        v = this.voices[k] = new Voice();
        v.on = true;
        for (let i = 0; i < 4; i++) {
          v.op[i].gain = v.op[i].target = f32(n.gain[i] / 32768);
          v.op[i].out = f32(n.out[i] / 32768);
        }
        v.vgain = v.vtarget = f32(n.vgain / 32768);
        v.alg = n.alg & 7;
        v.feedback = n.feedback;
      }
      const u = updated.get(k);
      if (u) {
        v.muted = false;
        for (let i = 0; i < 4; i++) {
          v.op[i].target = f32(u.gain[i] / 32768);
          v.op[i].pitch = u.pitch[i] & 0xffff;   // read unsigned, as e1200-hle does
        }
        v.vtarget = f32(u.vgain / 32768);
      } else if (v.on) {
        v.ending = true;
        for (const o of v.op) o.target = 0;
        v.vtarget = 0;
      }
    }
    const c0 = fr.pcm0, c1 = fr.pcm1;
    if (c0 || c1) {
      for (let i = 0; i < FRAME; i++) {
        let s = 0;
        if (c0) s = f32(s + c0[i]);
        if (c1) s = f32(s + c1[i]);
        if (c0 && c1) s = f32(s * 0.5);
        mix[i] = fma(s, 1 / 32768, mix[i]);
      }
    }
  }

  private renderVoice(v: Voice, mix: Float32Array) {
    const carriers = CARRIERS[v.alg], mods = MODS[v.alg], order = ORDER[v.alg];
    const inc = [0, 0, 0, 0], dg = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      inc[i] = phaseInc(v.op[i].pitch);
      dg[i] = f32(f32(v.op[i].target - v.op[i].gain) / FRAME);
    }
    const dv = f32(f32(v.vtarget - v.vgain) / FRAME);
    const y = [0, 0, 0, 0];
    for (let n = 0; n < FRAME; n++) {
      y[0] = y[1] = y[2] = y[3] = 0;
      for (let j = 0; j < 4; j++) {
        const i = order[j];
        const o = v.op[i];
        let m = 0;
        for (let s = 0; s < 4; s++) if ((mods[i] >> s) & 1) m = f32(m + y[s]);
        let ph = f32(m * MOD_DEPTH);
        if (i === 0 && v.feedback > 0) ph = fma(f32(f32(f32(v.fb1 + v.fb2) * 0.5) * v.feedback), FB_DEPTH, ph);
        const p = (o.phase + (toS32(f32(ph * TWO32)) >>> 0)) >>> 0;
        y[i] = f32(sine(p) * o.gain);
        o.phase = (o.phase + inc[i]) >>> 0;
        o.gain = f32(o.gain + dg[i]);
      }
      v.fb2 = v.fb1;
      v.fb1 = y[0];
      let out = 0;
      for (let i = 0; i < 4; i++) if ((carriers >> i) & 1) out = fma(y[i], v.op[i].out, out);
      // `mix += out * vgain * FM_LEVEL`: FM_LEVEL is 1, so the compiler drops that multiply and the
      // add it was fused with is a plain one
      mix[n] = f32(mix[n] + f32(out * v.vgain));
      v.vgain = f32(v.vgain + dv);
    }
    for (let i = 0; i < 4; i++) v.op[i].gain = v.op[i].target;
    v.vgain = v.vtarget;
  }

  private tick() {
    const at = this.nextTick;
    const mix = this.mix;
    mix.fill(0);
    const w = this.mcu ? this.mcu(at) : null;
    if (w) {
      if (w !== 'empty') this.takeFrame(w, mix);
      this.idleTicks = 0;
    }
    for (const v of this.voices) {
      if (!v.on) continue;
      this.renderVoice(v, v.muted ? this.unheard : mix);
      if (v.ending) v.on = false;
    }
    for (const t of this.tones) {
      if (!t.amp) continue;
      const inc = Math.trunc((t.freq / RATE) * TWO32) >>> 0;
      const a = f32(t.amp / 32768);
      for (let n = 0; n < FRAME; n++) {
        mix[n] = fma(sine(t.phase), a, mix[n]);
        t.phase = (t.phase + inc) >>> 0;
      }
    }
    const dl = this.downlink ? this.downlink(at, mix) : false;
    const out = new Int16Array(FRAME);
    let any = false;
    for (let n = 0; n < FRAME; n++) {
      let s = f32(mix[n] * 32767);
      s = s > 32767 ? 32767 : s < -32768 ? -32768 : s;
      out[n] = lrint(s);
      if (out[n]) any = true;
    }
    this.sink(at, out);
    if (!this.busy() && !dl && !any && ++this.idleTicks > 16) {
      this.ticking = false;
      return;
    }
    this.nextTick = at + FRAME_NS;
    this.schedule(this.nextTick, () => this.tick());
  }
}
