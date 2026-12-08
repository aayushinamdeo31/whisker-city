/**
 * Procedural quadruped clips for the canonical rigkit skeleton (all joints have identity rest rotations, +Z forward, +Y up).
 * Angles are authored in degrees. Leg joints (names with '_'): f>0 swings the limb forward (+Z). All other joints: f is a plain rotation about X
 * (positive turns Y toward Z: front of the spine dips, tail lifts, head tips forward),
 * yaw about Y and roll about Z. Poses are parent-relative, so spine motion carries the head, tail and legs.
 */
const D = Math.PI / 180;
/** Quaternion [x,y,z,w] from Euler X then Y then Z (q = qx * qy * qz). */
export function quat(rx, ry, rz) {
  const q = (a, ax) => { const s = Math.sin(a / 2), c = Math.cos(a / 2); return ax === 0 ? [s, 0, 0, c] : ax === 1 ? [0, s, 0, c] : [0, 0, s, c]; };
  const m = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  return m(m(q(rx, 0), q(ry, 1)), q(rz, 2));
}
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
const LEGS = ['FL', 'FR', 'BL', 'BR'];

/** Pose helper: collects per-joint [fx, yaw, roll] degrees and a root offset [x,y,z]. */
const P = () => ({ r: {}, off: [0, 0, 0] });
const setR = (p, j, f = 0, y = 0, z = 0) => { const r = (p.r[j] ??= [0, 0, 0]); r[0] += f; r[1] += y; r[2] += z; };

/** Keyframed clip: keys [{t, pose}] eased between. */
function keyed(keys, T) {
  return (t) => {
    t = Math.min(T, Math.max(0, t));
    let i = 0; while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1], u = ease((t - a.t) / (b.t - a.t || 1));
    const out = P();
    const js = new Set([...Object.keys(a.pose.r), ...Object.keys(b.pose.r)]);
    for (const j of js) { const ra = a.pose.r[j] ?? [0, 0, 0], rb = b.pose.r[j] ?? [0, 0, 0]; out.r[j] = ra.map((v, k) => v + (rb[k] - v) * u); }
    out.off = a.pose.off.map((v, k) => v + (b.pose.off[k] - v) * u);
    return out;
  };
}

/**
 * @param {{joints:Array<{name:string,parent:string|null,pos:number[]}>}} sk canonical skeleton
 * @param {{size:number, tailN:number, halfWidth:number, tag?:string}} o size = body height scale (m) for translations
 * @returns clips [{name, tracks}] with names Idle, Walk, Run, Jump, Land, Swipe, Death, Hit
 */
