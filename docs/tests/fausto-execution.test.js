import test from 'node:test';
import assert from 'node:assert/strict';
import { FaustoChat } from '../assets/js/components/fausto-chat.js';
import { ApiError } from '../assets/js/utils/errors.js';

const plan = { plan_id: 'abcdefghijklmnopqrstuv', pasos: [{ comando: 'SUBIR_CAJA', duracion_ms: 500 }] };

function mockChat({ blocker = '', send = async () => {} } = {}) {
  const chat = Object.create(FaustoChat.prototype);
  const reports = [];
  const requests = [];
  Object.assign(chat, {
    vehicleId: 1, run: null, stopping: false,
    movementBlocker: () => blocker,
    status: message => reports.push(message),
    addMessage: message => reports.push(message),
    onRun: () => {},
    api: { faustoPlan: async (...args) => { requests.push(args); return send(); } },
  });
  return { chat, reports, requests };
}

test('una propuesta física válida solicita el inicio una sola vez', async () => {
  const { chat, requests, reports } = mockChat();
  await chat.executeMovement(plan);
  assert.deepEqual(requests, [[1, plan.plan_id, 'ejecutar']]);
  assert.match(reports.at(-1), /Recorrido aceptado/);
});

test('Fausto conserva el rechazo de AWS y el motivo de un bloqueo local', async () => {
  const reason = 'Otra pestaña tiene el mando de esta unidad.';
  const remote = mockChat({ send: async () => { throw new ApiError(reason, { status: 409 }); } });
  await remote.chat.executeMovement(plan);
  assert.equal(remote.chat.run, null);
  assert.equal(remote.reports.at(-1), 'Recorrido rechazado · HTTP 409. ' + reason);

  const local = mockChat({ blocker: 'Espera a que CONTROL y la ESP estén conectados por WSS.' });
  await local.chat.executeMovement(plan);
  assert.equal(local.requests.length, 0);
  assert.match(local.reports.at(-1), /Recorrido sin iniciar.*WSS/);
});
