/** Typed key for a cross-feature service. */
export interface ServiceToken<T> {
  readonly key: string;
  /** Phantom field carrying the type; never set. */
  readonly __type?: T;
}

/** Create a service token. */
export const token = <T>(key: string): ServiceToken<T> => ({ key });

/** Service locator: features expose public APIs here so no feature imports another. */
export class ServiceRegistry {
  private readonly map = new Map<string, unknown>();

  provide<T>(t: ServiceToken<T>, impl: T): void {
    if (this.map.has(t.key)) throw new Error(`service "${t.key}" already provided`);
    this.map.set(t.key, impl);
  }

  get<T>(t: ServiceToken<T>): T {
    if (!this.map.has(t.key)) throw new Error(`service "${t.key}" not provided`);
    return this.map.get(t.key) as T;
  }

  tryGet<T>(t: ServiceToken<T>): T | undefined {
    return this.map.get(t.key) as T | undefined;
  }
}
