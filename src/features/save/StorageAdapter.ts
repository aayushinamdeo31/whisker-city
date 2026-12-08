/** Key/value persistence with a synchronous API. */
export interface StorageAdapter {
  get(key: string): string | null;
  /** Returns false when the write failed (quota, private mode). */
  set(key: string, v: string): boolean;
  remove(key: string): void;
  /** True when backed by real localStorage (survives reloads). */
  readonly persistent: boolean;
}

class LocalAdapter implements StorageAdapter {
  readonly persistent = true;
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  set(key: string, v: string): boolean {
    try {
      localStorage.setItem(key, v);
      return true;
    } catch {
      return false;
    }
  }
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

class MemoryAdapter implements StorageAdapter {
  readonly persistent = false;
  private readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, v: string): boolean {
    this.map.set(key, v);
    return true;
  }
  remove(key: string): void {
    this.map.delete(key);
  }
}

let shared: StorageAdapter | null = null;

/** The process-wide adapter: localStorage if a set/get/remove probe works, else an in-memory map. */
export function createStorage(): StorageAdapter {
  if (shared) return shared;
  try {
    const k = '__whisker_probe__';
    localStorage.setItem(k, '1');
    const ok = localStorage.getItem(k) === '1';
    localStorage.removeItem(k);
    shared = ok ? new LocalAdapter() : new MemoryAdapter();
  } catch {
    shared = new MemoryAdapter();
  }
  return shared;
}
