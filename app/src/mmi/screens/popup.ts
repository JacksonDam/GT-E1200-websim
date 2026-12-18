import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../phone';
import { blitMask, C, dimAll, softKeys } from '../ui';
import type { Key } from '../keys';
import { T } from '../theme';

/** The popups' icons: alpha masks (tools/fw/images.py), tinted C.popupIcon. `question` is the
 *  "?" of refs/hle/chrome-question/03-question (exact); `lock` the padlock of Security's
 *  "Locked" (refs/hle/settings-security-phonelock/10-locked, exact). */
export const ICON = { info: 'cla/26ace0', alert: 'cla/26ae5e', done: 'cla/26ac0e', question: 'cla/26ad80', lock: 'cla/26aefa' };

/** The wait popup's turning hourglass: four masks, exact in refs/hle/chrome-saving. */
export const WAIT_ICONS = ['cla/26b106', 'cla/26b1b2', 'cla/26b27a', 'cla/26b312'];

/** A message popup's time from the event that raised it to the event that removes it. */
export const POPUP_MS = 2018;

/** Marquees and the wait popup's hourglass move every 23 of the kernel's 9.229 ms ticks
 *  (refs/hle/chrome-marquee row: 25 steps in 5306.7 ms; chrome-saving: 9 steps in 1909.7 ms). */
export const TICK_212 = 212.27;

/** Soft keys on a popup's white bar (refs/hle/chrome-question: "Yes" / "No", "Select" / "Back"). */
export const POPUP_KEY = 0x4a49;

/**
 * A popup dims the region of the screen directly below it, once, before drawing itself. This
 * one rule gives every capture: a popup over a list dims the list (idle-nosim/02-rsk); a popup
 * over a message popup dims only that popup's box, so the screen under both stays dimmed once
 * (keylock/05-unlocking: rows 0-30 are identical to 04-nag-gone); a popup over an options popup,
 * which covers the whole panel (it draws the dimmed parent itself), dims everything again
 * (chrome-question/03-question: the list's white highlight is 0x2144, dimmed twice).
 */
export function dimBelow(g: Gfx, s: Screen) {
  const b = phone.below(s);
  const [y0, y1] = b?.region?.() ?? [0, 128];
  dimAll(g, y0, y1);
}

/**
 * A message popup (e.g. "Keypad locked"). Measured on refs/hle/idle-nosim/02-rsk and
 * keylock/03-nag: a white box from `top` down to the bottom, with a C.popupLine line at row 112
 * (the soft-key row under it, empty on a message popup); the icon (20 x 20, its first and last
 * rows and columns empty) centred 5 rows below the top; text lines in bold 16 px, black,
 * centred, 16 rows apart, the first 28 rows below the top. The box is 81 rows for 3 lines and 57
 * for 1: top = 112 - max(57, 33 + 16 * lines). It closes `ms` after it opened (0: never by
 * itself), then `done` runs.
 *
 * Variants: Question (Yes / No) and Wait (the turning hourglass), below.
 */
const POPUP_BACK_LONGER = 26.6;

export class Popup implements Screen {
  /** frames 12.4 ms after the event (idle-nosim, keylock) */
  lag = { enter: 12.4, update: 12.4 };
  overlay = true;
  /** soft keys on the white bar: none on a message popup */
  keys: [string, string] = ['', ''];
  /** any key closes it, and does nothing else ("Insert SIM card" in Security: rsk, 1 and down
   *  each closed it, the list frames 12.7 ms after the key, refs/hle/settings-security-nosim and
   *  a scratch probe; Security's "Locked"); else only End does (the runs of popups in a password
   *  exchange take no keys: settings-security-changepin mismatch) */
  closeOnKey = false;
  protected timer = 0;
  /** on top again after a call: its frame 0.8 ms after the call's last (wave 3A, refs/hle/
   *  int-call-popup saved; a question's 2.1, int-call-popup question) */
  backLag = 0.8;

  constructor(public icon: string, public lines: string[], public ms = POPUP_MS, public done?: () => void) {
    // a text given whole is wrapped as the firmware wraps every popup's text (Polish: "Usuwanie
    // wiadomości", 128 px, is two lines: refs/hle-pl/msg-delete/01-deleting)
    if (lines.some((l) => l.includes('\n') || width(Font.F16B, l) > POPUP_WRAP))
      this.lines = lines.flatMap((l) => (l.includes('\n') || width(Font.F16B, l) > POPUP_WRAP ? wrap(l) : [l]));
  }

