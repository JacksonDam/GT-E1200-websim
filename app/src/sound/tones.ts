/**
 * The tone generator's timing, as the phone's L1 drives it (measured on e1200-hle by tracing its
 * writes to the DSP's tone registers, 0x104005B4).
 *
 * - The L1 writes the tones on TDMA frames, 120/26 ms apart from power-on, and only on the last
 *   frame of a 26-frame multiframe's blocks: frames 3, 7, 12, 16, 20 and 25 of every 26.
 * - A key tone starts on the first such frame at least `KEY_LAG` ms after the key reaches the MMI
 *   (140.6 ms on the idle screen; a screen with more work per key, a list's move, adds its own),
 *   and stops on the first such frame at least 34 frames later (156.9 or 161.5 ms).
 * - Tones do not overlap: the next one starts no sooner than 26 frames (120 ms) after the last one
 *   stopped (refs: two digits 249 ms apart, the second tone 183 ms after its key).
 */
export const TDMA_NS = 120e6 / 26;
const BLOCK_ENDS = [3, 7, 12, 16, 20, 25];
/** When the L1's write on frame n lands, in ns: frame n starts at floor(n x 120e6 / 26) and the
 *  write comes 3940 ns later on the frames 3, 7 and 25 of a multiframe, 3680 ns on 12, 16 and 20
 *  (every clock start in the E1200_DSP_DUMP captures, 107 of them, but one). */
export function frameNs(n: number): number {
  const m = ((n % 26) + 26) % 26;
  return Math.floor((n * 120e6) / 26) + (m === 3 || m === 7 || m === 25 ? 3940 : 3680);
}

/** the first block-end frame number at or after frame n */
export function blockAt(n: number): number {
  for (;;) {
    if (BLOCK_ENDS.includes(((n % 26) + 26) % 26)) return n;
    n++;
  }
}

/** the first frame number whose time is at or after ns */
export function frameAfter(ns: number): number {
  return Math.ceil(ns / TDMA_NS - 1e-9);
}

/** ms from a key reaching the MMI to the earliest frame its tone can start on (refs: 146 End
 *  presses on the idle screen fit 140.3-140.8; digits on the dialler 139.2, Clear 139.8, the left
 *  soft key 143.8, up and down in a list 148.2) */
export const KEY_LAG = 140.6;
/** The shorter path some requests take (ms to the earliest block, in place of KEY_LAG): the
 *  Volume screen's preview of the ringtone, from the key that moves the slider (refs/hle/
 *  sound-volume: -3.1 to 15.4 ms). The keypad unlock's popup and the Normal profile's sound after
 *  `#` held are quick too, from their long press: KEY_LAG - 131 (unlock, refs/hle/sound-keylock:
 *  -140.8 to -122.3) and KEY_LAG - 116 (Normal, sound-profiles: -120.8 to -102.3). */
export const FAST_LAG = 6;
/** A popup asks for its sound once it is drawn: its 12.4 ms frame lag after the key or long press
 *  that raised it (Saved, Nothing selected, Insert SIM card, Keypad locked: all four fit). */
export const POPUP_LAG = 12.4;
/** frames a key tone lasts at least */
export const KEY_FRAMES = 34;
/** frames between one tone's end and the next one's start, at least */
export const TONE_GAP_FRAMES = 26;

/** DTMF pairs as the firmware writes them (Hz): note 1208 and 1336/1477 columns */
export const DTMF: Record<string, [number, number]> = {
  '1': [697, 1208], '2': [697, 1336], '3': [697, 1477],
  '4': [770, 1208], '5': [770, 1336], '6': [770, 1477],
  '7': [852, 1208], '8': [852, 1336], '9': [852, 1477],
  star: [941, 1208], '0': [941, 1336], hash: [941, 1477],
};
/** every other key, and digits where they are not dialled */
export const BEEP_HZ = 1046;

/** The tone generator's amplitude for each volume level 0-7 (Keypad tone; level 0 plays
 *  nothing): read from the L1's writes while the Volume screen's Keypad tone slider moved
 *  (refs: sound-volume). The charger tones use 0x2900, level 4 of the same table. */
export const LEVEL_AMP = [0, 0x0a80, 0x1680, 0x2000, 0x2900, 0x4000, 0x5000, 0x5a80];
