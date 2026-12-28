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

const DEG = Math.PI / 180;
const SCAN_YAW = 22 * DEG;
const FRONT_YAW = 9 * DEG;
const MIN_YAW_SIDE = 8 * DEG;
const MIN_SAMPLES = 8;
const SCAN_WINDOW_MS = 10000;
const MAX_TRACKS = 5;
const MATCH_GATE = 0.22;
const PRIOR_H = 0.46;
const H_MIN = 0.34;
const H_MAX = 0.82;
const MAX_RESIDUAL = 0.045;
const MIN_SHAPE = 0.74;
const MIN_MARGIN = 0.08;
const JUMP_YAW = 18 * DEG;
const FRESH_GATE = 0.12;
const SIZE_TOL = 0.28;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function finitePoint(face, index, width, height) {
  const p = face?.[index];
  if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
  return {
    x: p.x * width,
    y: p.y * height,
    z: Number.isFinite(p.z) ? p.z * width : null,
  };
}

export function eyeFrame(face, width, height, options = {}) {
  function point(index) {
    return finitePoint(face, index, width, height);
  }
  function middle(a, b) {
    return a && b && { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: a.z != null && b.z != null ? (a.z + b.z) / 2 : null };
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
  const maxNose = options.maxNose ?? 0.35;
  // Strong yaw moves the projected midpoint away from the head's midline.
  const nose = point(1);
  const noseOffset = nose ? ((nose.x - m.x) * u.x + (nose.y - m.y) * u.y) / d : 0;
  if (nose && Math.abs(noseOffset) > maxNose) return null;
  const forehead = point(10);
  const foreheadY = forehead ? ((forehead.x - m.x) * v.x + (forehead.y - m.y) * v.y) / d : -0.85;
  return {
    m,
    u,
    v,
    d,
    a,
    b,
    nose,
    noseOffset,
    forehead,
    top: d * Math.max(-1.29, Math.min(-0.92, foreheadY - 0.31)),
    limit: Math.min(-0.65, foreheadY + 0.14),
  };
}

function matrixYaw(matrix) {
  const data = matrix?.data;
  if (!data || data.length < 16) return null;
  // Column-major 4x4. Yaw from the rotated forward axis.
  const r00 = data[0],
    r20 = data[2],
    r22 = data[10];
  if (![r00, r20, r22].every(Number.isFinite)) return null;
  return Math.atan2(-r20, Math.hypot(r00, r22) || 1e-6);
}

export function estimatePose(face, width, height, matrix) {
  const frame = eyeFrame(face, width, height, { maxNose: 0.62 });
  if (!frame) return null;
  const { a, b, nose, m, u, d, forehead } = frame;
  let yaw = null;
  let pitch = 0;
  // MediaPipe z is smaller (more negative) when closer to the camera.
  // Sign yaw so a protruding box obeys x ≈ u + h tan(yaw) and matches noseOffset.
  if (a.z != null && b.z != null) {
    yaw = Math.atan2(b.z - a.z, Math.hypot(b.x - a.x, b.y - a.y) || 1e-6);
  } else if (matrix) {
    const fromMatrix = matrixYaw(matrix);
    if (fromMatrix != null) yaw = fromMatrix;
  }
  if (yaw == null) {
    yaw = Math.atan2(frame.noseOffset, 0.48);
  }
  if (forehead?.z != null && nose?.z != null) {
    // Closer landmarks have smaller z, so a nearer nose is forehead.z - nose.z.
    pitch = Math.atan2(forehead.z - nose.z, Math.hypot(nose.x - forehead.x, nose.y - forehead.y) || d);
  } else if (nose) {
    const noseV = ((nose.x - m.x) * frame.v.x + (nose.y - m.y) * frame.v.y) / d;
    pitch = Math.atan2(noseV - 0.55, 0.7);
  }
  const front =
    Math.abs(yaw) <= FRONT_YAW &&
    (!nose || Math.abs(frame.noseOffset) <= 0.35) &&
    Math.abs(yaw) <= SCAN_YAW;
  return { ...frame, yaw, pitch, front, width, height };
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

function cornerOccupancy(left, right, top, bottom, cut) {
  const width = right - left + 1,
    height = bottom - top + 1;
  const cornerW = Math.max(2, Math.round(width * 0.22));
  const cornerH = Math.max(2, Math.round(height * 0.22));
  let filled = 0;
  for (const [x0, y0] of [
    [left, top],
    [right - cornerW + 1, top],
    [left, bottom - cornerH + 1],
    [right - cornerW + 1, bottom - cornerH + 1],
  ]) {
    let darkCount = 0,
      total = 0;
    for (let y = y0; y < y0 + cornerH; y++) {
      for (let x = x0; x < x0 + cornerW; x++) {
        if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) continue;
        total++;
        if (gray[y * WIDTH + x] <= cut) darkCount++;
      }
    }
    if (total && darkCount / total >= 0.45) filled++;
  }
  return filled / 4;
}

function rowSpan(left, right, y, cut) {
  let first = -1,
    last = -1;
  for (let x = left; x <= right; x++) {
    if (gray[y * WIDTH + x] > cut) continue;
    if (first < 0) first = x;
    last = x;
  }
  return first < 0 ? 0 : last - first + 1;
}

function shapeTerms(left, right, top, bottom, cut) {
  const width = right - left + 1,
    height = bottom - top + 1;
  const y1 = top + Math.round(height * 0.25);
  const y2 = top + Math.round(height * 0.5);
  const y3 = top + Math.round(height * 0.75);
  const wTop = rowSpan(left, right, Math.min(bottom, top + 1), cut) || 1;
  const wQ1 = rowSpan(left, right, y1, cut) || 1;
  const wMid = rowSpan(left, right, y2, cut) || 1;
  const wQ3 = rowSpan(left, right, y3, cut) || 1;
  const wBot = rowSpan(left, right, Math.max(top, bottom - 1), cut) || 1;
  const oval = clamp(1 - Math.min(wQ1, wQ3) / wMid, 0, 1);
  const dome = clamp((wBot - wTop) / Math.max(wBot, 1) - 0.18, 0, 1);
  let sideVar = 0,
    sideN = 0;
  let prevL = null,
    prevR = null;
  for (let y = top; y <= bottom; y++) {
    let first = -1,
      last = -1;
    for (let x = left; x <= right; x++) {
      if (gray[y * WIDTH + x] > cut) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first < 0) continue;
    if (prevL != null) {
      sideVar += Math.abs(first - prevL) + Math.abs(last - prevR);
      sideN++;
    }
    prevL = first;
    prevR = last;
  }
  const straight = sideN ? clamp(1 - sideVar / sideN / 3.2, 0, 1) : 0;
  const corners = cornerOccupancy(left, right, top, bottom, cut);
  return { corners, oval, dome, straight, wTop, wMid, wBot };
}

function sideContrast(left, right, top, bottom, mean) {
  let before = 0,
    after = 0,
    rows = 0;
  for (let row = top; row <= bottom; row++) {
    if (left < 2 || right >= WIDTH - 2) continue;
    before += gray[row * WIDTH + left - 2];
    after += gray[row * WIDTH + right + 2];
    rows++;
  }
  if (!rows) return 0;
  return Math.min(before, after) / rows - mean;
}

function scoreCandidate(bounds, origin, limit, cut) {
  const { left, right, top, bottom, count, mean } = bounds;
  const width = right - left + 1,
    height = bottom - top + 1;
  const x = ((left + right + 1) / 2 - CENTER) / EYES;
  const y = ((top + bottom + 1) / 2 - EYE_Y) / EYES;
  if (Math.abs(x) > 0.8 || y > limit + 0.08 || y < -2.45) return null;
  if (width < 10 || height < 10 || width > 70 || height > 78) return null;
  const aspect = width / height;
  if (aspect < 0.42 || aspect > 2.15) return null;
  const fill = count / (width * height);
  if (fill < 0.38) return null;
  if (left < 1 || right >= WIDTH - 1 || top < 1 || bottom >= HEIGHT - 1) return null;

  const contrast = sideContrast(left, right, top, bottom, mean);
  const shape = shapeTerms(left, right, top, bottom, cut);
  const fillScore = clamp((fill - 0.4) / 0.45, 0, 1);
  const contrastScore = clamp(contrast / 28, 0, 1);
  const cornerScore = shape.corners;
  const ovalScore = 1 - shape.oval;
  const domeScore = 1 - shape.dome;
  const straightScore = shape.straight;
  const sizeScore = clamp(1 - Math.abs(width / EYES - 0.48) / 0.55, 0, 1);
  const score =
    0.16 * fillScore +
    0.16 * contrastScore +
    0.2 * cornerScore +
    0.14 * ovalScore +
    0.12 * domeScore +
    0.14 * straightScore +
    0.08 * sizeScore;
  return {
    x,
    y,
    width: width / EYES,
    height: height / EYES,
    score,
    shape: {
      fill,
      corners: shape.corners,
      oval: shape.oval,
      dome: shape.dome,
      straight: shape.straight,
      contrast,
    },
    origin,
    left,
    right,
    top,
    bottom,
  };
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

function buildSums() {
  for (let y = 0; y < HEIGHT; y++) {
    let row = 0;
    for (let x = 0; x < WIDTH; x++) {
      row += gray[y * WIDTH + x];
      const at = (y + 1) * STRIDE + x + 1;
      sums[at] = sums[at - STRIDE] + row;
    }
  }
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
    if (c > 10 && c >= contrast[x - 1] && c > contrast[x + 1]) left.push(x);
    if (c < -10 && c <= contrast[x - 1] && c < contrast[x + 1]) right.push(x);
  }
  return { left, right };
}

function supportedRectangle(pixels, x0, x1, mid, maxY, maxGray) {
  const w = x1 - x0,
    center = (x0 + x1) / 2;
  if (w < 18 || w > 64 || Math.abs(center - CENTER) > 42) return null;
  if (mean(x0, mid - 9, w, 18) > 78) return null;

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
  if (lower < 10) return null;
  const last = Math.min(mid - 8, bottom - Math.ceil(w * 0.62));
  for (let y = Math.max(5, bottom - Math.floor(w * 1.7)); y <= last; y++) {
    const edge = strip(y - 4) - strip(y);
    if (edge > upper) {
      top = y;
      upper = edge;
    }
  }
  if (upper < 6) return null;
  const h = bottom - top,
    cy = (bottom + top) / 2;
  if (cy > maxY || Math.abs(cy - mid) > h * 0.4 || mean(x0, top, w, h) > maxGray) return null;
  const leftContrast = mean(x0 - 4, top, 4, h) - mean(x0, top, 4, h);
  const rightContrast = mean(x1, top, 4, h) - mean(x1 - 4, top, 4, h);
  if (Math.min(leftContrast, rightContrast) < 4) return null;

  const score = [leftContrast, rightContrast, lower, upper].reduce((s, v) => s + Math.min(50, v), 0);
  if (score < 52) return null;
  const extra = Math.round(w * 0.35);
  const end = Math.min(HEIGHT - 5, bottom + extra);
  const start = Math.max(5, top - extra);
  while (top >= start + 4 && strip(top - 4) < 74) top -= 4;
  while (bottom <= end - 4 && strip(bottom) < 74) bottom += 4;
  if ((top + bottom) / 2 > maxY) return null;
  for (const x of [x0 - 4, x1 + 3]) {
    for (const y of [top - 4, bottom + 3]) {
      if (y < 0 || y >= HEIGHT || x < 0 || x >= WIDTH) return null;
      if (pixels[(y * WIDTH + x) * 4 + 3] < 220) return null;
    }
  }
  return { score, center, w, top, bottom, left: x0, right: x1 };
}

function rectangleCandidates(pixels, limit, median) {
  buildSums();
  const maxY = Math.min(HEIGHT - 11, EYE_Y + limit * EYES);
  const maxGray = Math.max(36, Math.min(72, median * 0.82));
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
  const cut = Math.min(76, Math.round(Math.max(median, 32) * 0.55));
  return proposals
    .map((box) => {
      const left = Math.round(box.center - box.w / 2);
      const right = left + box.w - 1;
      const top = box.top;
      const bottom = box.bottom;
      let count = 0,
        total = 0;
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) continue;
          count++;
          total += gray[y * WIDTH + x];
        }
      }
      return scoreCandidate(
        { left, right, top, bottom, count: Math.max(count, 1), mean: total / Math.max(count, 1) },
        'edge',
        limit,
        cut
      );
    })
    .filter(Boolean);
}

