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
  // Strong yaw moves the projected midpoint away from the head's midline.
  const nose = point(1);
  if (nose && Math.abs((nose.x - m.x) * u.x + (nose.y - m.y) * u.y) > 0.35 * d) return null;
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

function verifiedCandidate(patch, pixels, limit, threshold) {
  const next = candidate(patch, pixels, limit);
  if (!next) return null;
  const left = patch.left,
    right = patch.right,
    top = patch.top,
    bottom = patch.bottom;
  if (!shapeOk(left, right, top, bottom, threshold)) return { rejected: true, ...next };
  const cut = darkCut(left, right, top, bottom, threshold);
  if (!occupiedCorners(left, right, top, bottom, cut)) return { rejected: true, ...next };
  return next;
}

function acceptedBox(proposal, threshold) {
  if (!proposal?.box) return null;
  return verifiedBox(proposal.box, threshold) ? proposal : null;
}

// Round hair, moles and other blobs can pass size, fill and side contrast.
// Keep the corner cut below the surrounding brightness so dim backgrounds
// cannot fill an oval's empty corners.
function occupiedCorners(left, right, top, bottom, threshold) {
  if (left < 2 || right >= WIDTH - 2 || top < 2 || bottom >= HEIGHT - 2) return false;
  const width = right - left + 1,
    height = bottom - top + 1;
  if (width < 4 || height < 4) return false;
  const cornerW = Math.max(2, Math.round(width * 0.22));
  const cornerH = Math.max(2, Math.round(height * 0.22));
  for (const [x0, y0] of [
    [left, top],
    [right - cornerW + 1, top],
    [left, bottom - cornerH + 1],
    [right - cornerW + 1, bottom - cornerH + 1],
  ]) {
    let darkCount = 0;
    for (let y = y0; y < y0 + cornerH; y++) {
      for (let x = x0; x < x0 + cornerW; x++) {
        if (gray[y * WIDTH + x] <= threshold) darkCount++;
      }
    }
    if (darkCount / (cornerW * cornerH) < 0.55) return false;
  }
  return true;
}

function boxBounds(box) {
  const width = box.width * EYES,
    height = box.height * EYES;
  const cx = CENTER + box.x * EYES,
    cy = EYE_Y + box.y * EYES;
  return {
    left: Math.round(cx - width / 2),
    right: Math.round(cx + width / 2) - 1,
    top: Math.round(cy - height / 2),
    bottom: Math.round(cy + height / 2) - 1,
  };
}

function regionMean(left, right, top, bottom) {
  let total = 0,
    count = 0;
  for (let y = Math.max(0, top); y <= Math.min(HEIGHT - 1, bottom); y++) {
    for (let x = Math.max(0, left); x <= Math.min(WIDTH - 1, right); x++) {
      total += gray[y * WIDTH + x];
      count++;
    }
  }
  return count ? total / count : 255;
}

function surroundMean(left, right, top, bottom) {
  let total = 0,
    count = 0;
  for (let y = top; y <= bottom; y++) {
    if (left >= 2) {
      total += gray[y * WIDTH + left - 2];
      count++;
    }
    if (right <= WIDTH - 3) {
      total += gray[y * WIDTH + right + 2];
      count++;
    }
  }
  return count ? total / count : 255;
}

function darkCut(left, right, top, bottom, threshold) {
  const inside = regionMean(left, right, top, bottom);
  const surround = surroundMean(left, right, top, bottom);
  const mid = (inside + surround) / 2;
  return Math.min(Math.max(threshold, mid), surround - 1);
}

function rowWidth(left, right, y, cut) {
  let first = -1,
    last = -1;
  for (let x = left; x <= right; x++) {
    if (gray[y * WIDTH + x] > cut) continue;
    if (first < 0) first = x;
    last = x;
  }
  return first < 0 ? 0 : last - first + 1;
}

