import type { Key } from './keys';

/** What other blocks do with the locked keypad's keys (mmi/system.ts; 3C's SOS messages: the Call
 *  key pressed four times): `key` true when it took the key (no "Keypad is locked"); `wake` true
 *  when it woke the sleeping panel itself. In a module of its own so that apps can set it while
 *  system.ts is still loading. */
export const lockedHooks: { key?: (k: Key, how: 'down' | 'up' | 'long') => boolean; wake?: (k: Key) => boolean } = {};