function mergeCandidates(list) {
  const ranked = list.slice().sort((a, b) => b.score - a.score);
  const kept = [];
  for (const candidate of ranked) {
    const overlap = kept.find((other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) < 0.07);
    if (overlap) {
      if (candidate.score > overlap.score) Object.assign(overlap, candidate);
      continue;
    }
    kept.push({ ...candidate });
    if (kept.length >= MAX_TRACKS) break;
  }
  return kept;
}

export function proposeCandidates(pixels, limit) {
  const median = brightness(pixels);
  const found = [];
  let suspicious = false;
  if (median >= 32) {
    const strict = Math.min(54, Math.round(median * 0.45));
    const relaxed = Math.min(76, Math.round(median * 0.53));
    for (const threshold of [strict, relaxed]) {
      for (let i = 0; i < SIZE; i++) dark[i] = pixels[4 * i + 3] > 220 && gray[i] <= threshold;
      for (let i = 0; i < SIZE; i++) {
        if (!dark[i]) continue;
        const patch = component(i);
        if (patch.count < 36) continue;
        suspicious = true;
        const scored = scoreCandidate(patch, 'component', limit, threshold);
        if (scored) found.push(scored);
      }
    }
  }
  found.push(...rectangleCandidates(pixels, limit, median));
  const candidates = mergeCandidates(found);
  return { median, candidates, suspicious: suspicious || candidates.length > 0 };
}

