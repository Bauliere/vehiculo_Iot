import test from 'node:test';
import assert from 'node:assert/strict';
import { QuarterTurn, screenTwist, SoundShake } from '../assets/js/pilot/phone-gestures.js';
import { PilotPanel } from '../assets/js/components/pilot-panel.js';

const flat = (alpha, at = 0) => ({ alpha, at, beta: 0, gamma: 0, screen: 0 });

test('el giro relativo distingue derecha e izquierda y cruza el cero de brújula', () => {
  assert.equal(Math.round(screenTwist(flat(275), flat(5))), 90);
  assert.equal(Math.round(screenTwist(flat(95), flat(5))), -90);
  const level = { alpha: null, beta: 90, gamma: 0 };
  assert.equal(Math.round(screenTwist({ alpha: null, beta: 0, gamma: 90 }, level)), 90);
  assert.equal(screenTwist({ alpha: null, beta: 0, gamma: 0 }, { alpha: null, beta: 0, gamma: 0 }), null);
});

test('el giro de caja requiere inicio rápido y mantiene el comando solo cerca de 90°', () => {
  const turn = new QuarterTurn();
  turn.read(0, 0);
  assert.deepEqual(turn.read(40, 110), { command: null, suppress: true });
  assert.equal(turn.read(86, 275).command, null);
  assert.equal(turn.read(91, 385).command, 'SUBIR_CAJA');
  assert.equal(turn.read(70, 900).command, 'SUBIR_CAJA');
  assert.equal(turn.read(30, 980).command, null);
  turn.read(0, 1040);
  turn.read(-88, 1300);
  assert.equal(turn.read(-92, 1410).command, 'BAJAR_CAJA');
  assert.equal(turn.read(0, 1500).suppress, false);
  turn.read(27, 1850);
  turn.read(88, 2350);
  assert.equal(turn.read(90, 2490).command, null);
});

test('cada sacudida requiere impulsos opuestos y emite un solo cambio', () => {
  const shake = new SoundShake();
  const impulse = (at, x) => shake.read({ at, x, y: 0, z: 0 });
  assert.equal(impulse(10, 13), false);
  assert.equal(impulse(90, 13), false);
  assert.equal(impulse(120, -14), true);
  assert.equal(impulse(235, 15), false);
  assert.equal(impulse(570, -15), false);
  assert.equal(impulse(1510, -13), false);
  assert.equal(impulse(1640, 15), true);
});

test('una postura se confirma en 1500 ms, conserva el movimiento y resetea el contador al cambiar', () => {
  const panel = Object.create(PilotPanel.prototype);
  const calls = [];
  const field = { textContent: '' };
  Object.assign(panel, {
    source: 'hands', lastReading: 0, armed: true,
    get: () => field, render: () => {}, status: () => {},
    actions: { send: (command, held) => { calls.push([command, held]); return true; }, stop: () => calls.push('stop') },
  });
  for (let time = 100; time < 1600; time += 100) panel.read({ command: 'AVANZAR', text: '1 dedo' }, time);
  assert.deepEqual(calls, []);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1600);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1700);
  assert.deepEqual(calls, [['AVANZAR', true]]);
  panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, 1800);
  assert.equal(calls.at(-1), 'stop');
  for (let time = 1900; time <= 3200; time += 100) panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, time);
  assert.equal(calls.length, 2);
  panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, 3300);
  assert.deepEqual(calls.at(-1), ['GIRAR_IZQUIERDA', true]);
});

test('perder la mano durante la confirmación cancela el candidato', () => {
  const panel = Object.create(PilotPanel.prototype);
  const field = { textContent: '' };
  let sends = 0;
  Object.assign(panel, {
    source: 'hands', lastReading: 0, armed: true,
    get: () => field, render: () => {}, status: () => {}, checkFreshness: () => {},
    actions: { send: () => { sends++; return true; } },
  });
  for (let time = 100; time <= 1500; time += 100) panel.read({ command: 'AVANZAR', text: '1 dedo' }, time);
  panel.read({ valid: false }, 1550);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1600);
  assert.equal(sends, 0);
});