  /** never above row 0: five lines start there (Polish 988's nag: refs/hle-pl/idle-card-missed/14-nag) */
  top(): number {
    return Math.max(0, 112 - Math.max(57, 33 + 16 * this.lines.length));
  }

  region(): [number, number] {
    return [this.top(), 128];
  }

  enter() {
    if (this.ms > 0) this.arm(this.ms);
  }

  private dueAt = 0;
  private left: number | null = null;
  private arm(ms: number) {
    this.dueAt = time() + ms;
    this.timer = after(ms, () => {
      phone.pop(this);
      this.done?.();
    });
  }

  /** A call covers it: its time stops, and goes on when it is on top again, 26.6 ms longer (wave
   *  3A, refs/hle/int-call-popup saved: "Saved" drawn again 0.8 ms after the call's last frame,
   *  the list 272.1 ms after that; one observation) */
  coveredBy(by: Screen) {
    if (!by.interrupts || !this.timer) return;
    cancel(this.timer);
    this.timer = 0;
    this.left = Math.max(0, this.dueAt - time());
  }

  resume() {
    if (this.left === null) return;
    this.arm(this.left + POPUP_BACK_LONGER);
    this.left = null;
  }

  leave() {
    cancel(this.timer);
  }

  /** a key pressed while it shows closes it as the key is let go, and does nothing else
   *  (memo-list save, memo-delete, memo-multi none: "Saved", "Deleted", "Nothing selected";
   *  calendar-limits close: the screen below 7-19 ms after the release); End then goes home
   *  (memo-save end-yes). Off by default: not established for the popups built before. */
  anyKey = false;
  private pressed = new Set<Key>();

  /** End closes it early (refs/hle/idle-nosim/04-back); with `closeOnKey` any key as it is
   *  pressed, with `anyKey` as it is let go */
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && this.closeOnKey) {
      phone.pop(this);
      this.done?.();
    } else if (k === 'end' && how === 'down') {
      if (this.anyKey) return phone.home();
      phone.pop(this);
      this.done?.();
    } else if (this.anyKey && how === 'down') this.pressed.add(k);
    else if (this.anyKey && how === 'up' && this.pressed.has(k)) {
      phone.pop(this);
      this.done?.();
    }
  }

  protected iconName(): string {
    return this.icon;
  }

  paint(g: Gfx) {
    dimBelow(g, this);
    const top = this.top();
    g.fill(0, top, W, 112 - top, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    blitMask(g, this.iconName(), (W - 20) >> 1, top + 5, C.popupIcon);
    let y = top + 28;
    for (const s of this.lines) {
      text(g, Font.F16B, s, (W - width(Font.F16B, s)) >> 1, y, C.black);
      y += 16;
    }
    softKeys(g, this.keys[0], this.keys[1], POPUP_KEY);
  }
}

/**
 * A question: the "?" icon, the text, soft keys Yes / No (refs/hle/chrome-question/03-question,
 * forms-timedate/15-cancel). It stays until answered (still there 5 s later: 04-question-5s).
 * Left soft key or OK: yes; right soft key: no. It frames 10.7 ms after the key that raised it.
 *
 * End: refs/hle/chrome-question/07-idle goes home from "Are you sure?"; forms-timedate's
 * "Save?" closes with its form instead (the owner passes `end`).
 */
export class Question extends Popup {
  lag = { enter: 10.7, update: 10.7 };
  backLag = 2.1;

  constructor(lines: string[], public yes: () => void, public no: () => void = () => undefined,
              public end: () => void = () => phone.home(), icon = ICON.question) {
    super(icon, lines, 0);
    this.keys = [sstr(8), sstr(3)];
  }

