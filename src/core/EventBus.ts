/** Listener for one event type. */
export type Listener<T> = (payload: T) => void;

/**
 * Typed synchronous event bus. `E` maps event names to payload types; unknown names fail to compile.
 * A throwing listener is logged and does not stop the others.
 */
export class EventBus<E extends { [K in keyof E]: unknown }> {
  private readonly map = new Map<keyof E, Set<Listener<never>>>();

  /** Subscribe; returns an unsubscribe function. */
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    set.add(fn as Listener<never>);
    return () => set.delete(fn as Listener<never>);
  }

  /** Subscribe for a single delivery. */
  once<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  /** Deliver synchronously to every listener of `type`. */
  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        (fn as Listener<E[K]>)(payload);
      } catch (err) {
        console.error(`[bus] listener for "${String(type)}" threw`, err);
      }
    }
  }

  /** Remove every listener. */
  clear(): void {
    this.map.clear();
  }
}