export function findBox(pixels, limit) {
  const { candidates, suspicious } = proposeCandidates(pixels, limit);
  if (!candidates.length) return { state: suspicious ? 'uncertain' : 'nobox', candidates };
  const box = candidates[0];
  return {
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
    candidates,
  };
}

export function fitRigid(samples) {
  if (!samples.length) return { u: 0, v: 0, h: 0, residual: Infinity, yawMin: 0, yawMax: 0, yawSpan: 0 };
  let n = 0,
    sumX = 0,
    sumY = 0,
    sumTx = 0,
    sumTy = 0,
    sumTxx = 0,
    sumTyy = 0,
    sumXtx = 0,
    sumYty = 0;
  let yawMin = Infinity,
    yawMax = -Infinity;
  for (const sample of samples) {
    const tx = Math.tan(sample.yaw);
    const ty = Math.tan(sample.pitch || 0);
    sumX += sample.x;
    sumY += sample.y;
    sumTx += tx;
    sumTy += ty;
    sumTxx += tx * tx;
    sumTyy += ty * ty;
    sumXtx += sample.x * tx;
    sumYty += sample.y * ty;
    yawMin = Math.min(yawMin, sample.yaw);
    yawMax = Math.max(yawMax, sample.yaw);
    n++;
  }
  const denX = n * sumTxx - sumTx * sumTx;
  const denY = n * sumTyy - sumTy * sumTy;
  const hx = Math.abs(denX) < 1e-9 ? 0 : (n * sumXtx - sumX * sumTx) / denX;
  const hy = Math.abs(denY) < 1e-9 ? 0 : (n * sumYty - sumY * sumTy) / denY;
  const u = (sumX - hx * sumTx) / n;
  const v = (sumY - hy * sumTy) / n;
  // Prefer the lateral protrusion estimate; pitch is usually small in this flow.
  const h = hx;
  let rss = 0;
  for (const sample of samples) {
    const ex = sample.x - (u + h * Math.tan(sample.yaw));
    const ey = sample.y - (v + hy * Math.tan(sample.pitch || 0));
    rss += ex * ex + 0.25 * ey * ey;
  }
  return {
    u,
    v,
    h,
    hy,
    residual: Math.sqrt(rss / n),
    yawMin,
    yawMax,
    yawSpan: yawMax - yawMin,
    samples: n,
  };
}

