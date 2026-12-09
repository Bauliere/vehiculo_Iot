export const FINGER_COMMANDS = Object.freeze([
  ['AVANZAR', 'Avanzar'], ['RETROCEDER', 'Retroceder'],
  ['GIRAR_IZQUIERDA', 'Girar a la izquierda'], ['GIRAR_DERECHA', 'Girar a la derecha'],
  ['SUBIR_CAJA', 'Subir caja'], ['BAJAR_CAJA', 'Bajar caja'],
  ['ALTERNAR_LUCES', 'Alternar luces'], ['ALTERNAR_SONIDO', 'Alternar sonido'],
]);

export function fingerGesture(hands) {
  const left = hands.find(hand => hand.side === 'Left');
  const right = hands.find(hand => hand.side === 'Right');
  if (!left || !right) return { count: null, command: null, neutral: false };

  const count = [left, right].reduce((total, hand) =>
    total + (hand.countFingers ?? hand.fingers).filter(Boolean).length + Number(Boolean(hand.controlThumb)), 0);
  const neutral = count >= 9;
  const stop = count === 0 && left.fist && right.fist;
  return { count, neutral, command: stop ? 'DETENER' : FINGER_COMMANDS[count - 1]?.[0] ?? null };
}