  /** More than four lines: four shown, the box from row 15 (the title stays), a scroll bar beside
   *  the lines: x 120 and a 2-px thumb at 121-122 over their 64 rows, the track in the menus' blue,
   *  the thumb the lists' colour, floor(64 x 4 / lines) rows (Polish "Czyszczenie spowoduje
   *  usunięcie wszystkich danych. Kontynuować?": refs/hle-pl/settings-memory-clear/06-question:
   *  51 rows). NOT BUILT: scrolling it. */
  paint(g: Gfx) {
    const all = this.lines;
    if (all.length <= 4) return super.paint(g);
    // the lines centred as (127 - width) / 2 beside the bar ("Czyszczenie" at x 29, "spowoduje"
    // at 32, "wszystkich danych." at 7)
    const top = this.top();
    dimBelow(g, this);
    g.fill(0, top, W, 112 - top, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    blitMask(g, this.iconName(), (W - 20) >> 1, top + 5, C.popupIcon);
    softKeys(g, this.keys[0], this.keys[1], POPUP_KEY);
    const y = top + 28;
    all.slice(0, 4).forEach((s, i) => text(g, Font.F16B, s, (127 - width(Font.F16B, s)) >> 1, y + 16 * i, C.black));
    g.fill(120, y, 3, 64, C.menuBg);
    g.fill(121, y, 2, Math.floor((64 * 4) / all.length), T.thumb);
  }

  top(): number {
    return this.lines.length > 4 ? 112 - (33 + 16 * 4) : super.top();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'lsk' || k === 'ok') {
      phone.pop(this);
      this.yes();
    } else if (k === 'rsk') {
      phone.pop(this);
      this.no();
    } else if (k === 'end') {
      phone.pop(this);
      this.end();
    }
  }
}

/**
 * A wait popup: the turning hourglass (four masks, a step every TICK_212) over one line, e.g.
 * "Saving" (refs/hle/chrome-saving: the popup 160.4 ms after Save, steps 211.2 ms after it and
 * then every 212.3 ms, gone 2494.0 ms after the key). No soft keys; keys do nothing. It stays
 * until its owner calls close(), or `ms` after it opened.
 */
export class Wait extends Popup {
  phase = 0;
  private ticks = 0;
  private shown = 0;

  constructor(lines: string[], ms = 0, done?: () => void) {
    super(WAIT_ICONS[0], lines, ms, done);
  }

  enter() {
    super.enter();
    this.phase = 0;
    this.shown = time() + this.lag.enter;
    const tick = (k: number) => {
      this.ticks = after(this.shown + k * TICK_212 - time(), () => {
        this.phase = k % 4;
        phone.invalidate(0);
        tick(k + 1);
      });
    };
    tick(1);
  }

  leave() {
    super.leave();
    cancel(this.ticks);
  }

  close() {
    phone.pop(this);
  }

  /** the hourglass stops where it is (the phone busy: msg-multiple frames all, no turn for the
   *  last second of deleting three messages); `step` turns it once more */
  freeze() {
    cancel(this.ticks);
  }

  step() {
    this.phase = (this.phase + 1) % 4;
    phone.invalidate(0);
  }

  /** End goes home (refs/hle/chrome-end/10-from-wait: the idle screen, the time still saved);
   *  other keys do nothing */
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (k === 'end' && how === 'down') phone.home();
  }

  protected iconName(): string {
    return WAIT_ICONS[this.phase];
  }
}

/** Break text into lines that fit `max` pixels in `font`, at spaces and at the text's own
 *  newlines (the Polish tables have them: 988 "Klawiatura zablokowana.\nNaciśnij i przytrzymaj
 *  klawisz *" is five lines, refs/hle-pl/keylock/02-nag). The limit is 118 px: a line of 119
 *  wraps ("profile to make calls", refs/hle/calls-refused; "Profil cichy włączony", 125,
 *  refs/hle-pl/idle-silent) and one of 117 does not ("wiadomości, wyłącz", refs/hle-pl/msg-offline). */
export const POPUP_WRAP = 118;

export function wrap(s: string, max = POPUP_WRAP, font = Font.F16B): string[] {
  const out: string[] = [];
  for (const text of s.split('\n')) {
    // a paragraph's leading spaces stay on its first line (856's " Wpiszesz teraz?" is drawn
    // two columns right of centre: refs/hle-pl/settings-security-tracker-recipients/14-ask)
    const lead = /^ */.exec(text)![0], para = text.slice(lead.length);
    let line = '';
    let first = true;
    for (const w of para.split(' ')) {
      let word = first ? lead + w : w;
      first = false;
      const t = line ? line + ' ' + word : word;
      if (line && width(font, t) > max) {
        out.push(line);
        line = '';
      } else if (line) {
        line = t;
        continue;
      }
      // a word longer than a line is broken where it stops fitting (Polish text joins words with
      // non-breaking spaces: "osobowe użytkownik" / "a mogą zostać", refs/hle-pl/
      // settings-security-tracker-recipients/24-scroll)
      while (width(font, word) > max) {
        const cs = [...word];
        let k = cs.length - 1;
        while (k > 1 && width(font, cs.slice(0, k).join('')) > max) k--;
        out.push(cs.slice(0, k).join(''));
        word = cs.slice(k).join('');
      }
      line = word;
    }
    if (line) out.push(line);
  }
  return out;
}
