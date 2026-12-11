/**
 * A tiny interruptible spring, using Apple's designer parameters:
 *   damping ratio (1 = no overshoot, < 1 = bounce) and response (seconds, lower = snappier).
 * It always animates from the current value and carries the current velocity into a new target,
 * so a moving thing can be grabbed or redirected at any instant without a jump.
 */
export type SpringOpts = { damping?: number; response?: number; velocity?: number };

export class Spring {
  value: number;
  velocity = 0;
  private target: number;
  private k = 0;
  private c = 0;
  private raf = 0;
  private last = 0;

  private onUpdate: (v: number) => void;
  private onRest?: (v: number) => void;

  constructor(initial: number, onUpdate: (v: number) => void, onRest?: (v: number) => void) {
    this.onUpdate = onUpdate;
    this.onRest = onRest;
    this.value = initial;
    this.target = initial;
  }

  /** Spring to a new target from wherever the value is now. */
  to(target: number, { damping = 1, response = 0.35, velocity }: SpringOpts = {}) {
    this.target = target;
    this.k = (2 * Math.PI / response) ** 2;
    this.c = (4 * Math.PI * damping) / response;
    if (velocity !== undefined) this.velocity = velocity;
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** Jump straight to a value (finger tracking, reduced motion). Stops any motion. */
  set(v: number) {
    this.stop();
    this.value = v;
    this.target = v;
    this.velocity = 0;
    this.onUpdate(v);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private tick = (now: number) => {
    let dt = Math.min((now - this.last) / 1000, 1 / 20);
    this.last = now;
    // Fixed small sub-steps keep stiff springs stable on slow frames.
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      const a = -this.k * (this.value - this.target) - this.c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
      dt -= h;
    }
    if (Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.005) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.onUpdate(this.value);
      this.onRest?.(this.value);
      return;
    }
    this.onUpdate(this.value);
    this.raf = requestAnimationFrame(this.tick);
  };
}

/** Where a flick would come to rest (Apple's scroll-deceleration projection). px/s in, px out. */
export const project = (velocity: number, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate);

/** Soft resistance past a boundary: the further past, the less it follows. */
export const rubberband = (over: number, dim: number, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
