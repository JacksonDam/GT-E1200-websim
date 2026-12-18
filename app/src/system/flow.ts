import { advance, settle, time } from './clock';
import { phone } from '../mmi/phone';
import type { Key } from '../mmi/keys';
import { widen } from '../gfx/fb';
import { farEnd } from '../model';
import { sound } from '../sound';
import { dial } from '../apps/calls/calls';
import { activity } from '../mmi/system';

/**
 * window.__e1200: how tools/flows drives the web build (flow.py WebSide), the same steps it
 * sends e1200-hle's control socket. Time moves only in advance(), so a flow is deterministic.
 *
 *   key(name, down)   press or release a key now
 *   advance(ms)       let ms of the phone's time pass
 *   shot()            {rgb: base64 of 128 x 128 RGB888, the panel's own pixels (black while it
 *                      sleeps), state}: e1200-hle's `shot PATH 1 raw` + `status`
 *   state()           {light: step or null, lcd: 'on' | 'asleep' | 'off', t}
 *   framesStart() / framesStop()   every frame painted between, as [t ms, base64 RGB888]
 *   net(verb, args)   the test network's far end and the power supply, as e1200-hle's commands:
 *                     call N, answer, hangup, busy on|off, sms N TEXT, signal N, network on|off,
 *                     charger on|off|toggle, battery MV (model/index.ts farEnd)
 *   recordStart() / recordStop()   the sound between, as base64 of 20 kHz mono s16 (e1200-hle's
 *                     `record start` / `record stop`)
 *   sound(verb, args) sound/index.ts directly, for sounds whose screens are not built yet:
 *                     play ID [loop] [at MS] [lag MS] [fast] [start MS], stop [start MS],
 *                     key KEY [dtmf], sample LEVEL, charger on|off [at MS],
 *                     network ringback|busy|off [start MS], vibrate MS [start MS],
 *                     set NAME VALUE (the profile); MS after `at` and `start` is relative to now
 *   dial(number)      the Dial key's press in a dialler holding `number` (apps/calls dial): for
 *                     flows until the dialler (wave 2A) is built; the genuine side types the
 *                     digits and presses Dial
 */
function rgb888(px: Uint16Array | null): string {
  let s = '';
  for (let i = 0; i < 128 * 128; i++) {
    const [r, g, b] = px ? widen(px[i]) : [0, 0, 0];
    s += String.fromCharCode(r, g, b);
  }
  return btoa(s);
}

function state() {
  return { light: phone.light, lcd: phone.lcd, t: time(), vib: sound.vibrating() };
}

declare global {
  interface Window {
    __e1200: Record<string, unknown>;
  }
}

export function installFlowApi() {
  window.__e1200 = {
    key(name: Key, down: boolean) {
      phone.key(name, down);
      settle();
    },
    advance(ms: number) {
      advance(ms);
    },
    shot() {
      settle();
      return { rgb: rgb888(phone.visible() ? phone.g.px : null), state: state() };
    },
    state,
    framesStart() {
      phone.recording = [];
    },
    framesStop() {
      const r = phone.recording || [];
      phone.recording = null;
      return r.map(([t, px]) => [t, rgb888(px)]);
    },
    recordStart() {
      sound.recordStart();
    },
    audio() {
      return sound.output();
    },
    recordStop() {
      const s = sound.recordStop();
      const b = new Uint8Array(s.buffer, s.byteOffset, s.byteLength);
      let bin = '';
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    sound(verb: string, args: string[]) {
      const a = args ?? [];
      const opt = (name: string) => (a.includes(name) ? +a[a.indexOf(name) + 1] : undefined);
      const rel = (name: string) => {
        const v = opt(name);
        return v === undefined ? undefined : time() + v;
      };
      if (verb === 'play') {
        sound.play(a[0], { loop: a.includes('loop'), at: rel('at'), lag: opt('lag'), fast: a.includes('fast'),
          start: rel('start') });
      } else if (verb === 'stop') sound.stop({ start: rel('start') });
      else if (verb === 'key') sound.keyTone(a[0], { dtmf: a[1] === 'dtmf' });
      else if (verb === 'sample') sound.keySample(+a[0]);
      else if (verb === 'charger') sound.chargerTone(a[0] === 'on', { at: rel('at') });
      else if (verb === 'network') sound.network(a[0] === 'off' ? null : (a[0] as 'ringback' | 'busy'), { start: rel('start') });
      else if (verb === 'vibrate') sound.vibrate(+a[0], { start: rel('start') });
      else if (verb === 'set') {
        const [name, v] = a;
        const p = sound.profile as unknown as Record<string, unknown>;
        if (name in sound.profile.volume) (sound.profile.volume as Record<string, number>)[name] = +v;
        else p[name] = v;
      } else throw new Error(`sound: no verb ${verb}`);
      settle();
    },
    dial(number: string) {
      activity();
      dial(number);
      settle();
    },
    net(verb: string, args: string[]) {
      farEnd(verb, args);
      settle();
    },
  };
}
