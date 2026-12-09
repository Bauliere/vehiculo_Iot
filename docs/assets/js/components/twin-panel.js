import { commandLabel } from '../domain/catalog.js';
import { LOCAL_COMMANDS, TwinMotion } from '../domain/twin-motion.js?v=pilot';

export class TwinPanel {
  constructor(document, options) {
    Object.assign(this, options);
    this.root = document.getElementById('digital-twin');
    this.motion = new TwinMotion();
    this.visible = false;
    this.autoFollow = true;
    this.pending = 0;
    this.get = name => this.root.querySelector('#twin-' + name);
    this.viewport = this.get('viewport');
    for (const command of LOCAL_COMMANDS) this.get('command').add(new Option(commandLabel(command), command));
    this.get('simulate').addEventListener('click', () => {
      if (!this.motion.simulate(this.get('command').value, performance.now())) return;
      this.notice('Simulación local.');
      this.refresh();
    });
    this.get('demo').addEventListener('click', () => {
      this.autoFollow = false;
      this.setMode('demo');
    });
    this.get('live').addEventListener('click', () => {
      if (this.canFollow() && this.motion.mode === 'demo') this.setMode('wss');
    });
    this.get('stop').addEventListener('click', () => void this.stop());
    this.get('driver').addEventListener('click', () => {
      const active = this.get('driver').getAttribute('aria-pressed') === 'true';
      this.cameraDetail(!active);
    });
    this.get('reset').addEventListener('click', () => this.cameraDetail(false));
    this.get('zoom-in').addEventListener('click', () => this.stage?.zoom(1.17));
    this.get('zoom-out').addEventListener('click', () => this.stage?.zoom(1 / 1.17));
    this.get('fullscreen').hidden = !document.fullscreenEnabled;
    this.get('fullscreen').addEventListener('click', async () => {
      try {
        if (document.fullscreenElement === this.root) await document.exitFullscreen();
        else await this.root.requestFullscreen();
      } catch { this.notice('El navegador no pudo abrir la pantalla completa.'); }
    });
    document.addEventListener('fullscreenchange', () => {
      const active = document.fullscreenElement === this.root;
      this.get('fullscreen').setAttribute('aria-pressed', String(active));
    });
    this.root.addEventListener('keydown', event => {
      if (event.target !== this.viewport) return;
      const orbit = { ArrowLeft: [.16, 0], ArrowRight: [-.16, 0], ArrowUp: [0, -.12], ArrowDown: [0, .12] };
      if (event.key === '+') this.stage?.zoom(1.17);
      else if (event.key === '-') this.stage?.zoom(1 / 1.17);
      else if (Object.hasOwn(orbit, event.key)) this.stage?.rotate(...orbit[event.key]);
      else return;
      event.preventDefault();
    });
    this.refresh();
  }

  cameraDetail(active) {
    if (active) this.stage?.driver();
    else this.stage?.reset();
    this.get('driver').setAttribute('aria-pressed', String(active));
    this.get('cutaway').hidden = !active;
  }

  notice(text) {
    if (this.get('notice').textContent !== text) this.get('notice').textContent = text;
    this.get('notice').parentElement.hidden = this.motion.mode === 'wss' && !text;
  }

  select(id) {
    this.motion.select(id);
    this.autoFollow = true;
    this.revision = (this.revision ?? 0) + 1;
    this.notice('Usa los mandos locales para probar la vista.');
    this.refresh();
  }

  show(visible) {
    this.visible = visible;
    if (visible && this.get('driver').getAttribute('aria-pressed') === 'true' && this.root.parentElement.id === 'twin-floating') this.cameraDetail(false);
    if (visible && !this.stage && !this.loading && !this.stageFailed) {
      this.loading = true;
      import('../../vendor/twin-stage.min.js?v=54-widget').then(({ createTwinStage }) => {
        this.stage = createTwinStage(this.viewport, () => {
          this.get('loading').hidden = true;
          this.schedule();
        }, () => {
          this.get('loading').hidden = false;
          this.get('loading').textContent = 'Se perdió el contexto 3D del navegador.';
        });
        this.get('loading').hidden = true;
        this.refresh();
      }).catch(() => {
        this.stageFailed = true;
        this.get('loading').hidden = false;
        this.get('loading').textContent = 'El visor 3D requiere WebGL 2. Puedes seguir consultando el historial.';
        this.sync();
      }).finally(() => { this.loading = false; });
    }
    this.refresh();
  }

  setMode(mode) {
    if (this.motion.mode === mode) return;
    this.revision = (this.revision ?? 0) + 1;
    this.motion.setMode(mode);
    if (mode === 'wss') {
      const values = this.auxStatus();
      if (values) {
        this.motion.deviceAux = true;
        Object.assign(this.motion.pose, values);
      }
    }
    this.notice(mode === 'wss' ? 'Esperando eventos nuevos de la unidad.' : 'Usa los mandos locales para probar la vista.');
    this.refresh();
  }

