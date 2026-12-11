import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerGesture } from '../assets/js/pilot/finger-gestures.js';
import { interpretOrientation, createNeutral, relativeOrientation } from '../assets/js/pilot/orientation-engine.js';
import { TwinMotion } from '../assets/js/domain/twin-motion.js';

function hand(side, fingers, controlThumb = false, fist = false) {
  return { side, fingers, controlThumb, fist };
}

test('una o dos manos comparten el conteo sin depender de la lateralidad', () => {
  const open = [true, true, true, true];
  const closed = [false, false, false, false];
  assert.equal(fingerGesture([]).count, null);
  assert.equal(fingerGesture([hand('Left', open)]).command, 'GIRAR_DERECHA');
  assert.equal(fingerGesture([hand('Right', open, true)]).command, 'SUBIR_CAJA');
  assert.equal(fingerGesture([hand('Right', closed, false, true)]).command, 'DETENER');
  assert.equal(fingerGesture([hand('Left', open), hand('Left', [true, true, false, false])]).command, 'BAJAR_CAJA');
  assert.deepEqual(fingerGesture([hand('Left', open, true), hand('Right', open, true)]),
    { count: 10, openPair: true, neutral: true, command: null });
  assert.equal(fingerGesture([hand('Left', open), hand('Right', [true, true, true, false])]).command, 'ALTERNAR_LUCES');
  assert.equal(fingerGesture([hand('Left', closed, false, true), hand('Right', closed, false, true)]).command, 'DETENER');
});

test('el giroscopio usa la orientación calibrada y rechaza la diagonal ambigua', () => {
  const sample = { beta: 10, gamma: 0, alpha: 0, screen: 0 };
  const neutral = createNeutral([0, 180, 360, 550].map(at => ({ ...sample, at })));
  const forward = relativeOrientation({ ...sample, at: 600, beta: -25 }, neutral);
  assert.equal(interpretOrientation(forward).name, 'AVANZAR');
  assert.equal(interpretOrientation({ pitch: 32, roll: 30 }).kind, 'conflict');
  assert.equal(relativeOrientation({ ...sample, at: 590, screen: 90 }, neutral), null);
});

test('el gemelo permite probar un movimiento sostenido y detenerlo al soltar', () => {
  const motion = new TwinMotion();
  motion.simulate('AVANZAR', 0, true);
  for (let now = 50; now < 1200; now += 50) motion.advance(now);
  assert.ok(motion.pose.x > 2);
  const x = motion.pose.x;
  motion.stop();
  motion.advance(1230);
  assert.equal(motion.pose.x, x);
});
