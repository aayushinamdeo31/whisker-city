import type { RenderPort } from '../engine/ports/RenderPort';

let shared: RenderPort | null = null;

/**
 * The world's RenderPort, published by CityBuilder so systems that are constructed elsewhere
 * (ambient traffic, NPC visuals) can spawn manifest assets without new constructor parameters.
 * `null` before the world exists and in unit tests: callers keep their procedural fallback.
 */
export function sharedRender(): RenderPort | null {
  return shared;
}

/** Called by CityBuilder once its port is ready (and with `null` on teardown). */
export function setSharedRender(port: RenderPort | null): void {
  shared = port;
}
