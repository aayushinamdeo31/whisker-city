import * as THREE from 'three';
import { radialTexture } from './textures';

interface Particle {
	sprite: THREE.Sprite;
	mat: THREE.SpriteMaterial;
	vel: THREE.Vector3;
	life: number;
	maxLife: number;
	size0: number;
	size1: number;
	opacity: number;
	gravity: number;
	alive: boolean;
}

export interface EmitOptions {
	pos: THREE.Vector3Like;
	vel?: THREE.Vector3Like;
	life?: number;
	size0?: number;
	size1?: number;
	color?: number;
	opacity?: number;
	gravity?: number;
	additive?: boolean;
}

/** Pooled billboard particles: drift smoke, sprint dust, crate debris, pickup sparkles, landing poofs. */
export class Particles {
	private readonly pool: Particle[] = [];
	private cursor = 0;
	private readonly tex: THREE.Texture;
	private readonly texAdd: THREE.Texture;

	constructor(scene: THREE.Scene, size = 260) {
		this.tex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
		this.texAdd = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 64);
		for (let i = 0; i < size; i++) {
			const isAdd = i < size / 2;
			const mat = new THREE.SpriteMaterial({
				map: isAdd ? this.texAdd : this.tex,
				transparent: true,
				depthWrite: false,
				opacity: 0,
			});
			const sprite = new THREE.Sprite(mat);
			sprite.visible = false;
			sprite.renderOrder = 5;
			scene.add(sprite);
			this.pool.push({
				sprite,
				mat,
				vel: new THREE.Vector3(),
				life: 0,
				maxLife: 1,
				size0: 1,
				size1: 1,
				opacity: 1,
				gravity: 0,
				alive: false,
			});
		}
	}

	emit(o: EmitOptions): void {
		// round-robin; when the pool is saturated the oldest particle is recycled
		const p = this.pool[this.cursor] as Particle;
		this.cursor = (this.cursor + 1) % this.pool.length;
		p.alive = true;
		p.life = p.maxLife = o.life ?? 0.8;
		p.size0 = o.size0 ?? 0.6;
		p.size1 = o.size1 ?? 1.6;
		p.opacity = o.opacity ?? 0.6;
		p.gravity = o.gravity ?? 0;
		p.vel.set(o.vel?.x ?? 0, o.vel?.y ?? 0, o.vel?.z ?? 0);
		p.mat.color.setHex(o.color ?? 0xffffff);
		p.mat.blending = o.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
		p.mat.map = o.additive ? this.texAdd : this.tex;
		p.sprite.position.set(o.pos.x, o.pos.y, o.pos.z);
		p.sprite.scale.set(p.size0, p.size0, 1);
		p.sprite.visible = true;
	}

	/** Radial burst helper (pickups, crate smash, landing poof). */
	burst(pos: THREE.Vector3Like, count: number, color: number, speed = 3, additive = false, gravity = 9): void {
		for (let i = 0; i < count; i++) {
			const a = Math.random() * Math.PI * 2;
			const s = speed * (0.4 + Math.random() * 0.8);
			this.emit({
				pos,
				vel: { x: Math.cos(a) * s, y: 1.5 + Math.random() * speed * 0.6, z: Math.sin(a) * s },
				life: 0.5 + Math.random() * 0.4,
				size0: 0.45,
				size1: 0.12,
				color,
				opacity: 0.95,
				gravity,
				additive,
			});
		}
	}

	/** Trail emission for fall dust / tire smoke. */
	trail(pos: THREE.Vector3Like, vel: THREE.Vector3Like, color: number, life = 0.35, size = 0.18): void {
		this.emit({
			pos,
			vel,
			life,
			size0: size,
			size1: size * 2.5,
			color,
			opacity: 0.35,
			gravity: 0,
			additive: false,
		});
	}

	update(dt: number): void {
		for (const p of this.pool) {
			if (!p.alive) continue;
			p.life -= dt;
			if (p.life <= 0) {
				p.alive = false;
				p.sprite.visible = false;
				continue;
			}
			const t = 1 - p.life / p.maxLife;
			p.vel.y -= p.gravity * dt;
			p.sprite.position.addScaledVector(p.vel, dt);
			if (p.sprite.position.y < 0.05 && p.gravity > 0) {
				p.sprite.position.y = 0.05;
				p.vel.multiplyScalar(0.3);
			}
			// Ease-out scale: quadratic for softer pop
			const easeT = t * t;
			const s = THREE.MathUtils.lerp(p.size0, p.size1, easeT);
			p.sprite.scale.set(s, s, 1);
			// Smooth fade: cubic for more visible life
			p.mat.opacity = p.opacity * (1 - t) * (1 - t * 0.3);
		}
	}
}
