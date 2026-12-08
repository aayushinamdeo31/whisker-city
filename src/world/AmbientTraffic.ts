import type { Vec3 } from '../core/math';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { angleDiff, clamp, mulberry32, pick } from '../core/util';
import { TRAFFIC_PAINTS } from '../data/shops';
import { Car } from '../entities/Car';
import { buildCar, type CarVisual } from '../engine/three/views/CarModel';
import { isBodyPaint, ThreeCarView } from '../engine/three/views/CarView';
import { gapAhead, laneTarget, speedFactorForGap } from '../features/traffic/TrafficRules';
import type { RoadGraph } from './RoadGraph';
import type { ModelHandle, Transform } from '../engine/ports/RenderPort';
import { sharedRender } from './RenderHub';

import type { Obstacle, TrafficUnit } from './TrafficFleet';
export type { Obstacle, TrafficUnit } from './TrafficFleet';

const STOP_GAP = 5.2;
const FREE_GAP = 13;
const LOOK_AHEAD = 16;
const HALF_WIDTH = 1.9;
const RECYCLE_DIST = 135;
const SPAWN_MIN = 30;
const SPAWN_MAX = 105;
const MAX_UNITS = 14;

/** Manifest vehicles used for ambient traffic (painted with setTint). */
const TRAFFIC_MODELS = ['veh.sedan', 'veh.sedan_sports', 'veh.hatchback_sports', 'veh.suv', 'veh.van', 'veh.delivery', 'veh.suv_luxury'];
const _xf: Transform = { pos: { x: 0, y: 0, z: 0 }, yaw: 0 };
const _t = { x: 0, z: 0 };
const _p = { x: 0, z: 0 };

/**
 * Ambient traffic: cheap NPC cars cruising the road graph in the right-hand lane. They slow for
 * corners, stop for anything ahead (the player, parked cars, each other) and recycle themselves
 * around the player. Each car costs two draw calls: a body-paint mesh (material shared per colour)
 * and one vertex-coloured mesh holding trim, wheels and a driver.
 */
