import type { Gfx } from '../gfx/fb';
import { img } from '../gfx/res';
import { battery } from '../model/battery';
import { network, SIGNAL_ICONS } from '../model/network';
import { sim } from '../model/sim';
import { stores } from '../model/stores';
import { phone } from './phone';
import { settings } from '../apps/settings/store';

/**
 * The status bar's icons that follow the phone model (ui.ts statusBar draws them):
 *
 * - the signal at (0, 0): no SIM 0x27164C, no service 0x2716C8, else the 7-step icon of RR's
 *   filtered level (model/network.ts: SIGNAL_ICONS);
 * - the slot at (78, 0): the call icon 0x271B80 while a call exists (refs netcall: the ring
 *   screen), else the unread message's envelope 0x271F82 (refs netsms). Which wins when both are
 *   due is NOT ESTABLISHED (the call icon is drawn);
 * - the battery at (105, 0): 0x272542 (empty) and 0x272596 .. 0x2727C2 (1-5 bars); while charging
 *   the animation's picture; at level 0 the empty icon blinks (hidden on odd half-periods).
 */
export const BATTERY_ICONS = ['cla/272542', 'cla/272596', 'cla/272600', 'cla/27267e', 'cla/272716', 'cla/2727c2'];

/** What the status bar's battery shows: bars 0-5, or null when the blinking icon is hidden.
 *  Set by mmi/power.ts (the animation and the blink are the MMI's timers). */
export const batteryView: { bars: number | null } = { bars: 5 };

/** The signal icon step the MMI shows (it lags RR's level: mmi/power.ts follows the network's
 *  'bars' events), and whether it shows service. */
export const signalView = { step: 6, service: true };

/** the signal icon, or '' for none (the Offline profile: settings-profiles-activate2/04-idle-
 *  offline has no icon there) */
export function signalIcon(): string {
  if (!sim.present) return 'cla/27164c';
  if (network.offline) return '';
  // after Offline, until registered: 0x2715C8 (refs/hle/settings-profiles-offline back, frame 0)
  if (network.leavingOffline) return 'cla/2715c8';
  if (!signalView.service || !phone.coverage) return 'cla/2716c8';
  return SIGNAL_ICONS[Math.max(0, Math.min(6, signalView.step))];
}

export function drawBattery(g: Gfx) {
  if (batteryView.bars !== null) g.blit(img(BATTERY_ICONS[batteryView.bars]), 105, 0);
}

/** what other blocks put in the status bar: `alarm` (2I) while an alarm is on; `sos` (3C,
 *  apps/messages/sos.ts) the SOS icon's image while SOS sending is on ('' for none) */
export const statusHooks = { alarm: () => false, sos: () => '' };

/** The call icon's own timeline (apps/calls sets it): the firmware draws and removes it at its
 *  own moments around a call's screens (a call's end removes it, its end screen draws it again,
 *  closing that screen removes it). null: while a call exists. */
export const slotView: { call: boolean | null } = { call: null };

export function drawSlot(g: Gfx) {
  // from x 78 leftwards, 14 px apart: the alarm clock 0x271C5C (refs/hle/alarms-time/18-idle),
  // then the call icon or the envelope (a call with an alarm set: the call at (64, 0), the clock
  // at (78, 0), wave 3A refs/hle/int-alarm-call/01-call). NOT ESTABLISHED: an envelope with the
  // alarm (drawn as the call), and the call with an envelope (the call is drawn); with none of
  // them the SOS icon (wave 3C)
  const icons: string[] = [];
  if (statusHooks.alarm()) icons.push('cla/271c5c');
  if (slotView.call ?? network.calls.length > 0) icons.push('cla/271b80');
  else if (stores.unread() > 0) icons.push('cla/271f82');
  if (!icons.length) {
    const sos = statusHooks.sos();
    if (sos) icons.push(sos);
  }
  icons.forEach((n, i) => g.blit(img(n), 78 - 14 * i, 0));
}

/** the battery level the model shows when not animating (battery.level) */
export function restingBars(): number | null {
  return battery.level;
}

/** The profile in force at (92, 0), by Profiles' rows (refs/hle/settings-profiles-activate,
 *  -activate2: every idle screen): Normal 0x27290C, Silent 0x272978, Driving 0x2729F2, Meeting
 *  0x272A9A, Outdoor 0x272B2C, Offline 0x272BBC, My profile 1 and 2 0x272C32. */
const PROFILE_ICONS = ['cla/27290c', 'cla/272978', 'cla/2729f2', 'cla/272a9a', 'cla/272b2c', 'cla/272bbc', 'cla/272c32',
  'cla/272c32'];
export function profileIcon(): string {
  return PROFILE_ICONS[settings.profile] ?? PROFILE_ICONS[0];
}
