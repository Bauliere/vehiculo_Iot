import { commandLabel } from './catalog.js';
import { normalizeEvent, serverTimeOrder } from './monitor-data.js';

export const DRIVING = Object.freeze({
  AVANZAR: [1.9, 0, 0],
  RETROCEDER: [-1.55, 0, 0],
  GIRAR_IZQUIERDA: [.98, .87, 0],
  GIRAR_DERECHA: [.98, -.87, 0],
  SUBIR_CAJA: [0, 0, .53],
  BAJAR_CAJA: [0, 0, -.53],
});
export const LOCAL_COMMANDS = [...Object.keys(DRIVING), 'ALTERNAR_LUCES', 'ALTERNAR_SONIDO'];
const AUXILIARY = { ALTERNAR_LUCES: 'lights', ALTERNAR_SONIDO: 'sound' };
const TERMINAL = new Set(['demo_fin', 'demo_cancelada', 'demo_error']);
const EMPTY_POSE = Object.freeze({ x: 0, z: 0, yaw: 0, bed: 0, steer: 0,
  leftWheel: 0, rightWheel: 0, lights: null, sound: null });

export class TwinMotion {
  constructor() {
    this.vehicleId = null;
    this.mode = 'demo';
    this.pose = { ...EMPTY_POSE, lights: false, sound: false };
    this.catalog = new Map();
    this.lastOrder = -Infinity;
    this.observedOrder = -Infinity;
    this.lastAux = -Infinity;
    this.last = null;
    this.job = null;
    this.auxDeadlines = new Map();
    this.deviceAux = false;
  }

  select(id) {
    this.vehicleId = id;
    this.catalog = new Map();
    this.observedOrder = -Infinity;
    this.setMode('demo');
  }

  setCatalog(commands) {
    this.catalog = new Map(commands.map(command => [command.id_comando, command]));
  }

  setMode(mode) {
    this.mode = mode;
    this.pose = { ...EMPTY_POSE };
    if (mode === 'demo') Object.assign(this.pose, { lights: false, sound: false });
    this.lastOrder = this.observedOrder;
    this.awaitingStop = false;
    this.lastAux = -Infinity;
    this.last = null;
    this.job = null;
    this.deviceAux = false;
    this.auxDeadlines.clear();
  }

  stop() {
    this.job = null;
    this.pose.steer = 0;
  }

  begin(command, duration, now) {
    this.stop();
    if (Object.hasOwn(DRIVING, command) && duration > 0) {
      this.job = { command, end: now + duration, last: now };
    }
  }

  changeAux(channel, action, duration, now) {
    this.auxDeadlines.delete(channel);
    this.pose[channel] = action === 'alternar'
      ? this.pose[channel] === null ? null : !this.pose[channel]
      : action === 'encender';
    if (this.pose[channel] === true && duration > 0 && duration <= 10000) {
      this.auxDeadlines.set(channel, now + duration);
    }
  }

  simulate(command, now, held = false) {
    if (this.mode !== 'demo' || !LOCAL_COMMANDS.includes(command)) return false;
    this.advance(now);
    this.begin(command, held ? Infinity : 850, now);
    if (Object.hasOwn(AUXILIARY, command)) this.changeAux(AUXILIARY[command], 'alternar', 0, now);
    this.last = { label: commandLabel(command), source: 'Simulación local' };
    return true;
  }

