import test from 'node:test';
import assert from 'node:assert/strict';
import { QuarterTurn, screenTwist } from '../assets/js/pilot/phone-gestures.js';
import { PilotPanel } from '../assets/js/components/pilot-panel.js';
import { TiltInput } from '../assets/js/pilot/tilt-input.js';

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
  assert.deepEqual(turn.read(40, 110), { command: null, suppress: false });
  assert.equal(turn.read(86, 275).command, null);
  assert.equal(turn.read(91, 385).command, 'SUBIR_CAJA');
  assert.equal(turn.read(70, 900).command, 'SUBIR_CAJA');
  assert.deepEqual(turn.read(30, 980), { command: null, suppress: true });
  turn.read(0, 1040);
  turn.read(-88, 1300);
  assert.equal(turn.read(-92, 1410).command, 'BAJAR_CAJA');
  assert.equal(turn.read(0, 1500).suppress, false);
  turn.read(27, 1850);
  turn.read(88, 2350);
  assert.equal(turn.read(90, 2490).command, null);
});

test('la inclinación lateral con el móvil erguido permite dirigir incluso si también mide giro', () => {
  const readings = [];
  const input = new TiltInput({ read: reading => readings.push(reading), describe: () => {} });
  const sample = (at, beta, gamma) => input.orientation({ alpha: null, beta, gamma, screen: 0, at });
  input.calibrate(0);
  for (let at = 0; at <= 700; at += 25) sample(at, 80, 0);
  for (let at = 725; at <= 1500; at += 25) sample(at, 44, -65);
  assert.ok(readings.at(-1).angles.twist < -40);
  assert.equal(readings.at(-1).command, 'GIRAR_IZQUIERDA');
  for (let at = 1525; at <= 1900; at += 25) sample(at, 80, 0);
  for (let at = 1925; at <= 2700; at += 25) sample(at, 44, 65);
  assert.equal(readings.at(-1).command, 'GIRAR_DERECHA');
  assert.equal(readings.some(({ command }) => command === 'SUBIR_CAJA' || command === 'BAJAR_CAJA'), false);
});

test('una postura se confirma en 1000 ms, conserva el movimiento y resetea el contador al cambiar', () => {
  const panel = Object.create(PilotPanel.prototype);
  const calls = [];
  const field = { textContent: '' };
  Object.assign(panel, {
    source: 'hands', lastReading: 0, armed: true,
    get: () => field, render: () => {}, status: () => {},
    actions: { send: (command, held) => { calls.push([command, held]); return true; }, stop: () => calls.push('stop') },
  });
  for (let time = 100; time < 1100; time += 100) panel.read({ command: 'AVANZAR', text: '1 dedo' }, time);
  assert.deepEqual(calls, []);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1100);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1200);
  assert.deepEqual(calls, [['AVANZAR', true]]);
  panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, 1300);
  assert.equal(calls.at(-1), 'stop');
  for (let time = 1400; time < 2300; time += 100) panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, time);
  assert.equal(calls.length, 2);
  panel.read({ command: 'GIRAR_IZQUIERDA', text: '3 dedos' }, 2300);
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
  for (let time = 100; time < 1100; time += 100) panel.read({ command: 'AVANZAR', text: '1 dedo' }, time);
  panel.read({ valid: false }, 1050);
  panel.read({ command: 'AVANZAR', text: '1 dedo' }, 1100);
  assert.equal(sends, 0);
});

test('la cámara habilita el mando tras un gesto neutral y un puño detiene de inmediato', () => {
  const panel = Object.create(PilotPanel.prototype);
  const calls = [];
  const field = { textContent: '' };
  Object.assign(panel, {
    source: 'hands', lastReading: 0, camera: () => {},
    get: () => field, render: () => {}, status: () => {},
    actions: {
      canDrive: () => true, onArm: () => calls.push('arm'),
      send: command => { calls.push(command); return true; },
      stop: explicit => calls.push(explicit),
    },
  });
  const forward = { command: 'AVANZAR', text: '1 dedo' };
  const fist = { command: 'DETENER', neutral: true, text: '0 dedos' };
  for (let time = 100; time <= 1200; time += 100) panel.read(forward, time);
  assert.deepEqual(calls, []);
  panel.read(fist, 1300);
  panel.read(fist, 1520);
  for (let time = 1600; time <= 2600; time += 100) panel.read(forward, time);
  panel.read(fist, 2620);
  assert.deepEqual(calls, ['arm', 'AVANZAR', true]);
  panel.read(fist, 2720);
  panel.read(fist, 2940);
  assert.deepEqual(calls, ['arm', 'AVANZAR', true, 'arm']);
  panel.handPaused = true;
  panel.halt();
  panel.read(fist, 3000);
  panel.read(fist, 3220);
  assert.equal(panel.armed, false);
});

test('las dos palmas habilitan el mando cuando el móvil solo cuenta ocho dedos', () => {
  const panel = Object.create(PilotPanel.prototype);
  const calls = [];
  const field = { textContent: '' };
  Object.assign(panel, {
    source: 'hands', lastReading: 0, camera: () => {},
    get: () => field, render: () => {}, status: () => {},
    actions: {
      canDrive: () => true, onArm: () => calls.push('arm'),
      send: command => { calls.push(command); return true; },
    },
  });
  const palms = { command: 'ALTERNAR_SONIDO', text: '8 dedos', openPair: true };
  for (let time = 100; time <= 1700; time += 400) panel.read(palms, time);
  assert.deepEqual(calls, ['arm']);
  const command = { command: 'AVANZAR', text: '1 dedo' };
  for (let time = 1800; time <= 3000; time += 400) panel.read(command, time);
  assert.deepEqual(calls, ['arm', 'AVANZAR']);
});