export class AmbientTraffic {
  readonly units: TrafficUnit[] = [];
  private readonly rnd = mulberry32(0x7a11c);
  private readonly paintGeo: THREE.BufferGeometry;
  private readonly restGeo: THREE.BufferGeometry;
  private readonly restMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
  private readonly paintMats = new Map<number, THREE.MeshStandardMaterial>();
  /** Asset model of each car (the Car's own visual root is then an empty group that only carries the transform). */
  private readonly handles = new Map<Car, ModelHandle>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly roads: RoadGraph,
    private readonly collision: import('../systems/CollisionSystem').CollisionSystem,
  ) {
    const proto = buildCar('convertible', {});
    const parts = this.collectParts(proto);
    this.paintGeo = parts.paint;
    this.restGeo = parts.rest;
  }

  /** Flatten the procedural convertible into one paint geometry and one vertex-coloured geometry. */
  private collectParts(proto: CarVisual): { paint: THREE.BufferGeometry; rest: THREE.BufferGeometry } {
    const prep = (src: THREE.BufferGeometry, color: THREE.Color, m?: THREE.Matrix4): THREE.BufferGeometry => {
      let g = src.index ? src.toNonIndexed() : src.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      if (m) g = g.applyMatrix4(m);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    let paint: THREE.BufferGeometry | null = null;
    const rest: THREE.BufferGeometry[] = [];
    const white = new THREE.Color(1, 1, 1);
    for (const child of proto.root.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) continue;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!paint && isBodyPaint(mat)) paint = prep(mesh.geometry, white);
      else rest.push(prep(mesh.geometry, mat.color));
    }
    // wheels: static (no spin/steer) baked into the trim mesh
    for (const w of proto.wheels) {
      w.mount.updateMatrix();
      w.spin.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const m = new THREE.Matrix4().multiplyMatrices(w.mount.matrix, mesh.matrix);
        rest.push(prep(mesh.geometry, (mesh.material as THREE.MeshStandardMaterial).color, m));
      });
    }
    // one shared driver: head + ears, on the left (driver's) side
    const skin = new THREE.Color(0xe0a050);
    const head = new THREE.SphereGeometry(0.26, 8, 6).translate(0.4, 0.78, -0.3);
    const earL = new THREE.ConeGeometry(0.09, 0.2, 4).translate(0.52, 1.06, -0.3);
    const earR = new THREE.ConeGeometry(0.09, 0.2, 4).translate(0.28, 1.06, -0.3);
    const torso = new THREE.BoxGeometry(0.46, 0.38, 0.3).translate(0.4, 0.42, -0.4);
    for (const g of [head, earL, earR, torso]) rest.push(prep(g, skin));
    return { paint: paint ?? new THREE.BufferGeometry(), rest: mergeGeometries(rest) ?? new THREE.BufferGeometry() };
  }

  private paintMat(hex: number): THREE.MeshStandardMaterial {
    let m = this.paintMats.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.25 });
      m.userData.respray = true;
      this.paintMats.set(hex, m);
    }
    return m;
  }

  private makeVisual(paint: number): CarVisual {
    const root = new THREE.Group();
    const body = new THREE.Mesh(this.paintGeo, this.paintMat(paint));
    const trim = new THREE.Mesh(this.restGeo, this.restMat);
    root.add(body, trim);
    return { root, wheels: [], driver: null, lamps: [] };
  }

  /** Keep exactly `n` cars alive (spawning around `around` when growing) and the rest hidden. */
  setCap(n: number, around: Vec3): void {
    const target = Math.min(MAX_UNITS, Math.max(0, Math.round(n)));
    while (this.units.length < target) {
      if (!this.addUnit(around)) break;
    }
    this.units.forEach((u, i) => {
      u.active = i < target;
      u.car.view.setVisible(u.active);
      this.handles.get(u.car)?.setVisible(u.active);
    });
  }

  private addUnit(around: Vec3): boolean {
    const paint = pick(TRAFFIC_PAINTS);
    const cruise = 6 + this.rnd() * 5;
    const port = sharedRender();
    const modelId = TRAFFIC_MODELS[Math.floor(this.rnd() * TRAFFIC_MODELS.length)] as string;
    const asset = port?.has(modelId) ? port : null;
    const visual = asset ? ({ root: new THREE.Group(), wheels: [], driver: null, lamps: [] } as CarVisual) : this.makeVisual(paint);
    visual.root.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
    const car = new Car({ view: new ThreeCarView(this.scene, visual), maxSpeed: cruise });
    if (asset) {
      const h = asset.spawn(modelId, { pos: { x: 0, y: 0, z: 0 } });
      h.setTint?.(paint);
      this.handles.set(car, h);
    }
    const u: TrafficUnit = { car, node: 0, prevNode: -1, cruise, paint, active: true, blocked: 0, ignore: 0 };
    this.units.push(u);
    if (!this.place(u, around, SPAWN_MIN, SPAWN_MAX)) {
      this.units.pop();
      this.dropHandle(car);
      car.dispose();
      return false;
    }
    return true;
  }

  /** Put a unit on a random road in the ring [min, max] around `around`, in its lane, facing along it. */
  private place(u: TrafficUnit, around: Vec3, min: number, max: number): boolean {
    for (let tries = 0; tries < 40; tries++) {
      const node = this.roads.randomNode();
      const p = this.roads.pos(node);
      const d = Math.hypot(p.x - around.x, p.z - around.z);
      if (d < min || d > max) continue;
      const nbs = this.roads.neighbors(node);
      if (nbs.length === 0) continue;
      const next = nbs[Math.floor(this.rnd() * nbs.length)] as number;
      const np = this.roads.pos(next);
      laneTarget(p.x, p.z, p.x - (np.x - p.x), p.z - (np.z - p.z), _p);
      if (this.units.some((o) => o !== u && Math.hypot(o.car.pos.x - _p.x, o.car.pos.z - _p.z) < 7)) continue;
      u.car.pos.set(_p.x, 0, _p.z);
      u.car.vel.set(0, 0);
      u.car.heading = Math.atan2(np.x - p.x, np.z - p.z);
      u.node = next;
      u.prevNode = node;
      u.blocked = 0;
      u.ignore = 0;
      u.car.syncVisual(0);
      this.syncHandle(u);
      return true;
    }
    return false;
  }

  private dropHandle(car: Car): void {
    this.handles.get(car)?.dispose();
    this.handles.delete(car);
  }

  /** Mirror the Car's transform onto its asset model. */
  private syncHandle(u: TrafficUnit): void {
    const h = this.handles.get(u.car);
    if (!h) return;
    _xf.pos.x = u.car.pos.x;
    _xf.pos.y = u.car.pos.y;
    _xf.pos.z = u.car.pos.z;
    _xf.yaw = u.car.heading;
    h.setTransform(_xf);
  }

  /** Move every car to a fresh spot around a position (game start, respawn). */
  scatter(around: Vec3): void {
    for (const u of this.units) this.place(u, around, SPAWN_MIN, SPAWN_MAX);
  }

  /** Nearest active car within `reach` of (x, z). */
  nearest(x: number, z: number, reach: number): TrafficUnit | null {
    let best: TrafficUnit | null = null;
    let bd = reach * reach;
    for (const u of this.units) {
      if (!u.active) continue;
      const d2 = (u.car.pos.x - x) ** 2 + (u.car.pos.z - z) ** 2;
      if (d2 <= bd) {
        bd = d2;
        best = u;
      }
    }
    return best;
  }

  /** Take a car out of the city (carjacked); the cap refills it elsewhere. */
  remove(u: TrafficUnit): void {
    const i = this.units.indexOf(u);
    if (i < 0) return;
    this.units.splice(i, 1);
    this.dropHandle(u.car);
    u.car.dispose();
  }

  update(dt: number, player: Vec3, obstacles: readonly Obstacle[]): void {
    const roads = this.roads;
    for (const u of this.units) {
      if (!u.active) continue;
      const car = u.car;
      if (Math.hypot(car.pos.x - player.x, car.pos.z - player.z) > RECYCLE_DIST && this.place(u, player, 60, SPAWN_MAX)) continue;

      let np = roads.pos(u.node);
      let pp = roads.pos(u.prevNode >= 0 ? u.prevNode : u.node);
      laneTarget(np.x, np.z, pp.x, pp.z, _t);
      if (Math.hypot(_t.x - car.pos.x, _t.z - car.pos.z) < 4.5) {
        const next = roads.randomNeighbor(u.node, u.prevNode);
        u.prevNode = u.node;
        u.node = next;
        np = roads.pos(u.node);
        pp = roads.pos(u.prevNode);
        laneTarget(np.x, np.z, pp.x, pp.z, _t);
      }
      const desired = Math.atan2(_t.x - car.pos.x, _t.z - car.pos.z);
      const err = Math.abs(angleDiff(car.heading, desired));
      let target = u.cruise * clamp(1 - err / 1.5, 0.35, 1);

      // stop for whatever is in front
      u.ignore = Math.max(0, u.ignore - dt);
      let gap = Infinity;
      if (u.ignore <= 0) {
        for (const o of obstacles) gap = Math.min(gap, gapAhead(car.pos.x, car.pos.z, car.heading, o.x, o.z, LOOK_AHEAD, HALF_WIDTH));
        for (const v of this.units) {
          if (v !== u && v.active) gap = Math.min(gap, gapAhead(car.pos.x, car.pos.z, car.heading, v.car.pos.x, v.car.pos.z, LOOK_AHEAD, HALF_WIDTH));
        }
      }
      const f = speedFactorForGap(gap, STOP_GAP, FREE_GAP);
      target *= f;
      const speed = car.speed;
      u.blocked = f === 0 && Math.abs(speed) < 0.6 ? u.blocked + dt : 0;
      if (u.blocked > 6) {
        u.ignore = 3.5;
        u.blocked = 0;
      }

      const throttle = clamp((target - speed) * 0.4, -0.9, 0.9);
      car.maxSpeed = Math.max(3, u.cruise);
      car.update(dt, throttle, car.steerToward(desired), false, this.collision, 0);
      this.syncHandle(u);
    }
  }
}
