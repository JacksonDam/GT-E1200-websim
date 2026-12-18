/**
 * A small typed event emitter for the phone model. `on` returns a function that removes the
 * listener. Listeners run in the order they were added, synchronously, at the phone's time
 * (system/clock.ts); a screen that reacts calls phone.invalidate() as usual.
 */
export class Emitter<E extends Record<string, unknown[]>> {
  private fns: { [K in keyof E]?: Array<(...a: E[K]) => void> } = {};

  on<K extends keyof E>(name: K, fn: (...a: E[K]) => void): () => void {
    (this.fns[name] ??= []).push(fn);
    return () => {
      const l = this.fns[name];
      const i = l ? l.indexOf(fn) : -1;
      if (l && i >= 0) l.splice(i, 1);
    };
  }

  emit<K extends keyof E>(name: K, ...a: E[K]) {
    for (const fn of [...(this.fns[name] ?? [])]) fn(...a);
  }
}
