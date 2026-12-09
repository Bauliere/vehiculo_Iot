import { tuning } from './config.js';
import { createNeutral, interpretOrientation, relativeOrientation, smoothRelative, validOrientation } from './orientation-engine.js';
import { SensorManager } from './sensor-manager.js';
import { recognizeShake, shakeState, verticalAcceleration } from './shake-engine.js';

export class TiltInput {
  constructor({ read, describe, reset, extra }) {
    Object.assign(this, { read, describe, reset, extra });
    this.motion = shakeState();
    this.sensors = new SensorManager(sample => this.orientation(sample), sample => this.acceleration(sample), () => {
      this.reset('Cambió la orientación de la pantalla. Calibra de nuevo.');
      this.clear();
    });
  }

  async start() {
    const capabilities = await this.sensors.start();
    if (capabilities) this.motionAvailable = capabilities.motion;
    return capabilities;
  }

  stop() {
    this.sensors.stop();
    this.clear();
  }

  clear() {
    this.neutral = null;
    this.relative = null;
    this.sample = null;
    this.prior = null;
    this.samples = null;
    this.motion = shakeState();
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
        this.samples = null;
        this.describe('Calibrado. Mantén el mando desde neutral e inclina el teléfono.');
      }
      return;
    }
    if (!this.neutral) return;
    this.relative = smoothRelative(this.relative, relativeOrientation(sample, this.neutral));
    const reading = interpretOrientation(this.relative, this.prior);
    this.prior = reading.name;
    const angles = this.relative;
    this.read({ angles, command: reading.name, neutral: reading.neutral, conflict: reading.kind === 'conflict',
      text: angles ? 'Frente ' + Math.round(angles.pitch) + '° · Lado ' + Math.round(angles.roll) + '°' : reading.label }, sample.at);
  }

  acceleration(sample) {
    if (!this.neutral || !this.relative) return;
    const at = sample.linear.at;
    const flat = Math.max(Math.abs(this.relative.pitch), Math.abs(this.relative.roll)) <= tuning.neutral;
    if (!flat) { this.motion = shakeState(); return; }
    const result = recognizeShake(this.motion, verticalAcceleration(sample.linear, this.sample), at);
    this.motion = result.state;
    if (result.name) this.extra(result.name);
  }
}