function emptyDebug(reason) {
  return {
    phase: 'scan',
    reject: reason,
    yaw: 0,
    yawMin: 0,
    yawMax: 0,
    yawSpan: 0,
    candidates: [],
    tracks: [],
    lock: null,
  };
}

export function createScan() {
  return {
    phase: 'scan',
    started: null,
    lastTime: 0,
    lastPose: null,
    yawMin: 0,
    yawMax: 0,
    tracks: [],
    lock: null,
    nextId: 1,
    debug: emptyDebug('init'),
  };
}

function resetScan(scan, reason) {
  const next = createScan();
  Object.assign(scan, next);
  scan.debug = emptyDebug(reason);
}

function predictX(track, yaw) {
  const h = track.fit && track.samples.length >= 3 && Number.isFinite(track.fit.h) ? track.fit.h : PRIOR_H;
  const lastYaw = track.last.yaw || 0;
  return track.last.x + h * (Math.tan(yaw) - Math.tan(lastYaw));
}

function associate(scan, candidates, pose, now) {
  const used = new Set();
  for (const track of scan.tracks) {
    const px = predictX(track, pose.yaw);
    const py = track.fit ? track.fit.v : track.last.y;
    let best = -1,
      bestDist = MATCH_GATE;
    candidates.forEach((candidate, index) => {
      if (used.has(index)) return;
      const predicted = Math.hypot(candidate.x - px, candidate.y - py);
      const raw = Math.hypot(candidate.x - track.last.x, candidate.y - track.last.y);
      const dist = Math.min(predicted, raw);
      if (dist < bestDist) {
        best = index;
        bestDist = dist;
      }
    });
    if (best >= 0) {
      used.add(best);
      const candidate = candidates[best];
      track.last = { ...candidate, time: now, yaw: pose.yaw, pitch: pose.pitch };
      track.samples.push({
        x: candidate.x,
        y: candidate.y,
        yaw: pose.yaw,
        pitch: pose.pitch,
        score: candidate.score,
        time: now,
      });
      if (track.samples.length > 36) track.samples.shift();
      track.misses = 0;
      track.fit = fitRigid(track.samples);
      track.shape = candidate.score;
    } else {
      track.misses = (track.misses || 0) + 1;
    }
  }
  scan.tracks = scan.tracks.filter((track) => track.misses < 4);
  candidates.forEach((candidate, index) => {
    if (used.has(index) || scan.tracks.length >= MAX_TRACKS) return;
    scan.tracks.push({
      id: scan.nextId++,
      last: { ...candidate, time: now, yaw: pose.yaw, pitch: pose.pitch },
      samples: [
        {
          x: candidate.x,
          y: candidate.y,
          yaw: pose.yaw,
          pitch: pose.pitch,
          score: candidate.score,
          time: now,
        },
      ],
      misses: 0,
      fit: fitRigid([{ x: candidate.x, y: candidate.y, yaw: pose.yaw, pitch: pose.pitch }]),
      shape: candidate.score,
    });
  });
}

