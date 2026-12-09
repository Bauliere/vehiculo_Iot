const degrees = (x) => (x * 180) / Math.PI;
export const angleDifference = (angle, reference) => ((angle - reference + 540) % 360) - 180;
const depth = (a, b) => (a.z ?? 0) - (b.z ?? 0);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, depth(a, b));
const angle = (a, b, c) => {
  const product = dist(a, b) * dist(b, c);
  if (!product) return 0;
  return degrees(
    Math.acos(
      Math.max(-1, Math.min(1, (
        (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) + depth(a, b) * depth(c, b)
      ) / product))
    )
  );
};
const extendedFingers = (points, ratio) => [8, 12, 16, 20].map(
  (i) => angle(points[i - 3], points[i - 2], points[i]) > 148 && ratio(0, i) > ratio(0, i - 2) + 0.14
);
const closedFist = (fingers, ratio) =>
  fingers.every((value) => !value) && ratio(0, 8) < 1.23 && ratio(0, 12) < 1.25;
const thumbOutsidePalm = (tip, index, pinky, palm) => {
  const radial = (tip.x - index.x) * (index.x - pinky.x) +
    (tip.y - index.y) * (index.y - pinky.y) + depth(tip, index) * depth(index, pinky);
  return radial > 0.12 * palm * dist(index, pinky);
};

export function describe(hand, aspect = 1) {
  const p = hand.points.map(({ x, y }) => ({ x: x * aspect, y }));
  const palm = Math.max(0.0001, dist(p[0], p[9]));
  const ratio = (a, b) => dist(p[a], p[b]) / palm;
  const imageFingers = extendedFingers(p, ratio);
  const gap = Math.max(ratio(8, 12), ratio(12, 16), ratio(16, 20));
  const cross = (p[5].x - p[0].x) * (p[17].y - p[0].y) - (p[5].y - p[0].y) * (p[17].x - p[0].x);
  const front = hand.side === 'Right' ? cross < 0 : cross > 0;
  const meimei = imageFingers.every(Boolean) && angle(p[2], p[3], p[4]) > 136 &&
    ratio(0, 4) > ratio(0, 3) + .06 && gap < .44 &&
    Math.min(ratio(4, 5), ratio(4, 6), ratio(4, 7)) < .52 &&
    ratio(5, 17) > .48 && front && p[9].y < p[0].y - .4 * palm;
  // Los ángulos y las proporciones 3D conservan la postura al inclinarse hacia la cámara.
  const world = hand.world?.length === 21 &&
    hand.world.every(({ x, y, z }) => Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) &&
    dist(hand.world[0], hand.world[9]) > 0.0001 ? hand.world : null;
  const w = world || hand.points.map(({ x, y, z }) => ({ x: x * aspect, y, z: (z ?? 0) * aspect }));
  const worldPalm = world && dist(world[0], world[9]);
  const controlRatio = world ? (a, b) => dist(world[a], world[b]) / worldPalm : ratio;
  const fingers = world ? extendedFingers(world, controlRatio) : imageFingers;
  const controlThumb = angle(w[2], w[3], w[4]) > 142 &&
    controlRatio(0, 4) > controlRatio(0, 3) + 0.08 &&
    Math.min(controlRatio(5, 4), controlRatio(9, 4)) > 0.5 &&
    thumbOutsidePalm(w[4], w[5], w[17], worldPalm || palm);
  return {
    ...hand,
    fingers,
    countFingers: fingers.map((extended, index) => extended || imageFingers[index]),
    controlThumb,
    pinch: ratio(4, 8),
    meimei,
    fist: closedFist(fingers, controlRatio),
  };
}
