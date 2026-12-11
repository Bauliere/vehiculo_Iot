import { angleDifference, verticalAxis } from './orientation-engine.js';
import { commands } from './config.js';

const HALF_RAD = Math.PI / 360;
const toDegrees = 360 / Math.PI;
const half = value => [Math.cos(value * HALF_RAD), Math.sin(value * HALF_RAD)];

function orientationQuaternion({ alpha, beta, gamma }) {
  const [ca, sa] = half(alpha);
  const [cb, sb] = half(beta);
  const [cg, sg] = half(gamma);
  return {
    w: ca * cb * cg - sa * sb * sg,
    x: ca * sb * cg - sa * cb * sg,
    y: ca * cb * sg + sa * sb * cg,
    z: sa * cb * cg + ca * sb * sg,
  };
}

/** Giro alrededor de la normal de la pantalla, medido contra el teléfono calibrado. */
export function screenTwist(sample, reference) {
  if ([sample.alpha, reference.alpha].every(Number.isFinite)) {
    const a = orientationQuaternion(reference);
    const b = orientationQuaternion(sample);
    const w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
    const z = a.w * b.z - a.z * b.w - a.x * b.y + a.y * b.x;
    return Math.hypot(w, z) < .22 ? null : -angleDifference(Math.atan2(z, w) * toDegrees, 0);
  }
  const a = verticalAxis(reference);
  const b = verticalAxis(sample);
  // Con el teléfono vertical también se puede medir el giro sin brújula.
  if (Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)) < .38) return null;
  const angle = value => Math.atan2(value.x, value.y) * 180 / Math.PI;
  return -angleDifference(angle(b), angle(a));
}

export class QuarterTurn {
  constructor() { this.reset(); }

  reset() {
    this.neutralAt = null;
    this.candidate = null;
    this.reachedAt = null;
    this.active = null;
  }

  read(degrees, now) {
    if (!Number.isFinite(degrees)) {
      const suppress = Boolean(this.active || this.candidate);
      this.reset();
      return { command: null, suppress };
    }
    const size = Math.abs(degrees);
    const direction = degrees > 0 ? commands.boxUp : commands.boxDown;
    if (size <= 12) {
      this.reset();
      this.neutralAt = now;
      return { command: null, suppress: false };
    }
    if (this.active) {
      if (direction === this.active && size >= 65 && size <= 116) return { command: this.active, suppress: true };
      this.reset();
    }
    if (size >= 21 && !this.candidate && this.neutralAt !== null) this.candidate = direction;
    if (this.candidate) {
      const aligned = direction === this.candidate && size >= 74 && size <= 110;
      if (!aligned) this.reachedAt = null;
      if (aligned && (this.reachedAt !== null || now - this.neutralAt <= 720)) {
        this.reachedAt ??= now;
        if (now - this.reachedAt >= 90) this.active = direction;
      }
    }
    return { command: this.active, suppress: size >= 18 };
  }
}

export class SoundShake {
  constructor() { this.reset(); }

  reset() {
    this.energy = null;
    this.until = 0;
  }

  read(sample) {
    const { x, y, z, at } = sample ?? {};
    if (at < this.until) return false;
    if (![x, y, z, at].every(Number.isFinite)) { this.energy = null; return false; }
    const length = Math.hypot(x, y, z);
    const previous = this.energy;
    if (previous && at - previous.at > 290) this.energy = null;
    if (length < 10) return false;
    if (!this.energy) { this.energy = { x, y, z, at, length }; return false; }
    const reversed = (x * previous.x + y * previous.y + z * previous.z) / (length * previous.length);
    if (at - previous.at < 65 || reversed > -.64) return false;
    this.energy = null;
    this.until = at + 1300;
    return true;
  }
}
