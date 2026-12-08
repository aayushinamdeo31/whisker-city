/** Engine-neutral math types (ADR-001). Gameplay code uses these, never THREE/Babylon vectors. */
export interface Vec2 { x: number; y: number }
export interface Vec3 { x: number; y: number; z: number }

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copy3 = (out: Vec3, a: Vec3): Vec3 => { out.x = a.x; out.y = a.y; out.z = a.z; return out; };
export const set3 = (out: Vec3, x: number, y: number, z: number): Vec3 => { out.x = x; out.y = y; out.z = z; return out; };
export const dist2XZ = (a: Vec3, b: Vec3): number => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
export const distXZ = (a: Vec3, b: Vec3): number => Math.sqrt(dist2XZ(a, b));
/** Yaw 0 = +Z; forward = (sin yaw, cos yaw). */
export const forwardXZ = (yaw: number, out: Vec2 = { x: 0, y: 0 }): Vec2 => { out.x = Math.sin(yaw); out.y = Math.cos(yaw); return out; };

/** Mutable 2D vector (engine-neutral stand-in for THREE.Vector2; same method names for the subset gameplay uses). */
export class V2 implements Vec2 {
  constructor(public x = 0, public y = 0) {}
  set(x: number, y: number): this { this.x = x; this.y = y; return this; }
  copy(v: Vec2): this { this.x = v.x; this.y = v.y; return this; }
  clone(): V2 { return new V2(this.x, this.y); }
  length(): number { return Math.hypot(this.x, this.y); }
  lengthSq(): number { return this.x * this.x + this.y * this.y; }
  normalize(): this { const l = this.length() || 1; this.x /= l; this.y /= l; return this; }
  lerp(v: Vec2, t: number): this { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; return this; }
  add(v: Vec2): this { this.x += v.x; this.y += v.y; return this; }
  sub(v: Vec2): this { this.x -= v.x; this.y -= v.y; return this; }
  multiplyScalar(s: number): this { this.x *= s; this.y *= s; return this; }
  dot(v: Vec2): number { return this.x * v.x + this.y * v.y; }
  distanceTo(v: Vec2): number { return Math.hypot(this.x - v.x, this.y - v.y); }
}

/** Mutable 3D vector (engine-neutral stand-in for THREE.Vector3; same method names for the subset gameplay uses). */
export class V3 implements Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(s: number): this { this.x = this.y = this.z = s; return this; }
  setY(y: number): this { this.y = y; return this; }
  divideScalar(s: number): this { return this.multiplyScalar(1 / s); }
  copy(v: Vec3): this { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone(): V3 { return new V3(this.x, this.y, this.z); }
  length(): number { return Math.hypot(this.x, this.y, this.z); }
  lengthSq(): number { return this.x * this.x + this.y * this.y + this.z * this.z; }
  normalize(): this { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  add(v: Vec3): this { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v: Vec3): this { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  subVectors(a: Vec3, b: Vec3): this { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
  addScaledVector(v: Vec3, s: number): this { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  multiplyScalar(s: number): this { this.x *= s; this.y *= s; this.z *= s; return this; }
  lerp(v: Vec3, t: number): this { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  dot(v: Vec3): number { return this.x * v.x + this.y * v.y + this.z * v.z; }
  distanceTo(v: Vec3): number { return Math.sqrt(this.distanceToSquared(v)); }
  distanceToSquared(v: Vec3): number { return (this.x - v.x) ** 2 + (this.y - v.y) ** 2 + (this.z - v.z) ** 2; }
}

/** Axis-aligned box with the Box3 members gameplay reads. */
export class Aabb {
  readonly min = new V3();
  readonly max = new V3();
  constructor(min?: Vec3, max?: Vec3) {
    if (min) this.min.copy(min);
    if (max) this.max.copy(max);
  }
  set(min: Vec3, max: Vec3): this { this.min.copy(min); this.max.copy(max); return this; }
  copy(b: Aabb): this { this.min.copy(b.min); this.max.copy(b.max); return this; }
  clone(): Aabb { return new Aabb(this.min, this.max); }
  getCenter(out: V3): V3 { return out.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2); }
  getSize(out: V3): V3 { return out.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z); }
  containsPoint(p: Vec3): boolean {
    return p.x >= this.min.x && p.x <= this.max.x && p.y >= this.min.y && p.y <= this.max.y && p.z >= this.min.z && p.z <= this.max.z;
  }
}
