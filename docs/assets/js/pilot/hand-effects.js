// Composición adaptada de la práctica 5.1 de CONTROL.
const makeLayer = () =>
  document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const asset = (file) => new URL('../../vendor/hand-tracking/' + file, import.meta.url).href;
function fit(ctx, w, h) {
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  }
}
function outlineCat(img) {
  const ctx = makeLayer(),
    w = 416,
    h = Math.round((w * img.naturalHeight) / img.naturalWidth);
  fit(ctx, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h),
    d = pixels.data;
  // Recorrer sólo el blanco conectado al borde conserva el pelo claro dentro del gorro.
  const visited = new Uint8Array(w * h),
    queue = new Int32Array(w * h);
  let read = 0,
    end = 0;
  function visit(i) {
    if (visited[i]) return;
    visited[i] = 1;
    const k = i * 4;
    if (Math.min(d[k], d[k + 1], d[k + 2]) < 246) return;
    d[k + 3] = 0;
    queue[end++] = i;
  }
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (read < end) {
    const i = queue[read++],
      x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i + w < w * h) visit(i + w);
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx.canvas;
}

export class HandEffects {
  constructor(video, canvas, label) {
    Object.assign(this, { video, canvas, label });
    this.context = canvas.getContext('2d');
    this.frozen = makeLayer();
    this.trail = makeLayer();
    this.mask = makeLayer();
    this.subject = makeLayer();
    this.stamp = makeLayer();
    this.segmentInput = makeLayer();
    this.flakes = Array.from({ length: 90 }, () => ({
      x: Math.random(), y: Math.random(), s: Math.random(), phase: Math.random() * Math.PI * 2,
    }));
    const image = new Image();
    image.onload = () => { if (!this.closed) this.cat = outlineCat(image); };
    image.src = asset('effects/meimei.jpg');
    this.stop();
  }

  display(label) {
    this.canvas.hidden = !label;
    this.label.hidden = !label;
    if (this.label.textContent !== label) this.label.textContent = label;
  }

  stop() {
    this.fx = null;
    this.pinchAt = null;
    this.lastPinch = null;
    this.palmAt = null;
    this.palmSeen = null;
    this.trailBlocked = false;
    this.display('');
  }

  destroy() {
    this.stop();
    this.closed = true;
    this.segmenter?.close();
  }

