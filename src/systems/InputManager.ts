import { V2 } from '../core/math';

/** Discrete, edge-triggered input actions (see `InputManager.consume`). */
export type Action = 'jump' | 'swipe' | 'box' | 'car' | 'horn' | 'pause' | 'reset'
  | 'fire' | 'interact' | 'weaponNext' | 'weaponPrev' | 'weapon1' | 'weapon2' | 'weapon3' | 'weapon4' | 'weapon5' | 'throw';

/**
 * Keyboard / mouse / touch input. Movement is exposed as a vector in "stick space"
 * (x = right, y = forward); discrete actions are edge-triggered and consumed once per frame.
 */
export class InputManager {
  readonly move = new V2();
  sprint = false;
  handbrake = false;
  /** Jump button currently held (variable-height jumps). */
  jumpHeld = false;
  /** -1..1 camera orbit request (Q / R). */
  cameraTurn = 0;
  /** Fire is held: LMB / J / touch FIRE button (refreshed by `poll`). */
  fireHeld = false;
  readonly isTouch: boolean;
  /** Mouse / touch look delta this frame (px, x right, y down), already scaled by `lookSensitivity` and `invertY`; reset in `clearEdges`. */
  readonly look = new V2();
  /** Pointer is locked or a look-touch is down. */
  lookActive = false;
  /** Multiplier on look deltas (settings camSens). */
  lookSensitivity = 1;
  invertY = false;
  /** Called when pointer lock is lost (Escape / browser). Game pauses from here. */
  onLockLost: (() => void) | null = null;

  private readonly keys = new Set<string>();
  private readonly edges = new Set<Action>();
  private readonly stick = new V2();
  private touchSprint = false;
  private touchFire = false;
  private mouseFire = false;
  private stickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lookLast = { x: 0, y: 0 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFire = false;
    });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', () => { /* denied: keep Q/R orbit */ });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    if (this.isTouch) this.setupTouch();
  }

  /** Call once per frame before reading state. */
  poll(): void {
    const k = this.keys;
    let x = 0;
    let y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    x += this.stick.x;
    y += this.stick.y;
    this.move.set(x, y);
    if (this.move.lengthSq() > 1) this.move.normalize();
    this.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || this.touchSprint;
    this.handbrake = k.has('Space') || this.edgesHeld.has('jump');
    this.jumpHeld = this.handbrake;
    this.fireHeld = k.has('KeyJ') || this.mouseFire || this.touchFire;
    this.cameraTurn = (k.has('KeyR') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
  }

  /** True once per press. */
  consume(a: Action): boolean {
    return this.edges.delete(a);
  }

  clearEdges(): void {
    this.edges.clear();
    this.look.set(0, 0);
  }

  /** True while the canvas holds pointer lock. */
  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  private addLook(dx: number, dy: number): void {
    this.look.x += dx * this.lookSensitivity;
    this.look.y += (this.invertY ? -dy : dy) * this.lookSensitivity;
  }

  private refreshLookActive(): void {
    this.lookActive = this.locked || this.lookPointer !== null;
  }

  // -------------------------------------------------------------------- keyboard / mouse
  private readonly edgesHeld = new Set<Action>();

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    switch (e.code) {
      case 'Space': this.edges.add('jump'); break;
      case 'KeyE': this.edges.add('interact'); break;
      case 'KeyJ': this.edges.add('fire'); break;
      case 'KeyG': this.edges.add('throw'); break;
      case 'Tab': this.edges.add('weaponNext'); break;
      case 'Digit1': this.edges.add('weapon1'); break;
      case 'Digit2': this.edges.add('weapon2'); break;
      case 'Digit3': this.edges.add('weapon3'); break;
      case 'Digit4': this.edges.add('weapon4'); break;
      case 'Digit5': this.edges.add('weapon5'); break;
      case 'KeyC': this.edges.add('box'); break;
      case 'KeyF': this.edges.add('car'); break;
      case 'KeyH': this.edges.add('horn'); break;
      case 'KeyR': this.edges.add('reset'); break;
      case 'KeyP': case 'Escape': this.edges.add('pause'); break;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button === 0) {
      this.mouseFire = true;
      this.edges.add('fire');
    }
    this.canvas.focus();
    if (e.pointerType === 'mouse') {
      if (!this.locked && !document.querySelector('#panel:not(.hidden), #pause:not(.hidden), #splash:not(.hidden)')) {
        try { void (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => undefined); } catch { /* unsupported */ }
      }
    } else if (this.lookPointer === null && e.clientX > window.innerWidth / 2) {
      // touch on the right half of the bare canvas (buttons / joystick never reach the canvas)
      this.lookPointer = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.refreshLookActive();
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.lookPointer) return;
    this.addLook((e.clientX - this.lookLast.x) * 1.4, (e.clientY - this.lookLast.y) * 1.4);
    this.lookLast = { x: e.clientX, y: e.clientY };
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.locked) this.addLook(e.movementX, e.movementY);
  };

  private wasLocked = false;
  private readonly onLockChange = (): void => {
    const now = this.locked;
    this.refreshLookActive();
    if (this.wasLocked && !now) this.onLockLost?.();
    this.wasLocked = now;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.lookPointer) {
      this.lookPointer = null;
      this.refreshLookActive();
    }
    if (e.pointerType === 'mouse' && e.button === 0) this.mouseFire = false;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.deltaY < 0) this.edges.add('weaponPrev');
    else if (e.deltaY > 0) this.edges.add('weaponNext');
  };

  // ------------------------------------------------------------------------------- touch
  private setupTouch(): void {
    document.body.classList.add('touch');
    const pad = document.getElementById('joystick');
    const knob = document.getElementById('joystick-knob');
    if (pad && knob) {
      const radius = 56;
      const update = (e: PointerEvent): void => {
        const r = pad.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2);
        let dy = e.clientY - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy);
        if (len > radius) {
          dx = (dx / len) * radius;
          dy = (dy / len) * radius;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.stick.set(dx / radius, -dy / radius);
        if (this.stick.length() < 0.12) this.stick.set(0, 0);
      };
      pad.addEventListener('pointerdown', (e) => {
        this.stickPointer = e.pointerId;
        try { pad.setPointerCapture(e.pointerId); } catch { /* synthetic / expired pointer */ }
        update(e);
      });
      pad.addEventListener('pointermove', (e) => {
        if (e.pointerId === this.stickPointer) update(e);
      });
      const end = (e: PointerEvent): void => {
        if (e.pointerId !== this.stickPointer) return;
        this.stickPointer = null;
        this.stick.set(0, 0);
        knob.style.transform = '';
      };
      pad.addEventListener('pointerup', end);
      pad.addEventListener('pointercancel', end);
    }

    document.querySelectorAll<HTMLButtonElement>('#touch-buttons button').forEach((btn) => {
      const act = btn.dataset.act;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.classList.add('held');
        try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic / expired pointer */ }
        if (act === 'sprint') this.touchSprint = true;
        else if (act === 'fire') { this.touchFire = true; this.edges.add('fire'); }
        else if (act === 'weapon') this.edges.add('weaponNext');
        else if (act === 'interact') this.edges.add('interact');
        else if (act === 'jump') { this.edges.add('jump'); this.edgesHeld.add('jump'); }
        else if (act === 'swipe' || act === 'box' || act === 'car' || act === 'horn') this.edges.add(act);
      });
      const up = (): void => {
        btn.classList.remove('held');
        if (act === 'sprint') this.touchSprint = false;
        if (act === 'fire') this.touchFire = false;
        if (act === 'jump') this.edgesHeld.delete('jump');
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
    });
  }
}
