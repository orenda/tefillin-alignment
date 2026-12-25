// Normalize rotation and scale so every eye separation spans 64 crop pixels.
const WIDTH = 192,
  HEIGHT = 144,
  EYES = 64;
const CENTER = WIDTH / 2;
const EYE_Y = HEIGHT + 0.27 * EYES;
// Offsets are fractions of the distance between the eyes. A small release
// margin keeps normal hand motion from toggling a confirmed green result.
const ALIGN_BELOW = 0.075;
const RELEASE_AT = 0.09;
const SIZE = WIDTH * HEIGHT;
const gray = new Uint8Array(SIZE);
const histogram = new Uint16Array(256);
const dark = new Uint8Array(SIZE);
const queue = new Uint16Array(SIZE);

export function eyeFrame(face, width, height) {
  function point(index) {
    const p = face?.[index];
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
    return { x: p.x * width, y: p.y * height };
  }
  function middle(a, b) {
    return a && b && { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  // Eye corners stay put when the user glances at the on-screen guide.
  let a = middle(point(33), point(133)) || point(468);
  let b = middle(point(362), point(263)) || point(473);
  if (!a || !b) return null;
  if (a.x > b.x) [a, b] = [b, a];
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < Math.max(22, width * 0.055) || b.x - a.x < d * 0.7) return null;

  const m = middle(a, b);
  const u = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  const v = { x: -u.y, y: u.x };
  const forehead = point(10);
  const foreheadY = forehead ? ((forehead.x - m.x) * v.x + (forehead.y - m.y) * v.y) / d : -0.85;
  return {
    m,
    u,
    v,
    d,
    top: d * Math.max(-1.29, Math.min(-0.92, foreheadY - 0.31)),
    limit: Math.min(-0.65, foreheadY + 0.14),
  };
}

function brightness(pixels) {
  histogram.fill(0);
  let count = 0;
  for (let i = 0; i < SIZE; i++) {
    const p = 4 * i;
    gray[i] = (54 * pixels[p] + 183 * pixels[p + 1] + 19 * pixels[p + 2]) >> 8;
    if (pixels[p + 3] > 220) {
      histogram[gray[i]]++;
      count++;
    }
  }
  let median = 0,
    sum = 0;
  while (median < 255 && (sum += histogram[median]) < count / 2) median++;
  return median;
}

// Flood-fill one connected patch, consuming its pixels exactly once.
function component(start) {
  let count = 0,
    left = WIDTH,
    right = 0,
    top = HEIGHT,
    bottom = 0,
    total = 0;
  function visit(index) {
    if (!dark[index]) return;
    dark[index] = 0;
    queue[count++] = index;
  }
  visit(start);
  for (let n = 0; n < count; n++) {
    const i = queue[n],
      x = i % WIDTH,
      y = Math.floor(i / WIDTH);
    left = Math.min(x, left);
    right = Math.max(x, right);
    top = Math.min(y, top);
    bottom = Math.max(y, bottom);
    total += gray[i];
    if (x > 0) visit(i - 1);
    if (x < WIDTH - 1) visit(i + 1);
    if (y > 0) visit(i - WIDTH);
    if (y < HEIGHT - 1) visit(i + WIDTH);
  }
  return { left, right, top, bottom, count, mean: total / count };
}

function candidate(patch, pixels, limit) {
  const { left, right, top, bottom, count, mean } = patch;
  const width = right - left + 1,
    height = bottom - top + 1;
  const x = ((left + right + 1) / 2 - CENTER) / EYES;
  const y = ((top + bottom + 1) / 2 - EYE_Y) / EYES;
  if (Math.abs(x) > 0.75 || y > limit || y < -2.35) return null;
  // A small strap detail can pass the contrast test while the actual box blends into hair.
  // At 64 pixels per eye separation, require at least 10 pixels on each side.
  if (width < 10 || height < 10 || width > 64 || height > 72) return null;
  if (width / height < 0.55 || width / height > 1.9 || count / (width * height) < 0.62) return null;
  if (left < 2 || right >= WIDTH - 2 || top < 2 || bottom >= HEIGHT - 2) return null;

  // A dark patch needs visible contrast on both sides. Ignore the bottom edge
  // where the box can meet a dark strap. Reject clipped regions at the frame edge.
  let before = 0,
    after = 0;
  for (let row = top; row <= bottom; row++) {
    const a = row * WIDTH + left - 2,
      b = row * WIDTH + right + 2;
    if (pixels[a * 4 + 3] < 220 || pixels[b * 4 + 3] < 220) return null;
    before += gray[a];
    after += gray[b];
  }
  const above = (top - 2) * WIDTH + Math.floor((left + right) / 2);
  if (pixels[above * 4 + 3] < 220 || Math.min(before, after) / height - mean < 18) return null;
  return { x, y, width: width / EYES, height: height / EYES };
}

export function findBox(pixels, limit) {
  const median = brightness(pixels);
  if (median < 32) return { state: 'uncertain' };
  const strict = Math.min(54, Math.round(median * 0.45));
  const relaxed = Math.min(76, Math.round(median * 0.53));
  let box = null,
    suspicious = false;
  for (const threshold of [strict, relaxed]) {
    for (let i = 0; i < SIZE; i++) dark[i] = pixels[4 * i + 3] > 220 && gray[i] <= threshold;
    for (let i = 0; i < SIZE; i++) {
      if (!dark[i]) continue;
      const patch = component(i);
      if (patch.count < 40) continue;
      suspicious = true;
      const next = candidate(patch, pixels, limit);
      if (!next) continue;
      // The same box can appear at both thresholds. Never guess between two boxes.
      if (box && Math.hypot(box.x - next.x, box.y - next.y) > 0.08) return { state: 'uncertain' };
      box ??= next;
    }
  }
  if (box) return { box };
  return { state: suspicious ? 'uncertain' : 'nobox' };
}

export function decision(history, result, now) {
  if (!result.box) {
    history.length = 0;
    return result.state;
  }
  const { x, y } = result.box;
  const last = history.at(-1);
  if (last && (now - last.time > 500 || Math.hypot(x - last.x, y - last.y) > 0.12)) history.length = 0;
  const sample = { x, y, time: now };
  history.push(sample);
  if (history.length > 3) history.shift();
  if (history.length < 3) return 'uncertain';
  sample.aligned = last.aligned
    ? Math.abs(x) < RELEASE_AT
    : history.every((p) => Math.abs(p.x) < ALIGN_BELOW);
  if (sample.aligned) return 'aligned';
  // The camera preview is mirrored.
  if (history.every((p) => p.x >= ALIGN_BELOW)) return 'right';
  if (history.every((p) => p.x <= -ALIGN_BELOW)) return 'left';
  return 'uncertain';
}

export function createDetector() {
  const crop = document.createElement('canvas');
  crop.width = WIDTH;
  crop.height = HEIGHT;
  const ctx = crop.getContext('2d', { willReadFrequently: true });
  return function detect(video, face, history, now) {
    const tracking = eyeFrame(face, video.videoWidth, video.videoHeight);
    if (!tracking) return { state: decision(history, { state: 'face' }, now) };
    const { m, u, v, d, limit } = tracking;
    const scale = EYES / d;
    ctx.resetTransform();
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.setTransform(
      scale * u.x,
      scale * v.x,
      scale * u.y,
      scale * v.y,
      CENTER - scale * (m.x * u.x + m.y * u.y),
      EYE_Y - scale * (m.x * v.x + m.y * v.y)
    );
    ctx.drawImage(video, 0, 0);
    const result = findBox(ctx.getImageData(0, 0, WIDTH, HEIGHT).data, limit);
    if (result.box) {
      const { x, y, width, height } = result.box;
      tracking.box = { x: x * d, y: y * d, width: width * d, height: height * d };
    }
    return { tracking, state: decision(history, result, now) };
  };
}