function trackDiagnostics(track, runnerUp) {
  const fit = track.fit || fitRigid(track.samples);
  const shape = track.shape ?? 0;
  const bothSides = fit.yawMin <= -MIN_YAW_SIDE && fit.yawMax >= MIN_YAW_SIDE;
  let reject = null;
  if (fit.samples < MIN_SAMPLES) reject = 'samples';
  else if (!bothSides) reject = 'yaw-span';
  else if (fit.residual > MAX_RESIDUAL) reject = 'residual';
  else if (fit.h < H_MIN) reject = 'flat';
  else if (fit.h > H_MAX) reject = 'protrusion';
  else if (shape < MIN_SHAPE) reject = 'shape';
  const quality =
    (bothSides ? 0.25 : 0) +
    clamp(1 - fit.residual / MAX_RESIDUAL, 0, 1) * 0.25 +
    clamp((fit.h - 0.2) / 0.4, 0, 1) * 0.2 +
    shape * 0.3;
  const margin = runnerUp == null ? quality : quality - runnerUp;
  if (!reject && runnerUp != null && margin < MIN_MARGIN) reject = 'margin';
  return {
    id: track.id,
    x: track.last.x,
    y: track.last.y,
    u: fit.u,
    v: fit.v,
    h: fit.h,
    hy: fit.hy,
    residual: fit.residual,
    yawMin: fit.yawMin,
    yawMax: fit.yawMax,
    yawSpan: fit.yawSpan,
    samples: fit.samples,
    shape,
    margin,
    quality,
    reject,
  };
}

function chooseLock(scan) {
  const diagnostics = scan.tracks.map((track) => trackDiagnostics(track, null));
  diagnostics.sort((a, b) => b.quality - a.quality);
  const ranked = diagnostics.map((item, index) => {
    const runner = diagnostics[index + 1]?.quality ?? diagnostics[index - 1]?.quality ?? null;
    const track = scan.tracks.find((entry) => entry.id === item.id);
    return trackDiagnostics(track, runner);
  });
  ranked.sort((a, b) => b.quality - a.quality);
  const best = ranked[0];
  const lockable = ranked.find((item) => !item.reject);
  return { ranked, best, lockable };
}

