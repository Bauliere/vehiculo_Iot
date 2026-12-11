import { tuning } from './config.js';
import { createNeutral, fresh, interpretOrientation, relativeOrientation, smoothRelative, validOrientation } from './orientation-engine.js';
import { SensorManager } from './sensor-manager.js';
import { QuarterTurn, screenTwist, SoundShake } from './phone-gestures.js';

export class TiltInput {
  constructor({ read, describe, reset, toggleSound }) {
    Object.assign(this, { read, describe, reset, toggleSound });
    this.turn = new QuarterTurn();
    this.shake = new SoundShake();
    this.sensors = new SensorManager(sample => this.orientation(sample), sample => this.acceleration(sample), () => {
      if (this.samples) {
        this.clear();
        this.reset('Cambió la pantalla durante la calibración. Calibra de nuevo.');
      }
    });
  }

  async start() { return this.sensors.start(); }

  stop() {
    this.sensors.stop();
    this.clear();
  }

  clear() {
    this.neutral = null;
    this.relative = null;
    this.reference = null;
    this.sample = null;
    this.prior = null;
    this.samples = null;
    this.turn.reset();
    this.shake.reset();
    this.flat = false;
  }

  calibrate(now) {
    this.clear();
    this.samples = [];
    this.calibrationAt = now;
  }

  orientation(sample) {
    if (!validOrientation(sample)) return;
    this.sample = sample;
    if (this.samples) {
      this.samples.push(sample);
      if (sample.at - this.samples[0].at > 750) this.samples.shift();
      this.neutral = createNeutral(this.samples);
      if (this.neutral) {
        this.reference = this.samples[0];
        this.samples = null;
        this.describe('Calibrado. Mantén el mando desde neutral y mueve el teléfono.');
      }
      return;
    }
    if (!this.neutral) return;
    // Los controles siguen el marco calibrado aunque el navegador rote la pantalla.
    this.relative = smoothRelative(this.relative, relativeOrientation({ ...sample, screen: this.neutral.screen }, this.neutral));
    const twist = screenTwist(sample, this.reference);
    const turn = this.turn.read(twist, sample.at);
    const angles = this.relative;
    const reading = interpretOrientation(angles, this.prior);
    this.prior = turn.suppress ? null : reading.name;
    this.flat = !turn.suppress && reading.neutral;
    this.read({
      angles: angles ? { ...angles, twist } : angles,
      command: turn.suppress ? turn.command : reading.name,
      neutral: this.flat, conflict: !turn.suppress && reading.kind === 'conflict',
      text: angles ? 'Frente ' + Math.round(angles.pitch) + '° · Lado ' + Math.round(angles.roll) + '°' +
        (twist === null ? '' : ' · Giro ' + Math.round(twist) + '°') : reading.label,
    }, sample.at);
  }

  acceleration(sample) {
    if (!this.flat || !fresh(this.sample, sample.linear?.at, tuning)) {
      this.shake.read(null);
      return;
    }
    if (this.shake.read(sample.linear)) this.toggleSound();
  }
}