// Ovals narrow toward both ends. A wider base, taper, glare or modest tilt
// does not shrink both the upper and lower quartiles relative to the middle.
function elliptical(left, right, top, bottom, cut) {
  const height = bottom - top + 1;
  if (height < 8) return false;
  const mid = rowWidth(left, right, top + Math.round((height - 1) * 0.5), cut);
  if (mid < 4) return false;
  const upper = rowWidth(left, right, top + Math.round((height - 1) * 0.2), cut);
  const lower = rowWidth(left, right, top + Math.round((height - 1) * 0.8), cut);
  return upper / mid < 0.92 && lower / mid < 0.92;
}

// A flat-bottom dome keeps a wide base and a narrow cap.
function flatDome(left, right, top, bottom, cut) {
  const height = bottom - top + 1;
  if (height < 8) return false;
  const mid = rowWidth(left, right, top + Math.round((height - 1) * 0.5), cut);
  if (mid < 4) return false;
  const cap = rowWidth(left, right, top, cut);
  const base = rowWidth(left, right, bottom, cut);
  return cap / mid < 0.35 && base / mid > 0.9;
}

function patchFill(left, right, top, bottom, cut) {
  let darkCount = 0;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (gray[y * WIDTH + x] <= cut) darkCount++;
    }
  }
  return darkCount / ((right - left + 1) * (bottom - top + 1));
}

function shapeOk(left, right, top, bottom, threshold) {
  const cut = darkCut(left, right, top, bottom, threshold);
  return (
    patchFill(left, right, top, bottom, cut) >= 0.68 &&
    !elliptical(left, right, top, bottom, cut) &&
    !flatDome(left, right, top, bottom, cut)
  );
}

function verifiedBox(box, threshold) {
  if (!box) return false;
  const { left, right, top, bottom } = boxBounds(box);
  const cut = darkCut(left, right, top, bottom, threshold);
  return (
    shapeOk(left, right, top, bottom, threshold) &&
    occupiedCorners(left, right, top, bottom, cut) &&
    !elliptical(left, right, top, bottom, cut) &&
    !flatDome(left, right, top, bottom, cut)
  );
}

// A strap can connect the box to hair. Look for a dark rectangle even when
// those pixels form one large component. Four table reads give a strip mean.
const STRIDE = WIDTH + 1;
const sums = new Int32Array(STRIDE * (HEIGHT + 1));
const contrast = new Float32Array(WIDTH);

function mean(x, y, w, h) {
  const a = y * STRIDE + x;
  const b = a + h * STRIDE;
  return (sums[b + w] - sums[b] - sums[a + w] + sums[a]) / (w * h);
}

// Compare four-pixel strips. Positive contrast enters the dark face on the
// left and negative contrast exits on the right. Keep only local peaks.
function verticalEdges(mid) {
  const left = [],
    right = [];
  for (let x = 16; x < WIDTH - 16; x++) {
    contrast[x] = mean(x - 4, mid - 10, 4, 20) - mean(x, mid - 10, 4, 20);
  }
  for (let x = 17; x < WIDTH - 17; x++) {
    const c = contrast[x];
    if (c > 12 && c >= contrast[x - 1] && c > contrast[x + 1]) left.push(x);
    if (c < -12 && c <= contrast[x - 1] && c < contrast[x + 1]) right.push(x);
  }
  return { left, right };
}

