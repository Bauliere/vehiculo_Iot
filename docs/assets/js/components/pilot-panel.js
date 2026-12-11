import { commandLabel } from '../domain/catalog.js';
import { TiltInput } from '../pilot/tilt-input.js?v=tilt-aux';
import { tuning } from '../pilot/config.js?v=shared';

const auxiliaries = { lights: 'ALTERNAR_LUCES', sound: 'ALTERNAR_SONIDO' };
const oneShot = new Set(Object.values(auxiliaries));
const write = (element, text) => { if (element.textContent !== text) element.textContent = text; };
const handNeutral = 'Muestra un puño cerrado o ambas palmas abiertas para habilitar.';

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
    });
    this.launchers = { hands: this.get('open-hands'), tilt: this.get('open-tilt') };
    for (const [source, launcher] of Object.entries(this.launchers)) {
      launcher.addEventListener('click', () => {
        if (this.dialog.open && this.source === source) { this.close(); return; }
        this.switchSource(source);
        if (!this.dialog.open) {
          this.dialog.show();
          this.actions.onOpen();
        }
        this.get('close').focus({ preventScroll: true });
      });
    }
    this.get('close').addEventListener('click', () => this.close());
    this.get('effects').addEventListener('change', () => {
      this.effects?.stop();
      this.render();
    });
    this.get('camera').addEventListener('click', () => void this.toggleCamera());
    this.get('sensors').addEventListener('click', () => void this.toggleSensors());
    for (const [key, command] of Object.entries(auxiliaries)) {
      const button = this.get(key);
      button.addEventListener('click', () => {
        if (this.source !== 'tilt' || this.armed || button.disabled) return;
        this.status(this.actions.send(command, false)
          ? commandLabel(command) + ' · cambio solicitado.'
          : 'Espera a que termine la orden anterior.');
      });
    }
    this.get('calibrate').addEventListener('click', () => {
      this.halt();
      this.lastReading = -Infinity;
      this.neutralSince = null;
      this.neutralReady = false;
      this.tilt.calibrate(performance.now());
      this.status('Mantén el teléfono quieto para calibrar.');
      this.render();
    });
    this.bindHold();
    this.get('stop').addEventListener('click', () => {
      this.handPaused = true;
      this.halt(this.camera || this.loadingCamera ? 'Detenido. Reinicia la cámara para volver a mover.' : 'Detenido.', true);
    });
    this.dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.close();
    });
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open) return;
      this.releaseSources();
      this.launchers[this.source].setAttribute('aria-expanded', 'false');
      this.actions.onClose();
    });
    this.render();
  }

  bindHold() {
    const button = this.get('hold');
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.holdPointer != null || this.holdKey) return;
      if (!this.arm()) return;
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
      if (!event.repeat && !this.holdKey && this.holdPointer == null && this.arm()) this.holdKey = event.key;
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
    this.launchers[this.source].focus({ preventScroll: true });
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
    this.lastHandCommand = null;
    this.updatePhone(null);
    write(this.get('measurement'), '—');
    this.status(source === 'hands' ? 'Activa la cámara para empezar.' : 'Activa los sensores y calibra el teléfono.');
    for (const [name, launcher] of Object.entries(this.launchers)) launcher.setAttribute('aria-expanded', String(source === name));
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
    this.effects?.destroy();
    this.effects = null;
    this.get('camera-frame').hidden = true;
    this.render();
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
    this.handPaused = false;
    const version = ++this.cameraVersion;
    this.cameraLoad = new AbortController();
    const { signal } = this.cameraLoad;
    const current = () => this.cameraVersion === version;
    this.status('Abriendo cámara y preparando MediaPipe…');
    this.get('camera-frame').hidden = false;
    this.render();
    try {
      const { openHandCamera, HandEffects } = await import('../pilot/hand-camera.js?v=shared');
      if (!current()) return;
      if (HandEffects && !this.effects) {
        this.effects = new HandEffects(this.get('video'), this.get('effects-canvas'), this.get('effect-name'));
      }
      const camera = await openHandCamera(this.get('video'), this.get('landmarks'), (reading, at) => {
        if (!current()) return;
        if (!reading) {
          this.halt('Se interrumpió la cámara.');
          this.stopCamera();
          this.render();
          return;
        }
        this.read({ ...reading, valid: reading.count !== null,
          text: reading.count === null ? 'Muestra una mano' : reading.count + (reading.count === 1 ? ' dedo' : ' dedos') }, at);
        if (!this.armed && this.get('effects').checked) this.effects?.draw(reading.hands ?? [], at);
      }, signal);
      if (current() && camera) {
        this.camera = camera;
        if (!this.handPaused) this.status(handNeutral);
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
    this.updatePhone(null);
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
      if (await this.tilt.start() && version === this.sensorVersion) {
        this.status('Sensores activos. Pulsa Calibrar.');
      }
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
      this.status('Mantén el móvil quieto y calibra de nuevo.');
    }
    if (now - this.lastReading <= (this.source === 'hands' ? tuning.handStaleMs : tuning.staleMs)) return;
    if (this.armed) this.halt(this.source === 'hands' ? 'Se perdió la lectura. ' + handNeutral
      : 'Se perdió la lectura. Vuelve a neutral.');
    if (this.neutralReady) {
      this.neutralReady = false;
      this.neutralSince = null;
      this.render();
    }
  }

  arm() {
    if (!this.neutralReady || !this.actions.canDrive()) return false;
    if (this.armed) this.halt();
    this.armed = true;
    this.candidate = null;
    this.ignoreInitialFist = this.source === 'hands' && this.lastHandCommand === 'DETENER';
    this.effects?.stop();
    this.actions.onArm();
    this.status('Mando del carrito habilitado.');
    this.render();
    return true;
  }

  read(reading, now) {
    const hands = this.source === 'hands';
    const staleMs = hands ? tuning.handStaleMs : tuning.staleMs;
    if (reading.valid === false) {
      write(this.get('measurement'), reading.text ?? 'Sin lectura');
      this.candidate = null;
      this.neutralSince = null;
      this.confirmProgress(0, null);
      this.checkFreshness();
      return;
    }
    if (now - this.lastReading > staleMs) {
      if (this.armed) this.halt(hands ? 'Se perdió la lectura. ' + handNeutral : 'Se perdió la lectura. Vuelve a neutral.');
      this.neutralSince = null;
    }
    this.lastReading = now;
    const previousNeutral = this.neutralReady;
    const openingPalms = hands && !this.armed && reading.openPair;
    this.neutralSince = reading.neutral || openingPalms ? this.neutralSince ?? now : null;
    this.neutralReady = this.neutralSince !== null && now - this.neutralSince >= tuning.neutralMs;
    write(this.get('measurement'), reading.text);
    let command = reading.command ?? null;
    if (hands) this.lastHandCommand = command;
    else this.updatePhone(reading.angles);
    if (command !== 'DETENER') this.ignoreInitialFist = false;
    if (hands && this.camera && !this.handPaused && !this.armed && this.neutralReady) {
      if (this.arm()) this.openPairGate = Boolean(openingPalms && !reading.neutral);
      else this.status('La cámara te detecta. Espera la conexión de la unidad.');
    }
    if (this.openPairGate && reading.openPair) command = null;
    if (this.armed && (reading.conflict || (command === 'DETENER' && !this.ignoreInitialFist))) {
      this.halt(reading.conflict ? 'Inclinación diagonal. Vuelve a neutral y rearma.' : 'Detenido con cero dedos.', command === 'DETENER');
      return;
    }
    if (this.armed && this.dispatched && command !== this.dispatched) {
      this.releaseMovement();
    }
    if (command !== this.candidate) {
      this.candidate = command;
      this.candidateAt = now;
    }
    const duration = hands ? tuning.handConfirmMs : tuning.stableMs;
    const elapsed = Math.max(0, now - this.candidateAt);
    const pending = this.armed && command && command !== 'DETENER' && !this.dispatched;
    if (hands) this.confirmProgress(pending ? elapsed : 0, pending ? command : null);
    if (pending && elapsed >= duration) {
      this.openPairGate = false;
      this.dispatch(command, !oneShot.has(command));
    }
    if (previousNeutral !== this.neutralReady) this.render();
  }

  dispatch(command, held) {
    const accepted = this.actions.send(command, held);
    if (!accepted) {
      this.handPaused = true;
      this.halt(this.source === 'hands' ? 'Orden sin enviar. Revisa la conexión y reinicia la cámara.'
        : 'Orden sin enviar. Revisa la conexión y vuelve a neutral.');
      return;
    }
    this.dispatched = command;
    this.held = held;
    this.confirmProgress(0, null);
    this.status(commandLabel(command));
  }

  releaseMovement() {
    if (this.held) this.actions.stop(false);
    this.dispatched = null;
    this.held = false;
  }

  halt(reason = '', explicit = false) {
    const armed = this.armed;
    const held = this.held;
    this.armed = false;
    const pointer = this.holdPointer;
    this.holdPointer = null;
    this.holdKey = null;
    if (pointer != null && this.get('hold').hasPointerCapture(pointer)) this.get('hold').releasePointerCapture(pointer);
    this.dispatched = null;
    this.candidate = null;
    this.held = false;
    if (this.source === 'hands') {
      this.neutralSince = null;
      this.neutralReady = false;
      this.openPairGate = false;
    }
    this.confirmProgress(0, null);
    if (armed && (held || explicit)) this.actions.stop(explicit);
    if (reason) this.status(reason);
    this.render();
  }

  connection() {
    if (this.armed && !this.actions.canDrive()) {
      this.handPaused = true;
      this.halt(this.source === 'hands' ? 'Mando interrumpido. Revisa la conexión y reinicia la cámara.'
        : 'Mando desarmado. Revisa la conexión o la actividad de la unidad.');
    } else if (this.dialog.open) this.render();
  }

  confirmProgress(elapsed, command) {
    const element = this.get('confirmation-progress');
    const label = this.get('confirmation-label');
    element.hidden = label.hidden = !command;
    if (!command) return;
    element.value = Math.min(tuning.handConfirmMs, elapsed);
    write(label, commandLabel(command));
  }

  updatePhone(angles) {
    const phone = this.get('phone');
    const limit = value => Math.max(-58, Math.min(58, value));
    phone.style.setProperty('--phone-pitch', limit(angles?.pitch ?? 0) + 'deg');
    phone.style.setProperty('--phone-roll', limit(angles?.roll ?? 0) + 'deg');
    phone.style.setProperty('--phone-twist', (angles?.twist ?? 0) + 'deg');
  }

  render() {
    const hands = this.source === 'hands';
    write(this.get('title'), hands ? 'Gestos con las manos' : 'Control por giroscopio');
    this.get('camera-empty').hidden = !hands || this.camera || this.loadingCamera;
    this.get('tilt-visual').hidden = hands;
    this.get('effects-help').hidden = !this.get('effects').checked;
    this.get('hand-controls').hidden = !hands;
    this.get('tilt-controls').hidden = hands;
    this.get('guide').hidden = !hands;
    this.get('tilt-guide').hidden = hands;
    if (!hands) {
      const available = !this.armed && this.actions.canDrive();
      for (const [key, command] of Object.entries(auxiliaries)) {
        const button = this.get(key);
        const reported = this.actions.auxState(command);
        button.disabled = !available || !this.actions.hasCommand(command);
        if (reported === null) button.removeAttribute('aria-pressed');
        else button.setAttribute('aria-pressed', String(reported));
        write(this.get(key + '-status'), reported === null ? 'Sin estado'
          : key === 'lights' ? (reported ? 'Encendidas' : 'Apagadas') : (reported ? 'Encendido' : 'Apagado'));
      }
    }
    write(this.get('camera'), this.camera || this.loadingCamera ? 'Apagar cámara' : 'Activar cámara');
    write(this.get('sensors'), this.tilt.sensors.active || this.loadingSensors ? 'Apagar sensores' : 'Activar sensores');
    this.get('calibrate').disabled = !this.tilt.sensors.active;
    this.get('hold').hidden = hands;
    this.get('hold').disabled = !this.armed && (!this.neutralReady || !this.actions.canDrive());
    this.get('hold').setAttribute('aria-pressed', String(!hands && this.armed));
    write(this.get('mode'), this.armed ? (hands ? 'Gestos activos' : 'Carrito · armado') : 'Desarmado');
  }
}
