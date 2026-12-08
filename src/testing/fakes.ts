import { V3 } from '../core/math';
import type { FxPort } from '../engine/ports/FxPort';
import type { NpcView, NpcViews } from '../engine/ports/ViewPort';
import type { TargetRegistry } from '../core/combat';
import { DebugApi } from '../core/DebugApi';
import { EventBus } from '../core/EventBus';
import type { GameContext } from '../core/GameContext';
import type { GameEvents } from '../core/events';
import { PlayerState } from '../core/PlayerState';
import { profileFor } from '../core/Quality';
import { ServiceRegistry } from '../core/Services';
import type { StorageAdapter } from '../features/save/StorageAdapter';

/** In-memory StorageAdapter; `failWrites` simulates quota / private-mode failures. */
export class MemoryStorage implements StorageAdapter {
	readonly persistent = false;
	failWrites = false;
	readonly data = new Map<string, string>();
	get(key: string): string | null {
		return this.data.get(key) ?? null;
	}
	set(key: string, v: string): boolean {
		if (this.failWrites) return false;
		this.data.set(key, v);
		return true;
	}
	remove(key: string): void {
		this.data.delete(key);
	}
}

/** A real EventBus that also records every emit (in order). */
export class FakeBus extends EventBus<GameEvents> {
	readonly log: { type: keyof GameEvents; payload: unknown }[] = [];
	override emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
		this.log.push({ type, payload });
		super.emit(type, payload);
	}
	/** Payloads emitted for one event type. */
	of<K extends keyof GameEvents>(type: K): GameEvents[K][] {
		return this.log.filter((e) => e.type === type).map((e) => e.payload as GameEvents[K]);
	}
	clearLog(): void {
		this.log.length = 0;
	}
}

/** Minimal TargetRegistry: a flat list of targets the tests can add to. See core/combat.ts. */
export class FakeTargets {
	readonly list: unknown[] = [];
	add(t: unknown): void {
		this.list.push(t);
	}
	/** Cast for code that expects the real registry contract. */
	asRegistry(): TargetRegistry {
		return this as unknown as TargetRegistry;
	}
}

/** No-op FxPort (the real one needs canvas textures). */
export const fakeFx = (): FxPort => ({ tracer() {}, muzzleFlash() {}, sparks() {}, explosion() {}, dust() {}, skid() {}, burst() {}, puff() {}, update() {} });

/** NpcViews stub: views that do nothing (pooled visuals need canvas textures). */
export const fakeNpcViews = (): NpcViews => {
	const view: NpcView = { setVisible() {}, setPose() {}, animate() {} };
	return { acquire: () => ({ key: 'fake', view }), release() {}, swarm: () => ({ begin() {}, push() {}, end() {} }) };
};

/**
 * Minimal GameContext for feature/system tests: real bus, services, debug, player state and quality;
 * everything renderer/DOM-bound is a bare stub you override through `partial`.
 */
export function makeTestContext(partial: Partial<GameContext> = {}): GameContext {
	const bus = partial.bus ?? new FakeBus();
	const player = partial.player ?? new PlayerState(bus);
	const base = {
		bus,
		services: new ServiceRegistry(),
		player,
		debug: new DebugApi(),
		quality: profileFor('low'),
		time: 0,
		engine: { fx: fakeFx(), views: { npcs: fakeNpcViews() } },
		cars: [],
		wanted: { stars: 0 },
		missions: { active: null },
		hud: { toast() {}, addBlipProvider: () => () => {} },
		world: { collision: { pointBlocked: () => false } },
		cat: { pos: new V3(), onGround: true, car: null, health: 100 },
		respawnAt() {},
	};
	return { ...base, ...partial } as unknown as GameContext;
}
