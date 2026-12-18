import { changed, keep } from '../../model/persist';
import { setTheme } from '../../mmi/theme';
import { setLang } from '../../gfx/res';
import { PROFILES as SOUND_PROFILES, type Profile } from '../../sound';

/** the profiles in the list's order (apps/settings/profiles.ts), each one's sounds as a fresh
 *  phone has them (1G's PROFILES: read from each editor and Volume screen on e1200-hle) */
const PROFILE_IDS = ['normal', 'silent', 'driving', 'meeting', 'outdoor', 'offline', 'my1', 'my2'];
const freshProfiles = (): Profile[] => PROFILE_IDS.map((id) => ({ ...SOUND_PROFILES[id], volume: { ...SOUND_PROFILES[id].volume } }));

/**
 * The settings the wired Settings screens show and change, at the firmware's defaults (as a
 * fresh phone shows them in refs/hle). Plain values for now: the phone model (wave 1F) owns
 * persistence, and the screens that act on a setting (the light, the keypad lock, the theme)
 * read it when their wave wires them.
 */
const fresh = () => ({
  /** Profiles: Normal (refs/hle/lists-radio/10-profiles) */
  profile: 0,
  /** Backlight time: 10 secs (lists-radio/01-backlight) */
  backlight: 0,
  /** Power saving mode: Off (chrome-marquee/02-title) */
  powerSaving: false,
  /** Keypad auto-lock: On (lists-radio/08-autolock) */
  autoLock: true,
  /** Language: Automatic (lists-radio/09-language) */
  language: 0,
  /** Network selection: Automatic (lists-digits/04-network) */
  network: 0,
  /** Time format: 24 hours; Date format: DD/MM/YYYY (forms-timedate/01-form, 12-dateformat) */
  hours12: false,
  dateYMD: false,
  /** Keypad light: Always on (forms-setting/01-keypadlight) */
  keypadLight: 0,
  /** Call time limit: off, 00:00 (forms-setting/04-ctl) */
  callLimit: false,
  callLimitTime: [0, 0],
  /** LCD brightness 1-5: 3 (forms-slider/01-brightness) */
  brightness: 3,
  /** Wallpaper: Wallpaper 1 (forms-wallpaper/01-wallpaper1) */
  wallpaper: 0,
  /** each profile's sounds (Settings > Profiles > Edit) */
  profiles: freshProfiles(),
  /** the phone password: none on a fresh phone (forms-password: "Enter new password") */
  password: null as string | null,
  /** Display > Theme: Ocean, Skyline, Emerald (refs/hle/settings-theme-list/01-theme) */
  theme: 0,
  /** Phone > Shortcuts: Up, Down, Left, Right (settings-phone-shortcuts/01-04) */
  shortcuts: ['profiles', 'calendar', 'create-message', 'messages'],
  /** Phone > Caller information: Show (settings-phone-caller/01-caller) */
  callerInfo: true,
  /** Phone > Keypad light > Custom's Start and End (settings-phone-keypadlight/01-custom, 03-end) */
  keypadLightFrom: [17, 0],
  keypadLightTo: [9, 0],

  // ---- Settings part 2 (wave 2K)
  /** Security > Phone lock: Off (settings-security-phonelock/02-open); asked at power-on when On */
  phoneLock: false,
  /** Security > SIM lock: off (null), or its password and the card it locks the phone to */
  simLock: null as { password: string; imsi: string } | null,
  /** Security > Privacy lock: the apps asking for the phone password (all off: -privacy/01-open) */
  privacy: { calllog: false, contacts: false, messages: false, memo: false },
  /** Security > Mobile tracker: Off, no recipients, no sender name (-tracker/02-form) */
  tracker: { on: false, recipients: [] as string[], sender: '' },
  /** Applications > Call: what the call screens (2B) read. Fresh phone (settings-calls-*): Show my
   *  number By network (0; Send 1, Hide 2), Auto reject's Unknown off, Answering mode neither
   *  (Automatic's delay 1 second: 0-4 for 1-5 s), Call status tones connect and end on, minute
   *  minder off, Alerts during calls On, Auto redial Off, Fake call hot key Off, its timer 10
   *  seconds (1 of 5 s, 10 s, 30 s, 1 min, 3 min) */
  calls: {
    showNumber: 0, rejectUnknown: false, anykey: false, autoAnswer: false, autoAnswerDelay: 0,
    connectTone: true, minuteMinder: false, endTone: true, alertsInCall: true, autoRedial: false,
    fakeHotKey: false, fakeTimer: 1,
  },
  /** Auto reject's numbers (wave 3B, apps/settings/reject.ts): none on a fresh phone
   *  (settings-calls-reject/01-open: Unknown alone) */
  rejects: [] as Reject[],
});

/** an Auto reject entry: the number, its Match criteria (0 Exactly the same as, 1 Starts with, 2
 *  Ends with, 3 Includes) and its tick */
export interface Reject {
  number: string;
  match: number;
  on: boolean;
}
const defaults = fresh();

/** Settings > Reset (wave 2K, apps/settings/reset.ts): these settings back to a fresh phone's */
export function restore(keys: Array<keyof typeof defaults>) {
  const f = fresh();
  for (const k of keys) (settings as Record<string, unknown>)[k] = f[k];
} 

/** Kept in the phone's flash (model/persist.ts: `e1200.nor`), as e1200-hle keeps them in nor.bin:
 *  every assignment is saved. */
export const settings: typeof defaults = new Proxy(defaults, {
  set(o, k, v) {
    (o as Record<string | symbol, unknown>)[k] = v;
    changed();
    return true;
  },
});
keep('nor', 'settings', (v) => Object.assign(defaults, v as object), () => defaults);
setTheme(defaults.theme);
// Phone > Language: English or Polski as kept; Automatic keeps the language the phone starts in
if (defaults.language) setLang(defaults.language === 2 ? 'pl' : 'en');

