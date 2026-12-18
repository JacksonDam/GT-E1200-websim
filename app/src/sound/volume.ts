import { time } from '../system/clock';
import { BarsField } from '../mmi/screens/form';
import { sound } from '.';

/**
 * The profile editor's Volume screen, as it sounds on e1200-hle (refs/hle/sound-volume, and a
 * survey of the DSP's shared memory):
 * - Call alert: the first move starts the ringtone by the short path (FAST_LAG) and it keeps
 *   playing over later moves, at the same level whatever the bars say (e1200-hle applies no
 *   level to melodies); leaving the slider stops it, with no key tone, 82.6-89.0 ms after the key
 *   (refs/hle/sound-volume-screen; 74.6-81.0 in sound-volume: the MCU writes its frames on TDMA
 *   frames, not modelled; 85 used). No key tone for the moves either.
 * - Message alert: the same with the message tone (seen starting on e1200-hle; its timing was not
 *   compared).
 * - Keypad tone: each move sounds "1"'s DTMF at the new level, in place of the key's tone; level
 *   0 is silent, and the slider goes down to 0 (the firmware's bars at 0 are all outlines).
 * - Alert tone: its moves start a melody on e1200-hle that was not identified: the key's tone
 *   here, until it is.
 */
/** bars that do something when the focus leaves them */
class LeavingBars extends BarsField {
  constructor(label: string, level: number, changed: (l: number) => void, private left: () => void) {
    super(label, level, changed);
  }

  blur() {
    this.left();
  }
}

/** `rows`: which of the four (Offline's Volume has Keypad tone and Alert tone only); `sounds`
 *  false: silent moves (Silent in force and "No" to "Play sound in Silent profile?": 2J) */
export function volumeBars(labels: string[], levels: number[], rows = [0, 1, 2, 3], sounds = true): BarsField[] {
  const preview = (id: () => string | null) => {
    let on = false;
    return {
      move() {
        sound.cancelKeyTone();
        const s = sounds ? id() : null;
        if (!on && s) sound.play(s, { fast: true });
        on = true;
      },
      blur() {
        if (on) {
          sound.cancelKeyTone();
          sound.stop({ start: time() + 85 });
        }
        on = false;
      },
    };
  };
  const call = preview(() => sound.profile.ringtone), message = preview(() => sound.profile.messageTone);
  const all = [
    new LeavingBars(labels[0], levels[0], () => call.move(), () => call.blur()),
    new LeavingBars(labels[1], levels[1], () => message.move(), () => message.blur()),
    new BarsField(labels[2], levels[2], (l) => (sounds ? sound.keySample(l) : sound.cancelKeyTone()), 0),
    new BarsField(labels[3], levels[3]),
  ];
  return rows.map((r) => all[r]);
}
