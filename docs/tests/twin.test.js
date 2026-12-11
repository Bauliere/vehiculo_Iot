import test from 'node:test';
import assert from 'node:assert/strict';
import { TwinMotion } from '../assets/js/domain/twin-motion.js';
import { buildTruck, poseTruck } from '../assets/twin/truck-model.js';

const base = Date.UTC(2026, 11, 9, 13);
const commands = ['AVANZAR', 'RETROCEDER', 'GIRAR_IZQUIERDA', 'GIRAR_DERECHA',
  'SUBIR_CAJA', 'BAJAR_CAJA', 'ALTERNAR_LUCES', 'ALTERNAR_SONIDO', 'DETENER']
  .map((nombre, index) => ({ id_comando: index + 10, codigo: index + 1, nombre }));
function twin() {
  const motion = new TwinMotion();
  motion.select(1);
  motion.setCatalog(commands);
  return motion;
}
function event(index, timestamp = base, extra = {}) {
  const { id_comando, codigo, nombre: comando } = commands[index];
  return { tipo: 'movimiento_individual', id_vehiculo: 1, id_comando, codigo, comando,
    timestamp: new Date(timestamp).toISOString(),
    estado: { id_vehiculo: 1, id_comando, codigo, comando, vehiculo: 'LX',
      conectado: true, fecha_actualizacion: new Date(timestamp).toISOString() }, ...extra };
}

test('DEMO aísla WSS y mueve ejes, ruedas, caja y auxiliares dentro de límites', () => {
  const motion = twin();
  assert.equal(motion.ingest(event(0), 0, base), false);
  motion.simulate('AVANZAR', 0);
  motion.advance(100);
  assert.ok(motion.pose.x > 0 && motion.pose.rightWheel < 0);
  motion.simulate('RETROCEDER', 100);
  motion.advance(200);
  assert.ok(motion.pose.x < .19);
  motion.simulate('GIRAR_IZQUIERDA', 200);
  motion.advance(300);
  assert.ok(motion.pose.yaw > 0 && motion.pose.steer > 0);
  motion.simulate('GIRAR_DERECHA', 300);
  motion.advance(400);
  assert.ok(motion.pose.steer < 0);
  for (let start = 400; start < 3500; start += 850) {
    motion.simulate('SUBIR_CAJA', start);
    for (let offset = 50; offset <= 850; offset += 50) motion.advance(start + offset);
  }
  assert.equal(motion.pose.bed, 1.02);
  motion.simulate('BAJAR_CAJA', 4000);
  motion.advance(4100);
  assert.ok(motion.pose.bed < 1.02);
  motion.simulate('ALTERNAR_LUCES', 4100);
  motion.simulate('ALTERNAR_SONIDO', 4200);
  assert.equal(motion.pose.lights, true);
  assert.equal(motion.pose.sound, true);
});

test('WSS valida unidad y catálogo, descarta repetidos y caduca el pulso individual', () => {
  const motion = twin();
  motion.setMode('wss');
  assert.equal(motion.simulate('AVANZAR', 0), false);
  assert.equal(motion.ingest(event(0, base, { id_vehiculo: 2 }), 0, base), false);
  assert.equal(motion.ingest(event(0, base - 5001), 0, base), false);
  assert.equal(motion.ingest(event(0, base, { codigo: 100 }), 0, base), false);
  const movement = event(0);
  assert.ok(motion.ingest(movement, 0, base));
  motion.advance(100);
  assert.equal(motion.ingest(movement, 150, base + 150), false);
  motion.advance(700);
  const stopped = motion.pose.x;
  motion.advance(1000);
  assert.equal(motion.pose.x, stopped);
  assert.equal(motion.job, null);
});

test('el desplazamiento puede superar el límite anterior y se conserva al parar', () => {
  const motion = twin();
  motion.simulate('AVANZAR', 0, true);
  for (let now = 100; now <= 10000; now += 100) motion.advance(now);
  assert.ok(motion.pose.x > 18);
  motion.stop();
  const parked = motion.pose.x;
  motion.advance(11000);
  assert.equal(motion.pose.x, parked);
  motion.simulate('RETROCEDER', 11000, true);
  for (let now = 11100; now <= 31000; now += 100) motion.advance(now);
  assert.ok(motion.pose.x < -10);
});

test('empezar a seguir no reproduce eventos anteriores y DETENER tiene prioridad', () => {
  const motion = twin();
  assert.equal(motion.ingest(event(0), 0, base), false);
  motion.setMode('wss');
  assert.equal(motion.ingest(event(0), 1, base + 1), false);
  assert.ok(motion.ingest(event(4, base + 2, {
    tipo: 'demo_movimiento', id_demo: 19, fausto_id: 'plan', duracion_ms: 1500,
  }), 2, base + 2));
  motion.advance(102);
  assert.equal(motion.last.source, 'Fausto.IA');
  assert.ok(motion.pose.bed > 0);
  motion.awaitingStop = true;
  motion.stop();
  assert.equal(motion.ingest(event(0, base + 3), 103, base + 103), false);
  assert.ok(motion.ingest(event(8, base + 4), 104, base + 104));
  motion.advance(1500);
  assert.equal(motion.job, null);
  assert.equal(motion.awaitingStop, false);
  motion.setMode('demo');
  assert.equal(motion.pose.bed, 0);
});

test('estado auxiliar reportado por la ESP prevalece sobre las órdenes estimadas', () => {
  const motion = twin();
  motion.setMode('wss');
  assert.ok(motion.ingest(event(6, base, { tipo: 'demo_movimiento', id_demo: 19,
    duracion_ms: 500, auxiliar: 'encender', duracion_auxiliar_ms: 500 }), 0, base));
  assert.equal(motion.pose.lights, true);
  motion.advance(501);
  assert.equal(motion.pose.lights, false);
  const state = { tipo: 'auxiliares', id_vehiculo: 1, timestamp: new Date(base + 502).toISOString(),
    luces: true, sonido: false };
  assert.ok(motion.ingest(state, 502, base + 502));
  assert.ok(motion.ingest(event(6, base + 600), 600, base + 600));
  assert.equal(motion.pose.lights, true);
  assert.equal(motion.ingest(state, 650, base + 650), false);
});

test('el modelo conserva pivotes independientes, cuatro ruedas y pistones articulados', () => {
  const model = buildTruck();
  const motion = twin();
  const start = model.bedPivot.position.clone();
  assert.equal(model.wheels.length, 4);
  assert.ok(model.root.getObjectByName('mei_mei'));
  poseTruck(model, { ...motion.pose, lights: true, bed: 1.02, steer: .4, leftWheel: -.8 });
  assert.equal(model.bedPivot.rotation.z, 1.02);
  assert.ok(start.equals(model.bedPivot.position));
  assert.notEqual(model.pistons[0].rod.scale.y, 1);
  assert.equal(model.wheels.find(wheel => !wheel.front).pivot.rotation.y, 0);
  assert.equal(model.wheels.find(wheel => wheel.front).pivot.rotation.y, .4);
  assert.ok(model.materials.headlight.emissiveIntensity > 0);
});