  ingest(payload, received, wallClock) {
    if (payload?.id_vehiculo !== this.vehicleId) return false;
    const order = serverTimeOrder(payload.timestamp);
    if (order === null || Math.abs(Math.floor(order / 1000) - wallClock) > 5000) return false;
    if (this.mode !== 'wss' || payload.tipo === 'estado_inicial') {
      this.observedOrder = Math.max(this.observedOrder, order);
      if (payload.tipo === 'estado_inicial') this.lastOrder = Math.max(this.lastOrder, order);
      return false;
    }
    if (payload.tipo === 'auxiliares') {
      if (order <= this.lastAux ||
          typeof payload.luces !== 'boolean' || typeof payload.sonido !== 'boolean') return false;
      this.lastAux = order;
      this.deviceAux = true;
      this.auxDeadlines.clear();
      Object.assign(this.pose, { lights: payload.luces, sound: payload.sonido });
      return true;
    }
    const event = normalizeEvent(payload, this.vehicleId);
    if (!event || event.order <= this.lastOrder) return false;
    const movement = ['movimiento_individual', 'demo_movimiento'].includes(event.type);
    const command = this.catalog.get(event.state?.commandId);
    if (movement && (!command || command.codigo !== event.state.code || command.nombre !== event.state.command)) return false;
    if (event.type === 'demo_movimiento' &&
        (!Number.isInteger(payload.duracion_ms) || payload.duracion_ms < 1 || payload.duracion_ms > 60000)) return false;
    const confirmedStop = command?.nombre === 'DETENER' || TERMINAL.has(event.type);
    if (this.awaitingStop && !confirmedStop) return false;
    if (confirmedStop) this.awaitingStop = false;
    this.lastOrder = event.order;
    this.observedOrder = Math.max(this.observedOrder, event.order);
    this.advance(received);
    if (event.type === 'demo_inicio' || TERMINAL.has(event.type) || movement) this.stop();
    if (TERMINAL.has(event.type)) {
      this.last = { label: 'Detener', source: payload.fausto_id ? 'Fausto.IA' : 'DEMO', received,
        transport: Math.max(0, wallClock - event.epoch) };
      return true;
    }
    if (!movement) return true;
    const name = command.nombre;
    const remaining = Math.max(0, (event.type === 'demo_movimiento' ? payload.duracion_ms : 500)
      - Math.max(0, wallClock - event.epoch));
    const source = payload.fausto_id ? 'Fausto.IA' : event.type === 'demo_movimiento' ? 'DEMO' : payload.origen || 'WSS';
    this.last = { label: commandLabel(name), code: command.codigo, source, received,
      transport: Math.max(0, wallClock - event.epoch) };
    this.begin(name, remaining, received);
    if (Object.hasOwn(AUXILIARY, name) && !this.deviceAux) {
      const action = event.type === 'movimiento_individual' ? 'alternar' : payload.auxiliar ?? 'alternar';
      if (['alternar', 'encender', 'apagar'].includes(action)) {
        const duration = payload.duracion_auxiliar_ms;
        const expires = duration > 0 ? duration - Math.max(0, wallClock - event.epoch) : 0;
        this.changeAux(AUXILIARY[name], duration > 0 && expires <= 0 ? 'apagar' : action, expires, received);
      }
    }
    return true;
  }

  advance(now) {
    for (const [channel, deadline] of this.auxDeadlines) {
      if (now >= deadline) {
        this.pose[channel] = false;
        this.auxDeadlines.delete(channel);
      }
    }
    if (!this.job) return;
    const { command, end, last } = this.job;
    const delta = Math.max(0, Math.min(.1, (Math.min(now, end) - last) / 1000));
    const [speed, turn, lift] = DRIVING[command];
    const pose = this.pose;
    const middle = pose.yaw + turn * delta / 2;
    pose.x = Math.max(-5, Math.min(5, pose.x + Math.cos(middle) * speed * delta));
    pose.z = Math.max(-5, Math.min(5, pose.z - Math.sin(middle) * speed * delta));
    pose.yaw = (pose.yaw + turn * delta) % (2 * Math.PI);
    pose.steer = turn * .46;
    pose.leftWheel = (pose.leftWheel - (speed - turn * 1.1) * delta / .73) % (2 * Math.PI);
    pose.rightWheel = (pose.rightWheel - (speed + turn * 1.1) * delta / .73) % (2 * Math.PI);
    pose.bed = Math.max(0, Math.min(1.02, pose.bed + lift * delta));
    if (now >= end || (lift > 0 && pose.bed >= 1.02) || (lift < 0 && pose.bed <= 0)) this.stop();
    else this.job.last = now;
  }
}