function supportedRectangle(pixels, x0, x1, mid, maxY, maxGray) {
  const w = x1 - x0,
    center = (x0 + x1) / 2;
  if (w < 22 || w > 62 || Math.abs(center - CENTER) > 38) return null;
  if (mean(x0, mid - 9, w, 18) > 68) return null;

  // The lid and base may be narrower than the full silhouette.
  const inset = Math.round(w * 0.14);
  const strip = (y) => mean(x0 + inset, y, w - 2 * inset, 4);
  let bottom = 0,
    lower = 0,
    top = 0,
    upper = 0;
  for (let y = mid + 9; y <= Math.min(HEIGHT - 5, mid + w); y++) {
    const edge = strip(y) - strip(y - 4);
    if (edge > lower) {
      bottom = y;
      lower = edge;
    }
  }
  if (lower < 14) return null;
  const last = Math.min(mid - 8, bottom - Math.ceil(w * 0.7));
  for (let y = Math.max(5, bottom - Math.floor(w * 1.65)); y <= last; y++) {
    const edge = strip(y - 4) - strip(y);
    if (edge > upper) {
      top = y;
      upper = edge;
    }
  }
  if (upper < 8) return null;
  const h = bottom - top,
    cy = (bottom + top) / 2;
  if (cy > maxY || Math.abs(cy - mid) > h * 0.34 || mean(x0, top, w, h) > maxGray) return null;
  const leftContrast = mean(x0 - 4, top, 4, h) - mean(x0, top, 4, h);
  const rightContrast = mean(x1, top, 4, h) - mean(x1 - 4, top, 4, h);
  if (Math.min(leftContrast, rightContrast) < 6) return null;

  // Cap each contribution so a single bright edge cannot dominate.
  const score = [leftContrast, rightContrast, lower, upper].reduce((s, v) => s + Math.min(50, v), 0);
  if (score < 78) return null;
  // Include an adjacent dark lid or base when a highlight split it off.
  const extra = Math.round(w * 0.35);
  const end = Math.min(HEIGHT - 5, bottom + extra);
  const start = Math.max(5, top - extra);
  while (top >= start + 4 && strip(top - 4) < 74) top -= 4;
  while (bottom <= end - 4 && strip(bottom) < 74) bottom += 4;
  if ((top + bottom) / 2 > maxY) return null;
  for (const x of [x0 - 4, x1 + 3]) {
    for (const y of [top - 4, bottom + 3]) {
      if (pixels[(y * WIDTH + x) * 4 + 3] < 220) return null;
    }
  }
  return { score, center, w, top, bottom };
}

function rectangle(pixels, limit, median) {
  for (let y = 0; y < HEIGHT; y++) {
    let row = 0;
    for (let x = 0; x < WIDTH; x++) {
      row += gray[y * WIDTH + x];
      const at = (y + 1) * STRIDE + x + 1;
      sums[at] = sums[at - STRIDE] + row;
    }
  }
  const maxY = Math.min(HEIGHT - 11, EYE_Y + limit * EYES);
  const maxGray = Math.max(36, Math.min(68, median * 0.78));
  const proposals = [];
  for (let mid = 16; mid <= maxY; mid += 6) {
    const { left, right } = verticalEdges(mid);
    for (const x0 of left) {
      for (const x1 of right) {
        const box = supportedRectangle(pixels, x0, x1, mid, maxY, maxGray);
        if (box) proposals.push(box);
      }
    }
  }
  if (!proposals.length) return null;
  const best = proposals.reduce((a, b) => (a.score > b.score ? a : b));
  const { score, center, w, top, bottom } = best;
  // Tiny rectangles in textured hair and head coverings can have four edges.
  // Require at least the area of a square half an eye separation across.
  if (w * (bottom - top) < (EYES / 2) ** 2) return null;
  // A bright corner on a cap can resemble a vertical edge. Check that
  // the entire box is also darker than a wider strip on each side.
  const x = center - w / 2;
  const h = bottom - top;
  const inside = mean(x, top, w, h);
  const outside = Math.min(mean(x - 8, top, 8, h), mean(x + w, top, 8, h));
  if (outside - inside < Math.max(8, inside * 0.25)) return null;
  // Curved silhouettes create strong gradients at the corners alone.
  // Require the sides to remain visible through the middle half.
  const inset = Math.floor(h / 4);
  const middle = (left) => mean(left, top + inset, 4, h - 2 * inset);
  if (middle(x - 4) - middle(x) < 6 || middle(x + w) - middle(x + w - 4) < 6) return null;
  // Adjacent scans often find the same box. Reject a distant runner-up.
  const cy = (top + bottom) / 2;
  const competing = proposals.some(
    (p) =>
      p.score >= score * 0.8 && Math.hypot(p.center - center, (p.top + p.bottom) / 2 - cy) > w * 0.48
  );
  if (competing) return null;
  return {
    box: {
      x: (center - CENTER) / EYES,
      y: (cy - EYE_Y) / EYES,
      width: w / EYES,
      height: (bottom - top) / EYES,
    },
  };
}

