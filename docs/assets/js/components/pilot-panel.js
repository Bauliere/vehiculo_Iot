import { commandLabel } from '../domain/catalog.js';
import { TiltInput } from '../pilot/tilt-input.js';
import { tuning } from '../pilot/config.js';

const oneShot = new Set(['ALTERNAR_LUCES', 'ALTERNAR_SONIDO']);
const write = (element, text) => { if (element.textContent !== text) element.textContent = text; };

export class PilotPanel {
  constructor(document, actions) {
    Object.assign(this, { document, actions });
    this.dialog = document.getElementById('pilot-dialog');
    this.get = id => document.getElementById('pilot-' + id);
    this.source = 'hands';
    this.lastReading = -Infinity;
    this.cameraVersion = 0;
    this.sensorVersion = 0;
    this.tilt = new TiltInput({
      read: (reading, at) => this.read(reading, at),
      describe: status => { this.status(status); this.render(); },
      reset: status => { this.halt(status); this.status(status); },
      extra: command => { if (this.phase && this.neutralReady && !this.dispatched) this.dispatch(command, false); },
    });
    this.get('open').addEventListener('click', () => {
      if (this.dialog.open) { this.close(); return; }
      this.dialog.show();
      this.actions.onOpen();
      this.switchSource(this.source);
    });
    this.get('close').addEventListener('click', () => this.close());
    this.get('hands').addEventListener('click', () => this.switchSource('hands'));
    this.get('tilt').addEventListener('click', () => this.switchSource('tilt'));
    this.get('camera').addEventListener('click', () => void this.toggleCamera());
    this.get('sensors').addEventListener('click', () => void this.toggleSensors());
    this.get('calibrate').addEventListener('click', () => {
      this.halt();
      this.lastReading = -Infinity;
      this.neutralSince = null;
      this.neutralReady = false;
      this.tilt.calibrate(performance.now());
      this.status('Mantén el teléfono quieto para calibrar.');
      this.render();
    });
    this.get('preview').addEventListener('click', () => {
      if (this.phase === 'preview') this.halt('Prueba detenida.');
      else this.arm('preview');
    });
    this.get('arm').addEventListener('click', () => {
      if (this.phase === 'remote') this.halt('Mando desarmado.');
      else this.arm('remote');
    });
    this.bindHold();
    this.get('stop').addEventListener('click', () => this.halt('Detenido.', true));
    this.dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.close();
    });
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open) return;
      this.releaseSources();
      this.get('open').setAttribute('aria-expanded', 'false');
      this.actions.onClose();
    });
    this.render();
  }

  bindHold() {
    const button = this.get('hold');
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.holdPointer != null || this.holdKey) return;
      if (!this.arm('remote')) return;
      this.holdPointer = event.pointerId;
      button.setPointerCapture(event.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        if (this.holdPointer === event.pointerId) this.halt('Mando suelto. Vuelve a neutral.');
      });
    }
    button.addEventListener('keydown', event => {
      if (![' ', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat && !this.holdKey && this.holdPointer == null && this.arm('remote')) this.holdKey = event.key;
    });
    button.addEventListener('keyup', event => {
      if (this.holdKey === event.key) this.halt('Mando suelto. Vuelve a neutral.');
    });
    button.addEventListener('blur', () => {
      if (this.holdKey) this.halt('Mando suelto. Vuelve a neutral.');
    });
  }

  status(value) { write(this.get('status'), value); }

  close() {
    if (!this.dialog.open) return;
    this.releaseSources();
    this.dialog.close();
    if (!this.get('open').hidden) this.get('open').focus({ preventScroll: true });
  }

  releaseSources() {
    this.halt();
    this.stopCamera();
    this.stopSensors();
    clearInterval(this.watchdog);
    this.watchdog = null;
  }

  switchSource(source) {
    this.releaseSources();
    this.source = source;
    this.lastReading = -Infinity;
    this.neutralSince = null;
    this.neutralReady = false;
    write(this.get('measurement'), '—');
    this.status(source === 'hands' ? 'Activa la cámara y muestra ambas manos abiertas.' : 'Activa los sensores y calibra el teléfono.');
    this.get('open').setAttribute('aria-expanded', 'true');
    this.watchdog = setInterval(() => this.checkFreshness(), 80);
    this.render();
  }

  stopCamera() {
    this.cameraVersion++;
    this.cameraLoad?.abort();
    this.cameraLoad = null;
    this.loadingCamera = false;
    this.camera?.();
    this.camera = null;
    this.get('camera-frame').hidden = true;
  }

  async toggleCamera() {
    if (this.loadingCamera || this.camera) {
      this.halt();
      this.stopCamera();
      this.status('Cámara apagada.');
      this.render();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.status('Abre CONTROL por HTTPS en un navegador con permiso de cámara.');
      return;
    }
    this.loadingCamera = true;
    const version = ++this.cameraVersion;
    this.cameraLoad = new AbortController();
    const { signal } = this.cameraLoad;
    const current = () => this.cameraVersion === version;
    this.status('Abriendo cámara y preparando MediaPipe…');
    this.get('camera-frame').hidden = false;
    this.render();
    try {
      const { openHandCamera } = await import('../pilot/hand-camera.js');
      if (!current()) return;
      const camera = await openHandCamera(this.get('video'), this.get('landmarks'), (reading, at) => {
        if (!current()) return;
        if (!reading) {
          this.halt('Se interrumpió la cámara.');
          this.stopCamera();
          this.render();
          return;
        }
        this.read({ ...reading, valid: reading.count !== null,
          text: reading.count === null ? 'Muestra ambas manos' : reading.count + ' dedos' }, at);
      }, signal);
      if (current() && camera) {
        this.camera = camera;
        this.status('Abre ambas manos para tomar la posición neutral.');
      } else camera?.();
    } catch (error) {
      if (!current()) return;
      this.get('camera-frame').hidden = true;
      this.status(error.name === 'NotAllowedError' ? 'Permite la cámara desde la configuración del sitio.'
        : 'No se pudo iniciar la cámara. Comprueba el dispositivo y vuelve a intentarlo.');
    } finally {
      if (current()) { this.loadingCamera = false; this.render(); }
    }
  }

  stopSensors() {
    this.sensorVersion++;
    this.loadingSensors = false;
    this.tilt.stop();
  }

  async toggleSensors() {
    if (this.loadingSensors || this.tilt.sensors.active) {
      this.halt();
      this.stopSensors();
      this.status('Sensores apagados.');
      this.render();
      return;
    }
    const version = ++this.sensorVersion;
    this.loadingSensors = true;
    this.render();
    try {
      if (await this.tilt.start() && version === this.sensorVersion) this.status('Sensores activos. Pulsa Calibrar.');
    } catch (error) {
      if (this.sensorVersion === version) this.status(error.message);
    } finally {
      if (this.sensorVersion === version) { this.loadingSensors = false; this.render(); }
    }
  }

  checkFreshness() {
    const now = performance.now();
    if (this.tilt.samples && now - this.tilt.calibrationAt > 5000) {
      this.tilt.clear();
      this.status('Llegaron pocas lecturas estables. Deja el móvil quieto y vuelve a calibrar.');
    }
    if (now - this.lastReading <= (this.source === 'hands' ? 325 : tuning.staleMs)) return;
    if (this.phase) this.halt('Se perdió la lectura. Vuelve a neutral y habilita el mando.');
    if (this.neutralReady) {
      this.neutralReady = false;
      this.neutralSince = null;
      this.render();
    }
  }

  arm(phase) {
    if (!this.neutralReady || (phase === 'remote' && !this.actions.canDrive())) return false;
    if (this.phase) this.halt();
    this.phase = phase;
    this.awaitingNeutral = false;
    this.actions.onArm(phase);
    this.status(phase === 'remote' ? 'Mando del carrito habilitado.' : 'Prueba en el gemelo.');
    this.render();
    return true;
  }

  read(reading, now) {
    if (reading.valid === false) { this.checkFreshness(); return; }
    this.lastReading = now;
    const previousNeutral = this.neutralReady;
    this.neutralSince = reading.neutral ? this.neutralSince ?? now : null;
    this.neutralReady = this.neutralSince !== null && now - this.neutralSince >= tuning.neutralMs;
    write(this.get('measurement'), reading.text);
    const command = reading.command ?? null;
    if (this.phase && (reading.conflict || command === 'DETENER')) {
      this.halt(reading.conflict ? 'Inclinación diagonal. Vuelve a neutral y rearma.' : 'Detenido con ambos puños.', command === 'DETENER');
      return;
    }
    if (this.neutralReady) this.awaitingNeutral = false;
    if (this.phase && this.dispatched && command !== this.dispatched) {
      this.releaseMovement();
      this.awaitingNeutral = !this.neutralReady;
    }
    if (command !== this.candidate) {
      this.candidate = command;
      this.candidateAt = now;
    }
    const stable = now - this.candidateAt >= (this.source === 'hands' ? 250 : tuning.stableMs);
    if (this.phase && command && stable && !this.dispatched && !this.awaitingNeutral) {
      this.dispatch(command, !oneShot.has(command));
    }
    if (previousNeutral !== this.neutralReady) this.render();
  }

  dispatch(command, held) {
    const accepted = this.phase === 'preview'
      ? this.actions.preview(command, held) : this.actions.send(command, held);
    if (!accepted) {
      if (this.phase === 'remote') this.halt('No se pudo emitir la orden. Revisa la conexión y rearma.');
      return;
    }
    this.dispatched = command;
    this.held = held;
    this.awaitingNeutral = true;
    this.status(commandLabel(command));
  }

  releaseMovement() {
    if (this.held) this.actions.stop(this.phase, false);
    this.dispatched = null;
    this.held = false;
  }

  halt(reason = '', explicit = false) {
    const phase = this.phase;
    const held = this.held;
    this.phase = null;
    const pointer = this.holdPointer;
    this.holdPointer = null;
    this.holdKey = null;
    if (pointer != null && this.get('hold').hasPointerCapture(pointer)) this.get('hold').releasePointerCapture(pointer);
    this.dispatched = null;
    this.candidate = null;
    this.held = false;
    this.awaitingNeutral = true;
    if (phase && (held || explicit)) this.actions.stop(phase, explicit);
    if (phase === 'preview') this.actions.endPreview();
    if (reason) this.status(reason);
    this.render();
  }

  connection() {
    if (this.phase === 'remote' && !this.actions.canDrive()) this.halt('Mando desarmado. Revisa la conexión o la actividad de la unidad.');
    else if (this.dialog.open) this.render();
  }

  render() {
    const hands = this.source === 'hands';
    this.get('hands').setAttribute('aria-pressed', String(hands));
    this.get('tilt').setAttribute('aria-pressed', String(!hands));
    this.get('hand-controls').hidden = !hands;
    this.get('tilt-controls').hidden = hands;
    this.get('guide').hidden = !hands;
    write(this.get('camera'), this.camera || this.loadingCamera ? 'Apagar cámara' : 'Activar cámara');
    write(this.get('sensors'), this.tilt.sensors.active || this.loadingSensors ? 'Apagar sensores' : 'Activar sensores');
    this.get('calibrate').disabled = !this.tilt.sensors.active;
    this.get('preview').disabled = this.phase !== 'preview' && !this.neutralReady;
    write(this.get('preview'), this.phase === 'preview' ? 'Salir de la prueba' : 'Probar en el gemelo');
    this.get('arm').hidden = !hands;
    this.get('hold').hidden = hands;
    this.get('arm').disabled = this.phase !== 'remote' && (!this.neutralReady || !this.actions.canDrive());
    write(this.get('arm'), this.phase === 'remote' ? 'Desarmar gestos' : 'Activar gestos en carrito');
    this.get('hold').disabled = this.phase !== 'remote' && (!this.neutralReady || !this.actions.canDrive());
    this.get('hold').setAttribute('aria-pressed', String(!hands && this.phase === 'remote'));
    write(this.get('mode'), this.phase === 'remote' ? 'Carrito · armado' : this.phase === 'preview' ? 'Prueba local' : 'Desarmado');
  }
}
