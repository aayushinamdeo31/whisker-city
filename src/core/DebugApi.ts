/** Named debug/test hooks, exposed as window.__whisker.debug (Playwright drives features through it). */
export class DebugApi {
  private readonly fns = new Map<string, (...args: never[]) => unknown>();

  register(name: string, fn: (...args: never[]) => unknown): void {
    this.fns.set(name, fn);
  }

  call(name: string, ...args: unknown[]): unknown {
    const fn = this.fns.get(name);
    if (!fn) throw new Error(`debug fn "${name}" not registered`);
    return (fn as (...a: unknown[]) => unknown)(...args);
  }

  list(): string[] {
    return [...this.fns.keys()].sort();
  }
}