export function makeClips(sk, o) {
  const { size, tailN, halfWidth } = o;
  const names = sk.joints.map((j) => j.name);
  const rootPos = sk.joints[0].pos;
  const tails = Array.from({ length: tailN }, (_, i) => `tail${i + 1}`);
  const FPS = 24;
  const build = (name, T, loop, fn) => {
    const n = Math.round(T * FPS), times = [], rots = new Map(names.map((j) => [j, []])), trans = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * T, pose = fn(loop && i === n ? 0 : t);
      times.push(t);
      for (const j of names) { const r = pose.r[j] ?? [0, 0, 0]; rots.get(j).push(...quat((j.includes('_') ? -r[0] : r[0]) * D, r[1] * D, r[2] * D)); }
      trans.push(rootPos[0] + pose.off[0], rootPos[1] + pose.off[1], rootPos[2] + pose.off[2]);
    }
    const tracks = [];
    for (const j of names) if (rots.get(j).some((v, i) => Math.abs(v - (i % 4 === 3 ? 1 : 0)) > 1e-5)) tracks.push({ joint: j, path: 'rotation', times, values: rots.get(j) });
    tracks.push({ joint: 'root', path: 'translation', times, values: trans });
    return { name, tracks };
  };
  const tail = (p, t, T, amp, base, phase = 0) => tails.forEach((j, i) => { setR(p, j, i === 0 ? base : base * 0.3, Math.sin((t / T) * 2 * Math.PI + phase - i * 0.7) * amp * (0.6 + 0.2 * i), 0); });

  // ----- loops -----
  const idle = (t) => {
    const p = P(), T = 2.4, w = (t / T) * 2 * Math.PI;
    setR(p, 'chest', Math.sin(w) * 1.2); setR(p, 'neck', Math.sin(w + 0.6) * 1.5 - 2); setR(p, 'head', Math.sin(w * 0.5) * 2, Math.sin(w * 0.5 + 1) * 6);
    p.off[1] = Math.sin(w) * 0.004 * size; tail(p, t, T, 9, 20);
    for (const l of LEGS) { setR(p, `${l}_up`, 0); }
    return p;
  };
  const gait = (T, A, K, bounce, phases, spine, tailAmp) => (t) => {
    const p = P(), w = (t / T) * 2 * Math.PI;
    LEGS.forEach((l) => {
      const th = w - phases[l] * 2 * Math.PI, front = l[0] === 'F';
      const s = Math.cos(th), lift = Math.max(0, -Math.sin(th));
      setR(p, `${l}_up`, A * s * (front ? 1 : 0.9));
      setR(p, `${l}_lo`, front ? -K * lift : K * 0.8 * lift - 4);
      setR(p, `${l}_ft`, front ? 0.35 * K * lift * 0 + 10 * s : -8 * lift);
    });
    p.off[1] = -Math.abs(Math.sin(w * (phases.run ? 1 : 2) * (phases.run ? 1 : 0.5))) * 0 + Math.cos(2 * w * (phases.run ? 0.5 : 1)) * bounce * size;
    setR(p, 'chest', Math.sin(w + 0.5) * spine); setR(p, 'hips', -Math.sin(w + 0.5) * spine);
    setR(p, 'chest', 0, Math.sin(w) * (phases.run ? 2 : 4)); setR(p, 'hips', 0, -Math.sin(w) * (phases.run ? 2 : 4));
    setR(p, 'neck', -Math.sin(w + 0.5) * spine * 0.8 - 3); setR(p, 'head', Math.sin(w + 0.5) * spine * 0.5, -Math.sin(w) * 3);
    tail(p, t, T, tailAmp, phases.run ? -14 : 12, 1);
    return p;
  };
  const walk = gait(0.9, 22, 34, 0.012, { BL: 0, FL: 0.25, BR: 0.5, FR: 0.75 }, 3, 10);
  const run = gait(0.5, 44, 55, 0.03, { run: true, BL: 0.5, BR: 0.58, FL: 0, FR: 0.08 }, 8, 6);

  // ----- one-shots -----
  const crouch = (p, k) => { setR(p, 'chest', 10 * k); setR(p, 'hips', -6 * k); setR(p, 'neck', -6 * k); p.off[1] -= 0.09 * size * k; for (const l of LEGS) { setR(p, `${l}_up`, 28 * k * (l[0] === 'F' ? 1 : -0.4)); setR(p, `${l}_lo`, (l[0] === 'F' ? -45 : 50) * k); } };
  const air = (p, k = 1) => { setR(p, 'chest', -8 * k); setR(p, 'neck', 8 * k); setR(p, 'hips', 6 * k); for (const l of LEGS) { setR(p, `${l}_up`, (l[0] === 'F' ? 48 : -42) * k); setR(p, `${l}_lo`, (l[0] === 'F' ? -20 : 35) * k); } tails.forEach((j, i) => setR(p, j, -16 * k + i * 2)); };
  const mk = (f) => { const p = P(); f(p); return p; };
  const jumpFn = keyed([
    { t: 0, pose: mk(() => {}) }, { t: 0.2, pose: mk((p) => crouch(p, 1)) },
    { t: 0.4, pose: mk((p) => { air(p); p.off[1] = 0.22 * size; }) }, { t: 0.7, pose: mk((p) => { air(p, 0.8); p.off[1] = 0.3 * size; }) },
  ], 0.7);
  const landFn = keyed([
    { t: 0, pose: mk((p) => { air(p, 0.8); p.off[1] = 0.0; }) }, { t: 0.15, pose: mk((p) => crouch(p, 1.15)) },
    { t: 0.45, pose: mk(() => {}) },
  ], 0.45);
  const swipeFn = keyed([
    { t: 0, pose: mk(() => {}) },
    { t: 0.14, pose: mk((p) => { setR(p, 'chest', -14); setR(p, 'hips', 6); setR(p, 'FR_up', 75); setR(p, 'FR_lo', 25); setR(p, 'neck', 6); setR(p, 'head', -8, 8); p.off[1] = 0.03 * size; setR(p, 'FL_up', -8); }) },
    { t: 0.3, pose: mk((p) => { setR(p, 'chest', 8); setR(p, 'FR_up', 5); setR(p, 'FR_lo', -50); setR(p, 'neck', -8); setR(p, 'head', 6, -6); setR(p, 'FL_up', 12); p.off[2] = 0.07 * size; p.off[1] = -0.02 * size; tails.forEach((j) => setR(p, j, 0, 12)); }) },
    { t: 0.55, pose: mk(() => {}) },
  ], 0.55);
  const hitFn = keyed([
    { t: 0, pose: mk(() => {}) },
    { t: 0.1, pose: mk((p) => { setR(p, 'chest', -10); setR(p, 'neck', -14); setR(p, 'head', -8); p.off[2] = -0.06 * size; for (const l of LEGS) setR(p, `${l}_up`, -8); }) },
    { t: 0.32, pose: mk(() => {}) },
  ], 0.32);
  const deathFn = keyed([
    { t: 0, pose: mk(() => {}) },
    { t: 0.25, pose: mk((p) => { setR(p, 'chest', -6); setR(p, 'neck', -10); p.off[1] = 0.04 * size; setR(p, 'root', 0, 0, 20); }) },
    { t: 0.8, pose: mk((p) => { setR(p, 'root', 0, 0, 90); p.off[1] = -(rootPos[1] - halfWidth) * 1.0; setR(p, 'neck', -6, 0, 0); setR(p, 'head', 0, 8); for (const l of LEGS) { setR(p, `${l}_up`, l[0] === 'F' ? 30 : -20); setR(p, `${l}_lo`, l[0] === 'F' ? -10 : 20); } tails.forEach((j) => setR(p, j, 0, 10)); }) },
    { t: 1.3, pose: mk((p) => { setR(p, 'root', 0, 0, 90); p.off[1] = -(rootPos[1] - halfWidth) * 1.0; setR(p, 'neck', -4, 0, 0); setR(p, 'head', 0, 6); for (const l of LEGS) { setR(p, `${l}_up`, l[0] === 'F' ? 34 : -22); setR(p, `${l}_lo`, l[0] === 'F' ? -12 : 22); } tails.forEach((j) => setR(p, j, 0, 6)); }) },
  ], 1.3);

  return [build('Idle', 2.4, true, idle), build('Walk', 0.9, true, walk), build('Run', 0.5, true, run),
    build('Jump', 0.7, false, jumpFn), build('Land', 0.45, false, landFn), build('Swipe', 0.55, false, swipeFn),
    build('Death', 1.3, false, deathFn), build('Hit', 0.32, false, hitFn)];
}
