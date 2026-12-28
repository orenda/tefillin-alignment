import { createScan, updateScan, proposeCandidates } from '../detector.js';

const DEG = Math.PI / 180;

function poseAt(yaw) {
  return { yaw, pitch: 0, front: Math.abs(yaw) <= 9 * DEG, d: 64 };
}

function candidateAt({ u = 0, h = 0.48, yaw = 0, score = 0.9 } = {}) {
  return {
    x: u + h * Math.tan(yaw),
    y: -1.3,
    width: 0.4,
    height: 0.4,
    score,
    shape: {},
    origin: 'sweep',
  };
}

function sweepCase(name, options) {
  const scan = createScan();
  const {
    h = 0.48,
    score = 0.9,
    noise = 0,
    yawScale = 1,
    drop = 0,
    pitch = 0,
    span = 12,
    both = true,
    translate = 0,
    handheld = false,
    screen = false,
    second = null,
  } = options;
  let t = 0;
  let locked = false;
  let falseGuide = 0;
  const degrees = [];
  const max = span;
  if (max === 0) degrees.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  else if (both) {
    for (let d = -max; d <= max; d += 3) degrees.push(d);
    if (!degrees.includes(max)) degrees.push(max);
    if (!degrees.includes(-max)) degrees.unshift(-max);
  } else for (let d = 0; d <= max; d += 3) degrees.push(d);
  degrees.push(0, 0, 0);
  degrees.forEach((deg, index) => {
    if (drop && index % drop === 0) {
      t += 100;
      return;
    }
    const yaw = deg * DEG;
    const observed = yaw * yawScale;
    let candidates;
    if (handheld) {
      candidates = [candidateAt({ u: 0.18 * Math.sin(index), h: 0, yaw: 0, score })];
    } else if (screen) {
      candidates = [{ ...candidateAt({ h: 0, yaw: 0, score }), x: -0.8 * yaw }];
    } else {
      const jitter = noise ? Math.sin(index * 9.1) * noise : 0;
      candidates = [candidateAt({ u: translate * index + jitter, h, yaw, score })];
      if (pitch) candidates[0].y = -1.3 + h * Math.tan(pitch);
      if (second) candidates.push(candidateAt({ u: second.u, h: second.h, yaw, score: second.score }));
    }
    const result = updateScan(scan, {
      pose: { ...poseAt(observed), pitch },
      candidates,
      now: t,
    });
    if (result.state === 'locked' || result.state === 'front') locked = true;
    if (['left', 'right', 'aligned'].includes(result.state)) falseGuide++;
    t += 100;
  });
  const track = scan.debug.tracks?.[0];
  return {
    name,
    locked,
    falseGuide,
    h: track ? Number(track.h.toFixed(3)) : null,
    residual: track ? Number(track.residual.toFixed(4)) : null,
    reject: scan.debug.reject,
    state: scan.phase,
  };
}

const positives = [
  ['cube 3.0cm', { h: 0.48 }],
  ['cube 3.5cm', { h: 0.56 }],
  ['wide-base', { h: 0.5, score: 0.95 }],
  ['corner glare score', { h: 0.48, score: 0.82 }],
  ['taper', { h: 0.47, score: 0.9 }],
  ['yaw ±8', { h: 0.48, span: 8 }],
  ['yaw ±15', { h: 0.48, span: 15 }],
  ['noise 0.012', { h: 0.48, noise: 0.012 }],
  ['drop every 3rd', { h: 0.48, drop: 3 }],
  ['yaw scale 0.85', { h: 0.48, yawScale: 0.85 }],
  ['yaw scale 1.2', { h: 0.48, yawScale: 1.2 }],
  ['two depths', { h: 0.5, second: { u: 0.28, h: 0.04, score: 0.7 } }],
  ['pitch 8deg', { h: 0.48, pitch: 8 * DEG }],
];

const negatives = [
  ['flat square', { h: 0.02, score: 0.95 }],
  ['flat dome', { h: 0.03, score: 0.68 }],
  ['small oval', { h: 0.05, score: 0.59 }],
  ['hair blob', { h: 0.04, score: 0.61 }],
  ['hair 1cm', { h: 0.16, score: 0.6 }],
  ['hair 2cm blob', { h: 0.32, score: 0.62 }],
  ['static no turn', { h: 0.48, span: 0, both: false }],
  ['one-sided turn', { h: 0.48, both: false, span: 15 }],
  ['translate no yaw', { h: 0, translate: 0.01, span: 0, both: false }],
  ['handheld', { handheld: true }],
  ['screen patch', { screen: true }],
  ['low shape cube-depth', { h: 0.48, score: 0.6 }],
];

function print(title, rows) {
  console.log(`\n${title}`);
  console.log('name | locked | falseGuide | h | residual | reject');
  for (const row of rows) {
    console.log(
      `${row.name} | ${row.locked} | ${row.falseGuide} | ${row.h} | ${row.residual} | ${row.reject}`
    );
  }
}

const pos = positives.map(([name, options]) => sweepCase(name, options));
const neg = negatives.map(([name, options]) => sweepCase(name, options));
print('POSITIVES', pos);
print('NEGATIVES', neg);
const missed = pos.filter((row) => !row.locked).map((row) => row.name);
const falseLock = neg.filter((row) => row.locked).map((row) => row.name);
const guided = [...pos, ...neg].filter((row) => row.falseGuide).map((row) => row.name);
console.log('\nmissed positives', missed.length, missed);
console.log('false locks', falseLock.length, falseLock);
console.log('false guidance', guided.length, guided);

function scene(draw) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  for (let i = 0; i < 192 * 144; i++) pixels.set([170, 170, 170, 255], i * 4);
  draw(pixels);
  return pixels;
}
function rect(pixels, x, y, w, h, shade) {
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) pixels.set([shade, shade, shade, 255], (row * 192 + col) * 4);
  }
}
const cube = proposeCandidates(
  scene((pixels) => rect(pixels, 86, 56, 20, 20, 20)),
  -0.71
).candidates[0];
console.log('\n2D cube score', cube?.score);
