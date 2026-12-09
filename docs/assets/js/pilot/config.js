export const tuning = Object.freeze({
  tiltEnter: 25, tiltExit: 16, axisLead: 8,
  yawEnter: 28,
  neutral: 10, stableMs: 360, neutralMs: 220,
  filterMs: 140, staleMs: 450, calibrationMs: 520, calibrationSpread: 3.5,
  shakeStart: 7.2, shakeBrake: 3.2, shakeMinMs: 100, shakeMaxMs: 300,
  shakeLockMs: 950, pulseMs: 500
});

// Nombres del catálogo verificado de la unidad 1. Los IDs se resuelven desde REST.
export const commands = Object.freeze({
  forward: 'AVANZAR', reverse: 'RETROCEDER',
  left: 'GIRAR_IZQUIERDA', right: 'GIRAR_DERECHA',
  boxUp: 'SUBIR_CAJA', boxDown: 'BAJAR_CAJA',
  lights: 'ALTERNAR_LUCES', sound: 'ALTERNAR_SONIDO', stop: 'DETENER'
});