  connection() {
    if (this.motion.mode === 'wss' && !this.canFollow()) {
      const active = Boolean(this.motion.job);
      this.setMode('demo');
      this.notice('Seguimiento desarmado. Activa Seguir WSS cuando vuelva la conexión.');
      if (active && this.canStop()) void this.stopRemote('Conexión perdida.');
      return;
    }
    if (this.autoFollow && this.canFollow()) {
      this.autoFollow = false;
      this.setMode('wss');
    }
    this.sync();
  }

  pilotMode(remote) {
    if (!remote) this.previousFollow = { live: this.motion.mode === 'wss', auto: this.autoFollow };
    this.autoFollow = false;
    this.setMode(remote ? 'wss' : 'demo');
  }

  endPreview() {
    const resume = this.previousFollow;
    this.previousFollow = null;
    if (resume?.live && this.canFollow()) this.setMode('wss');
    else if (resume?.auto) {
      this.autoFollow = true;
      this.connection();
    }
  }

  preview(command, held) {
    const now = performance.now();
    if (!this.motion.simulate(command, now, held)) return false;
    this.refresh();
    return true;
  }

  stopPreview() {
    this.motion.stop();
    this.refresh();
  }

  handleEvent(event) {
    if (event.tipo === 'dispositivo' && event.conectado === false && this.motion.mode === 'wss') {
      this.setMode('demo');
      this.notice('La unidad perdió conexión. Activa Seguir WSS para retomar.');
      return;
    }
    if (this.motion.ingest(event, performance.now(), Date.now())) {
      if (this.motion.last && this.get('notice').textContent.startsWith('Esperando')) this.notice('');
      this.refresh();
    }
  }

  async stop() {
    this.motion.advance(performance.now());
    this.motion.stop();
    this.refresh();
    if (this.motion.mode === 'wss') {
      this.motion.awaitingStop = true;
      await this.stopRemote('Vista detenida.');
    }
    else {
      this.motion.last = { label: 'Detener', source: 'Simulación local' };
      this.notice('Simulación detenida.');
      this.refresh();
    }
  }

  async stopRemote(prefix) {
    const revision = this.revision;
    if (!this.canStop()) {
      this.setMode('demo');
      this.notice(prefix + ' No se pudo solicitar la parada física con la sesión actual.');
      return;
    }
    this.notice(prefix + ' Solicitando DETENER…');
    const accepted = await this.requestStop().catch(() => false);
    if (revision !== this.revision) return;
    if (!accepted) this.setMode('demo');
    this.notice(prefix + (accepted ? ' La API aceptó DETENER.' : ' Parada física sin confirmar. Seguimiento desarmado.'));
    if (accepted && this.motion.awaitingStop) {
      clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => {
        if (revision !== this.revision || !this.motion.awaitingStop) return;
        this.setMode('demo');
        this.notice('DETENER aceptado por la API. Sin confirmación WSS; seguimiento desarmado.');
      }, 2500);
    }
  }

  schedule() {
    if (this.pending || (!this.visible && !this.motion.job && !this.motion.auxDeadlines.size)) return;
    this.pending = requestAnimationFrame(now => {
      this.pending = 0;
      this.motion.advance(now);
      if (this.visible && this.stage) {
        this.stage.render(this.motion.pose);
        const last = this.motion.last;
        if (last?.received !== undefined && last.render === undefined) {
          last.render = Math.round(Math.max(0, performance.now() - last.received));
          this.sync();
        }
      }
      if (this.motion.job) this.schedule();
      else this.wakeForAux();
      this.syncAux();
    });
  }

  wakeForAux() {
    clearTimeout(this.auxTimer);
    const next = Math.min(...this.motion.auxDeadlines.values());
    if (Number.isFinite(next)) this.auxTimer = setTimeout(() => this.schedule(), Math.ceil(next - performance.now()));
  }

  syncAux() {
    const { lights, sound } = this.motion.pose;
    const label = (value, on, off) => value === null ? 'Sin estado' : value ? on : off;
    const text = 'Luces · ' + label(lights, 'Encendidas', 'Apagadas') + '  /  Sonido · ' + label(sound, 'Encendido', 'Apagado');
    if (this.get('aux').textContent !== text) this.get('aux').textContent = text;
  }

  sync() {
    const real = this.motion.mode === 'wss';
    this.get('demo').setAttribute('aria-pressed', String(!real));
    this.get('live').setAttribute('aria-pressed', String(real));
    this.get('live').disabled = !real && !this.canFollow();
    this.get('mode').textContent = real ? 'REAL · Pose estimada' : 'DEMO local';
    this.get('local').hidden = real;
    this.get('local').parentElement.hidden = real && !this.get('notice').textContent;
    this.get('simulate').disabled = !this.stage;
    for (const name of ['zoom-in', 'zoom-out', 'reset', 'driver']) this.get(name).disabled = !this.stage;
    const last = this.motion.last;
    const label = last ? last.label + (last.code == null ? '' : ' · ' + last.code) : 'Sin movimientos';
    this.get('last').textContent = label;
    this.get('source').textContent = last?.source ?? '—';
    this.get('latency').textContent = last?.render === undefined ? '—' : last.render + ' ms';
    this.get('latency').title = last?.transport === undefined ? '' : 'Servidor a navegador ≈ ' + last.transport + ' ms';
    this.syncAux();
  }

  refresh() {
    this.sync();
    this.schedule();
  }
}