  async loadSegmenter() {
    try {
      const { ImageSegmenter, FilesetResolver } = await import(asset('vision_bundle.mjs'));
      const files = await FilesetResolver.forVisionTasks(asset('wasm'));
      const segmenter = await ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: asset('effects/selfie_segmenter.tflite'), delegate: 'CPU' },
        runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      });
      if (this.closed) segmenter.close();
      else this.segmenter = segmenter;
    } catch {
      // La detección de comandos y Mei Mei siguen disponibles sin segmentación.
    }
  }

  draw(hands, now) {
    if (this.closed || this.video.readyState < 2) return;
    const { videoWidth: w, videoHeight: h } = this.video;
    fit(this.context, w, h);
    if (this.fx?.mode === 'trail') {
      if (now < this.fx.started + 9000) {
        try { this.drawTrail(this.context, this.video, this.fx, now); }
        catch { this.fx = null; this.display(''); }
        return;
      }
      this.fx = null;
      this.trailBlocked = true;
      this.display('');
    }
    const palm = hands.find(hand => hand.meimei);
    const pinch = hands.find(hand => hand.side === 'Left' && !hand.fist && hand.pinch <= (this.pinchAt == null ? .3 : .42));
    if (!pinch) this.trailBlocked = false;
    if (palm || !pinch || this.trailBlocked) this.pinchAt = this.lastPinch = null;
    else {
      if (this.lastPinch == null || now - this.lastPinch > 280) this.pinchAt = now;
      this.lastPinch = now;
      this.loading ??= this.loadSegmenter();
    }

    if (this.pinchAt != null && now - this.pinchAt >= 2000 && this.segmenter) {
      this.startTrail(pinch, hands, now, w, h);
      return;
    }
    if (palm) {
      this.palmAt ??= now;
      this.palmSeen = now;
      if (now - this.palmAt >= 360) {
        this.fx ??= { mode: 'palm', started: now };
        this.fx.anchor = palm.points[9].x;
      }
    } else {
      this.palmAt = null;
      if (this.fx?.mode === 'palm' && now - this.palmSeen > 320) this.fx = null;
    }
    this.context.clearRect(0, 0, w, h);
    this.display(this.fx?.mode === 'palm' ? 'Mei Mei' : '');
    if (this.fx?.mode === 'palm') this.drawWinter(this.context, this.fx, now);
  }

  startTrail(pinch, hands, now, w, h) {
    for (const layer of [this.frozen, this.trail, this.stamp, this.subject]) {
      fit(layer, w, h);
      layer.clearRect(0, 0, w, h);
    }
    this.frozen.drawImage(this.video, 0, 0, w, h);
    this.context.drawImage(this.frozen.canvas, 0, 0);
    const a = pinch.points[8];
    const b = hands.find(hand => hand !== pinch)?.points[8];
    const two = b && Math.abs(a.x - b.x) > .18 && Math.abs(a.y - b.y) > .15;
    const roi = two ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
      : { x: Math.max(.02, Math.min(.28, a.x - .35)), y: Math.max(.02, Math.min(.3, a.y - .34)), w: .7, h: .68 };
    this.fx = { mode: 'trail', started: now, roi };
    this.lastStamp = -Infinity;
    this.pinchAt = null;
    this.display('Sandevistan');
  }

  drawTrail(ctx, video, fx, now) {
    const { width: w, height: h } = ctx.canvas;
    const sampleWidth = Math.min(448, w);
    fit(this.segmentInput, sampleWidth, Math.round((sampleWidth * h) / w));
    this.segmentInput.drawImage(
      video,
      0,
      0,
      this.segmentInput.canvas.width,
      this.segmentInput.canvas.height
    );
    this.segmenter.segmentForVideo(this.segmentInput.canvas, now, result => {
      const mask = result.confidenceMasks.at(-1);
      const values = mask.getAsFloat32Array();
      const { width: mw, height: mh } = mask;
      fit(this.mask, mw, mh);
      const pixels = this.mask.createImageData(mw, mh);
      for (let i = 0; i < values.length; i++)
        pixels.data[i * 4 + 3] = Math.max(0, Math.min(1, (values[i] - 0.24) / 0.52)) * 255;
      this.mask.putImageData(pixels, 0, 0);
    });
    const s = this.subject;
    s.globalCompositeOperation = 'copy';
    s.drawImage(video, 0, 0, w, h);
    s.globalCompositeOperation = 'destination-in';
    s.drawImage(this.mask.canvas, 0, 0, w, h);
    s.globalCompositeOperation = 'source-over';
    if (now - this.lastStamp >= 95) {
      const t = this.stamp;
      t.globalCompositeOperation = 'copy';
      t.drawImage(s.canvas, 0, 0);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = 'hsl(' + (((now - fx.started) * 0.11 + 140) % 360) + ' 82% 66%)';
      t.fillRect(0, 0, w, h);
      this.trail.shadowColor = '#13221d';
      this.trail.shadowBlur = 3;
      this.trail.drawImage(t.canvas, 0, 0);
      this.lastStamp = now;
    }
    const r = fx.roi,
      box = [r.x * w, r.y * h, r.w * w, r.h * h];
    ctx.drawImage(this.frozen.canvas, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(...box);
    ctx.clip();
    ctx.fillStyle = '#00b85c';
    ctx.fillRect(...box);
    ctx.drawImage(this.trail.canvas, 0, 0);
    ctx.drawImage(s.canvas, 0, 0);
    ctx.restore();
    ctx.strokeStyle = '#62fb71';
    ctx.lineWidth = 2;
    ctx.strokeRect(...box);
  }
  drawWinter(ctx, fx, now) {
    const { width: w, height: h } = ctx.canvas,
      t = (now - fx.started) / 1000;
    if (this.cat) {
      const ch = Math.min(h * 0.76, w * 0.55),
        cw = (ch * this.cat.width) / this.cat.height;
      // La mano levantada señala el lado del encuadre donde aparecerá el gato.
      const x = fx.anchor < 0.5 ? w * 0.025 : w * 0.975 - cw;
      ctx.drawImage(this.cat, x, h - ch, cw, ch);
    }
    for (const f of this.flakes) {
      const x = ((f.x + Math.sin(t * 0.45 + f.phase) * 0.012 + 1) % 1) * w;
      const y = ((f.y + t * (0.025 + 0.048 * f.s)) % 1) * h,
        size = Math.max(2, Math.round(h * (0.004 + 0.007 * f.s)));
      ctx.fillStyle = 'rgba(235,250,255,' + (0.48 + 0.5 * f.s) + ')';
      ctx.fillRect(Math.round(x), Math.round(y), size, size);
      if (f.s > 0.8)
        ctx.fillRect(
          Math.round(x - size),
          Math.round(y + size * 0.3),
          size * 3,
          Math.max(1, size * 0.4)
        );
    }
  }
}
