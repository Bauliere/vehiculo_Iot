let detector;

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    try {
      const folder = new URL('../../vendor/hand-tracking/', self.location.href);
      const { HandLandmarker, FilesetResolver } = await import(new URL('vision_bundle.mjs', folder).href);
      const files = await FilesetResolver.forVisionTasks(new URL('wasm', folder).href);
      detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', folder).href, delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5,
      });
      self.postMessage({ type: 'ready', connections: HandLandmarker.HAND_CONNECTIONS });
    } catch {
      self.postMessage({ type: 'error' });
    }
    return;
  }
  if (!detector) { data.bitmap?.close(); return; }
  try {
    const result = detector.detectForVideo(data.bitmap, data.time);
    const hands = result.landmarks.map((points, i) => ({ points, world: result.worldLandmarks[i],
      side: result.handedness[i][0].categoryName }));
    self.postMessage({ type: 'reading', hands, time: data.time });
  } catch {
    self.postMessage({ type: 'error' });
  } finally {
    data.bitmap.close();
  }
};
