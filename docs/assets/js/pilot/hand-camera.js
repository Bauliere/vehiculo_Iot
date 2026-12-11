export { HandEffects } from './hand-effects.js';
import { describe } from './hand-geometry.js?v=counts';
import { fingerGesture } from './finger-gestures.js?v=shared';

const media = name => new URL('../../vendor/hand-tracking/' + name, import.meta.url).href;

async function mainThreadDetector() {
  const { HandLandmarker, FilesetResolver } = await import(media('vision_bundle.mjs'));
  const files = await FilesetResolver.forVisionTasks(media('wasm'));
  const hand = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: media('hand_landmarker.task'), delegate: 'CPU' },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5,
  });
  return { connections: HandLandmarker.HAND_CONNECTIONS, close: () => hand.close(), async read(video, time) {
    const result = hand.detectForVideo(video, time);
    return result.landmarks.map((points, i) => ({ points, world: result.worldLandmarks[i],
      side: result.handedness[i][0].categoryName }));
  } };
}

async function workerDetector(signal) {
  const worker = new Worker(new URL('./hand-worker.js', import.meta.url));
  let closed = false;
  let cancel;
  const close = () => {
    closed = true;
    worker.terminate();
    cancel?.();
    signal.removeEventListener('abort', close);
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    function reply(run) {
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          cancel = null;
          worker.removeEventListener('message', message);
          worker.removeEventListener('error', error);
        };
        const message = ({ data }) => {
          cleanup();
          if (data.type === 'error') reject(new Error('MediaPipe'));
          else resolve(data);
        };
        const error = event => {
          event.preventDefault();
          cleanup();
          reject(new Error('MediaPipe'));
        };
        cancel = () => { cleanup(); reject(new DOMException('Camera closed', 'AbortError')); };
        worker.addEventListener('message', message);
        worker.addEventListener('error', error);
        try { run(); } catch (failure) { cleanup(); reject(failure); }
      });
    }
    const { connections } = await reply(() => worker.postMessage({ type: 'start' }));
    return { connections, close, async read(video, time) {
      const scale = Math.min(1, 420 / Math.max(video.videoWidth, video.videoHeight));
      const bitmap = scale < 1
        ? await createImageBitmap(video, {
          resizeWidth: Math.round(video.videoWidth * scale),
          resizeHeight: Math.round(video.videoHeight * scale),
        }).catch(() => createImageBitmap(video))
        : await createImageBitmap(video);
      if (closed) { bitmap.close(); return []; }
      const { hands } = await reply(() => worker.postMessage({ type: 'frame', bitmap, time }, [bitmap]));
      return hands;
    } };
  } catch (error) {
    close();
    throw error;
  }
}

function draw(context, hands, connections) {
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  context.lineWidth = 2;
  context.strokeStyle = '#efcd70';
  context.fillStyle = '#fff4cf';
  for (const { points } of hands) {
    context.beginPath();
    for (const { start, end } of connections) {
      context.moveTo(points[start].x * width, points[start].y * height);
      context.lineTo(points[end].x * width, points[end].y * height);
    }
    context.stroke();
    for (const point of points) {
      context.beginPath();
      context.arc(point.x * width, point.y * height, 2, 0, Math.PI * 2);
      context.fill();
    }
  }
}

export async function openHandCamera(video, canvas, onReading, signal) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: {
    facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 },
  }, audio: false });
  let detector;
  let frame;
  let closed = false;
  let lastFrame = -1;
  let lastRead = 0;
  const context = canvas.getContext('2d');
  const resize = () => {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  };
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    cancelAnimationFrame(frame);
    video.removeEventListener('resize', resize);
    if (video.srcObject === stream) video.srcObject = null;
    stream.getTracks().forEach(track => track.stop());
    detector?.close();
    context.clearRect(0, 0, canvas.width, canvas.height);
  };
  try {
    if (signal.aborted) { close(); return null; }
    signal.addEventListener('abort', close, { once: true });
    video.srcObject = stream;
    await video.play();
    if (closed) return null;
    if (typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function') {
      detector = await workerDetector(signal).catch(() => null);
    }
    if (signal.aborted) { detector?.close(); return null; }
    detector ??= await mainThreadDetector();
    if (signal.aborted) { detector.close(); return null; }
    resize();
    video.addEventListener('resize', resize);
    async function read(now) {
      if (closed) return;
      if (video.readyState >= 2 && video.currentTime !== lastFrame && now - lastRead >= 90) {
        try {
          lastRead = now;
          lastFrame = video.currentTime;
          const hands = await detector.read(video, now);
          if (closed) return;
          draw(context, hands, detector.connections);
          const described = hands.map(hand => describe(hand, canvas.width / canvas.height));
          onReading({ ...fingerGesture(described), hands: described }, now);
        } catch {
          if (closed) return;
          close();
          onReading(null, now);
          return;
        }
      }
      if (!closed) frame = requestAnimationFrame(read);
    }
    for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
      if (closed) return;
      close();
      onReading(null, performance.now());
    });
    frame = requestAnimationFrame(read);
    return close;
  } catch (error) {
    close();
    throw error;
  }
}
