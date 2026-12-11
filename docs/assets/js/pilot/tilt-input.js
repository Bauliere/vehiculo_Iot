import { createNeutral, interpretOrientation, relativeOrientation, smoothRelative, validOrientation } from './orientation-engine.js';
import { SensorManager } from './sensor-manager.js?v=tilt-aux';
import { QuarterTurn, screenTwist } from './phone-gestures.js?v=tilt-aux';

export class TiltInput {
  constructor({ read, describe, reset }) {
    Object.assign(this, { read, describe, reset });
    this.turn = new QuarterTurn();
    this.sensors = new SensorManager(sample => this.orientation(sample), () => {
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
    this.prior = null;
    this.samples = null;
    this.turn.reset();
  }

  calibrate(now) {
    this.clear();
    this.samples = [];
    this.calibrationAt = now;
  }

  orientation(sample) {
    if (!validOrientation(sample)) return;
    if (this.samples) {
      this.samples.push(sample);
      if (sample.at - this.samples[0].at > 750) this.samples.shift();
      this.neutral = createNeutral(this.samples);
      if (this.neutral) {
        this.reference = this.samples[0];
        this.samples = null;
        this.describe('Calibrado. Mantén el mando e inclina el móvil.');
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
    this.read({
      angles: angles ? { ...angles, twist } : angles,
      command: turn.suppress ? turn.command : reading.name,
      neutral: !turn.suppress && reading.neutral, conflict: !turn.suppress && reading.kind === 'conflict',
      text: angles ? 'Frente ' + Math.round(angles.pitch) + '° · Lado ' + Math.round(angles.roll) + '°' +
        (twist === null ? '' : ' · Giro ' + Math.round(twist) + '°') : reading.label,
    }, sample.at);
  }
}
