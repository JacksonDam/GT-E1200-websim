import { FLOW, QP } from '../system/qp';

/**
 * Persistence: the web's run folder. e1200-hle keeps the phone between runs in its run folder:
 * `nor.bin` (the flash: settings, the phone's contacts, messages, call log) and `sim.txt` (the
 * card: its files and secret codes). Here they are two localStorage entries holding JSON,
 * `e1200.nor` and `e1200.sim`, written a moment after every change and when the page is hidden.
 *
 * - `?fresh=1` (e1200-hle `--fresh`): start from the shipped state, a fresh flash and a fresh
 *   card; that state is then saved.
 * - Flow mode (`?flow=1`) is always fresh and never touches localStorage, so flows are the same
 *   every run (as the flow harness gives e1200-hle a new run folder every time).
 * - `reset()` wipes both and reloads the page, as deleting the run folder would.
 *
 * Each part registers what it keeps with `keep(file, key, load, save)`; `file` is 'nor' or 'sim'.
 */
type File = 'nor' | 'sim';
type Part = { load(v: unknown): void; save(): unknown };

const parts: Record<File, Map<string, Part>> = { nor: new Map(), sim: new Map() };
const KEY: Record<File, string> = { nor: 'e1200.nor', sim: 'e1200.sim' };
const VERSION = 1;

export const persists = !FLOW;
const fresh = FLOW || QP.get('fresh') === '1';
let loaded: Record<File, Record<string, unknown> | null> = { nor: null, sim: null };

function read(f: File): Record<string, unknown> | null {
  if (!persists || fresh) return null;
  try {
    const v = JSON.parse(localStorage.getItem(KEY[f]) || 'null');
    return v && v.version === VERSION ? v.parts : null;
  } catch {
    return null;
  }
}
loaded = { nor: read('nor'), sim: read('sim') };

/** Whether this run started from saved state (else it is a fresh phone, as `--fresh`). */
export function hasSaved(f: File): boolean {
  return !!loaded[f];
}

/** Register a part of a file. If saved state exists for it, `load` is called at once. */
export function keep(f: File, key: string, load: (v: unknown) => void, save: () => unknown) {
  parts[f].set(key, { load, save });
  const v = loaded[f]?.[key];
  if (v !== undefined) load(v);
}

let pending: ReturnType<typeof setTimeout> | null = null;

/** Something kept changed: save soon (real time, not the phone's: saving is the host's work). */
export function changed() {
  if (!persists || pending) return;
  pending = setTimeout(() => {
    pending = null;
    sync();
  }, 300);
}

/** Write both files now (e1200-hle `sync`). */
export function sync() {
  if (!persists) return;
  for (const f of ['nor', 'sim'] as File[]) {
    const out: Record<string, unknown> = {};
    for (const [k, p] of parts[f]) out[k] = p.save();
    try {
      localStorage.setItem(KEY[f], JSON.stringify({ version: VERSION, parts: out }));
    } catch {
      // storage full or unavailable: the phone runs on without saving
    }
  }
}

/** Forget everything kept and start again from the shipped state. */
export function reset() {
  if (persists) {
    localStorage.removeItem(KEY.nor);
    localStorage.removeItem(KEY.sim);
  }
  location.reload();
}

if (persists && typeof addEventListener === 'function') {
  addEventListener('pagehide', () => sync());
  if (fresh) changed();
}