function sizeClose(candidate, lock) {
  if (!lock.width || !lock.height) return true;
  return (
    Math.abs(candidate.width - lock.width) / lock.width <= SIZE_TOL &&
    Math.abs(candidate.height - lock.height) / lock.height <= SIZE_TOL
  );
}

function freshMatch(candidates, lock, pose) {
  const lastYaw = lock.yaw ?? 0;
  const px =
    lock.x != null
      ? lock.x + lock.h * (Math.tan(pose.yaw) - Math.tan(lastYaw))
      : lock.u + lock.h * Math.tan(pose.yaw);
  const py = lock.y ?? lock.v + (lock.hy || 0) * Math.tan(pose.pitch || 0);
  let best = null,
    bestDist = FRESH_GATE;
  for (const candidate of candidates) {
    if (candidate.score < MIN_SHAPE || !sizeClose(candidate, lock)) continue;
    const dist = Math.hypot(candidate.x - px, candidate.y - py);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  if (!best) return null;
  const rival = candidates.find(
    (candidate) =>
      candidate !== best &&
      candidate.score >= MIN_SHAPE &&
      Math.hypot(candidate.x - best.x, candidate.y - best.y) > 0.08 &&
      Math.hypot(candidate.x - px, candidate.y - py) < 0.28
  );
  return rival ? null : best;
}

function rememberLock(lock, candidate, pose) {
  lock.x = candidate.x;
  lock.y = candidate.y;
  lock.yaw = pose.yaw;
  lock.pitch = pose.pitch;
  lock.width = candidate.width;
  lock.height = candidate.height;
  lock.score = candidate.score;
  lock.box = candidate;
}

export function updateScan(scan, { pose, candidates, now, missingFace = false, stalled = false }) {
  if (stalled) {
    resetScan(scan, 'stalled');
    return { state: 'stalled', box: null, debug: scan.debug };
  }
  if (missingFace || !pose) {
    resetScan(scan, 'face');
    return { state: 'face', box: null, debug: scan.debug };
  }
  if (scan.lastTime && now - scan.lastTime > 500) resetScan(scan, 'gap');
  if (scan.lastPose && Math.abs(pose.yaw - scan.lastPose.yaw) > JUMP_YAW) {
    resetScan(scan, 'pose-jump');
  }
  scan.lastTime = now;
  scan.lastPose = { yaw: pose.yaw, pitch: pose.pitch, d: pose.d };
  if (scan.started == null) scan.started = now;
  scan.yawMin = Math.min(scan.yawMin, pose.yaw);
  scan.yawMax = Math.max(scan.yawMax, pose.yaw);

  associate(scan, candidates, pose, now);
  const { ranked, lockable } = chooseLock(scan);

  if (scan.phase === 'locked' && scan.lock) {
    const fresh = freshMatch(candidates, scan.lock, pose);
    const competitor = candidates.find(
      (candidate) =>
        fresh &&
        candidate !== fresh &&
        candidate.score >= fresh.score * 0.92 &&
        Math.hypot(candidate.x - fresh.x, candidate.y - fresh.y) > 0.1
    );
    if (!fresh || competitor) {
      resetScan(scan, competitor ? 'competitor' : 'lost');
      scan.debug = {
        ...emptyDebug(competitor ? 'competitor' : 'lost'),
        yaw: pose.yaw,
        candidates: summarizeCandidates(candidates),
        tracks: ranked,
      };
      return { state: 'scan', box: null, debug: scan.debug };
    }
    rememberLock(scan.lock, fresh, pose);
    scan.debug = {
      phase: pose.front ? 'locked' : 'front',
      reject: null,
      yaw: pose.yaw,
      yawMin: scan.yawMin,
      yawMax: scan.yawMax,
      yawSpan: scan.yawMax - scan.yawMin,
      candidates: summarizeCandidates(candidates),
      tracks: ranked,
      lock: { ...scan.lock, shape: fresh.score },
    };
    if (!pose.front) return { state: 'front', box: fresh, debug: scan.debug };
    return { state: 'locked', box: fresh, debug: scan.debug };
  }

  if (lockable) {
    scan.phase = 'locked';
    scan.lock = {
      id: lockable.id,
      u: lockable.u,
      v: lockable.v,
      h: lockable.h,
      hy: lockable.hy,
      residual: lockable.residual,
      yawSpan: lockable.yawSpan,
      shape: lockable.shape,
      margin: lockable.margin,
    };
    const fresh = freshMatch(candidates, scan.lock, pose);
    scan.debug = {
      phase: pose.front ? 'locked' : 'front',
      reject: null,
      yaw: pose.yaw,
      yawMin: scan.yawMin,
      yawMax: scan.yawMax,
      yawSpan: scan.yawMax - scan.yawMin,
      candidates: summarizeCandidates(candidates),
      tracks: ranked,
      lock: scan.lock,
    };
    if (!fresh) {
      scan.phase = 'scan';
      scan.lock = null;
      scan.debug.phase = 'scan';
      scan.debug.reject = 'lost';
      scan.debug.lock = null;
      return { state: 'scan', box: null, debug: scan.debug };
    }
    rememberLock(scan.lock, fresh, pose);
    if (!pose.front) return { state: 'front', box: fresh, debug: scan.debug };
    return { state: 'locked', box: fresh, debug: scan.debug };
  }

  if (now - scan.started >= SCAN_WINDOW_MS) {
    scan.phase = 'unidentified';
    scan.debug = {
      phase: 'unidentified',
      reject: ranked[0]?.reject || (candidates.length ? 'ambiguous' : 'nobox'),
      yaw: pose.yaw,
      yawMin: scan.yawMin,
      yawMax: scan.yawMax,
      yawSpan: scan.yawMax - scan.yawMin,
      candidates: summarizeCandidates(candidates),
      tracks: ranked,
      lock: null,
    };
    return { state: 'unidentified', box: null, debug: scan.debug };
  }

  scan.phase = 'scan';
  scan.debug = {
    phase: 'scan',
    reject: ranked[0]?.reject || (candidates.length ? 'acquiring' : 'nobox'),
    yaw: pose.yaw,
    yawMin: scan.yawMin,
    yawMax: scan.yawMax,
    yawSpan: scan.yawMax - scan.yawMin,
    candidates: summarizeCandidates(candidates),
    tracks: ranked,
    lock: null,
  };
  return { state: 'scan', box: null, debug: scan.debug };
}

function summarizeCandidates(candidates) {
  return candidates.map((candidate) => ({
    x: candidate.x,
    y: candidate.y,
    width: candidate.width,
    height: candidate.height,
    score: candidate.score,
    shape: candidate.shape,
    origin: candidate.origin,
  }));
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

function sessionOf(history) {
  if (!history.session) history.session = createScan();
  return history.session;
}

export function createDetector() {
  const crop = document.createElement('canvas');
  crop.width = WIDTH;
  crop.height = HEIGHT;
  const ctx = crop.getContext('2d', { willReadFrequently: true });
  function detect(video, face, history, now, extras = {}) {
    const pose = estimatePose(face, video.videoWidth, video.videoHeight, extras.matrix);
    const scan = sessionOf(history);
    if (!pose) {
      const update = updateScan(scan, { missingFace: true, now, candidates: [] });
      detect.debug = update.debug;
      history.length = 0;
      return { state: update.state, debug: update.debug };
    }
    const { m, u, v, d, limit } = pose;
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
    const proposed = proposeCandidates(ctx.getImageData(0, 0, WIDTH, HEIGHT).data, limit);
    const update = updateScan(scan, { pose, candidates: proposed.candidates, now });
    detect.debug = update.debug;
    const tracking = {
      m,
      u,
      v,
      d,
      top: pose.top,
      limit,
      yaw: pose.yaw,
      pitch: pose.pitch,
    };
    if (update.box && (update.state === 'locked' || update.state === 'front')) {
      const lock = scan.lock;
      const correctedX = update.box.x - (lock?.h || 0) * Math.tan(pose.yaw);
      tracking.box = {
        x: update.box.x * d,
        y: update.box.y * d,
        width: update.box.width * d,
        height: update.box.height * d,
      };
      tracking.centerX = correctedX;
      if (update.state === 'locked') {
        const state = decision(history, { box: { x: correctedX, y: update.box.y } }, now);
        return { tracking, state, debug: update.debug };
      }
      history.length = 0;
      return { tracking, state: 'front', debug: update.debug };
    }
    history.length = 0;
    return { tracking, state: update.state, debug: update.debug };
  }
  detect.reset = (history) => {
    if (history) history.session = createScan();
    detect.debug = emptyDebug('reset');
  };
  detect.debug = emptyDebug('init');
  return detect;
}
