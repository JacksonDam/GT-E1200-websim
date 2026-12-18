/** The phone's keys, by e1200-hle's names (its README: keys and long presses). */
export type Key =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'star' | 'hash'
  | 'up' | 'down' | 'left' | 'right' | 'ok' | 'lsk' | 'rsk' | 'call' | 'end';

export const KEYS: Key[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', 'hash',
  'up', 'down', 'left', 'right', 'ok', 'lsk', 'rsk', 'call', 'end'];

export function isDigit(k: Key): boolean {
  return k.length === 1;
}