// V6 acquisition: a dark connected patch, or four supported edges when the
// background is too dark for a threshold mask. This is only a proposal.
export function proposeBox(pixels, limit) {
  const median = brightness(pixels);
  // A dark background can hide the box in a threshold mask. In that case
  // require four supported edges instead of accepting a connected component.
  if (median < 32) return rectangle(pixels, limit, median) ?? { state: 'uncertain' };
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
  return rectangle(pixels, limit, median) ?? { state: suspicious ? 'uncertain' : 'nobox' };
}

export function findBox(pixels, limit) {
  const median = brightness(pixels);
  const strict = Math.min(54, Math.round(median * 0.45));
  const relaxed = Math.min(76, Math.round(median * 0.53));
  if (median < 32)
    return acceptedBox(rectangle(pixels, limit, median), relaxed) ?? { state: 'uncertain' };
  let box = null,
    suspicious = false,
    blocked = false;
  for (const threshold of [strict, relaxed]) {
    for (let i = 0; i < SIZE; i++) dark[i] = pixels[4 * i + 3] > 220 && gray[i] <= threshold;
    for (let i = 0; i < SIZE; i++) {
      if (!dark[i]) continue;
      const patch = component(i);
      if (patch.count < 40) continue;
      suspicious = true;
      const next = verifiedCandidate(patch, pixels, limit, threshold);
      if (!next) continue;
      // A V6-valid patch that fails the shape check is still a competing object.
      if (next.rejected) {
        blocked = true;
        continue;
      }
      if (box && Math.hypot(box.x - next.x, box.y - next.y) > 0.08)
        return { state: 'uncertain' };
      box ??= next;
    }
  }
  if (blocked) return { state: 'uncertain' };
  if (box) return { box, verified: true };
  const fallback = acceptedBox(rectangle(pixels, limit, median), relaxed);
  if (fallback) return { box: fallback.box, verified: true };
  return { state: suspicious ? 'uncertain' : 'nobox' };
}

export function decision(history, result, now) {
  if (!result.box || result.verified === false) {
    history.length = 0;
    return result.state ?? 'uncertain';
  }
  const { x, y, width, height } = result.box;
  const last = history.at(-1);
  // A large size change is a new object even when the center stays put.
  const resized =
    last &&
    last.width > 0 &&
    width > 0 &&
    (Math.abs(width - last.width) / last.width > 0.45 ||
      Math.abs(height - last.height) / last.height > 0.45);
  if (last && (now - last.time > 500 || Math.hypot(x - last.x, y - last.y) > 0.12 || resized))
    history.length = 0;
  const previous = history.at(-1);
  const sample = { x, y, width, height, time: now };
  history.push(sample);
  if (history.length > 3) history.shift();
  if (history.length < 3) return 'uncertain';
  sample.aligned = previous?.aligned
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
    const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
    const proposal = proposeBox(pixels, limit);
    const result = findBox(pixels, limit);
    const shown = result.box ?? proposal.box;
    if (shown) {
      const { x, y, width, height } = shown;
      tracking.box = { x: x * d, y: y * d, width: width * d, height: height * d };
    }
    let state = decision(history, result, now);
    const guided = state === 'left' || state === 'right' || state === 'aligned';
    tracking.provisional = Boolean(tracking.box) && !guided;
    tracking.verified = Boolean(result.verified) && guided;
    if (tracking.box && !guided) state = result.box ? 'checking' : 'unidentified';
    else if (!tracking.box && state === 'uncertain')
      state = proposal.box || result.state === 'uncertain' ? 'unidentified' : 'checking';
    else if (!tracking.box && state === 'nobox') state = 'checking';
    return { tracking, state };
  };
}
