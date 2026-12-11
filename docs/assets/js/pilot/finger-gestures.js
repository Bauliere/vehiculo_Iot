export const FINGER_COMMANDS = Object.freeze([
  'AVANZAR', 'RETROCEDER', 'GIRAR_IZQUIERDA', 'GIRAR_DERECHA',
  'SUBIR_CAJA', 'BAJAR_CAJA', 'ALTERNAR_LUCES', 'ALTERNAR_SONIDO',
]);

export function fingerGesture(hands) {
  if (!hands.length) return { count: null, command: null, neutral: false };
  const count = hands.reduce((total, hand) =>
    total + (hand.countFingers ?? hand.fingers).filter(Boolean).length + Number(Boolean(hand.controlThumb)), 0);
  const openPair = hands.length === 2 && hands.every(hand => (hand.countFingers ?? hand.fingers).every(Boolean));
  return {
    count, openPair,
    neutral: count === 0 || count >= 9,
    command: count === 0 ? 'DETENER' : FINGER_COMMANDS[count - 1] ?? null,
  };
}
