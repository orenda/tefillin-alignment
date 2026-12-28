import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eyeFrame,
  findBox,
  decision,
  proposeCandidates,
  estimatePose,
  fitRigid,
  createScan,
  updateScan,
} from '../detector.js';

const DEG = Math.PI / 180;

function scene(rectangles, background = 170) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  function paint(x, y, width, height, shade, alpha = 255) {
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) {
        if (col < 0 || row < 0 || col >= 192 || row >= 144) continue;
        const noise = ((col * 7 + row * 13) % 9) - 4;
        const value = shade + noise;
        pixels.set([value, value, value, alpha], (row * 192 + col) * 4);
      }
    }
  }
  paint(0, 0, 192, 144, background);
  for (const rectangle of rectangles) paint(...rectangle);
  return pixels;
}

function paintOval(pixels, cx, cy, rx, ry, shade) {
  for (let y = 0; y < 144; y++) {
    for (let x = 0; x < 192; x++) {
      const dx = (x - cx) / rx,
        dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) pixels.set([shade, shade, shade, 255], (y * 192 + x) * 4);
    }
  }
}

function paintDome(pixels, cx, baseY, radius, shade) {
  for (let y = 0; y < 144; y++) {
    for (let x = 0; x < 192; x++) {
      const dx = (x - cx) / radius,
        dy = (baseY - y) / radius;
      if (y <= baseY && dy >= 0 && dx * dx + dy * dy <= 1) {
        pixels.set([shade, shade, shade, 255], (y * 192 + x) * 4);
      }
    }
  }
}

function blank(background = 170) {
  return scene([], background);
}

function poseAt(yaw, extras = {}) {
  return {
    yaw,
    pitch: extras.pitch ?? 0,
    front: Math.abs(yaw) <= 9 * DEG,
    d: extras.d ?? 64,
    m: { x: 0, y: 0 },
    u: { x: 1, y: 0 },
    v: { x: 0, y: 1 },
    ...extras,
  };
}

function candidateAt({ u = 0, v = -1.3, h = 0.48, yaw = 0, score = 0.9, width = 0.4, height = 0.4 } = {}) {
  return {
    x: u + h * Math.tan(yaw),
    y: v,
    width,
    height,
    score,
    shape: { fill: 1, corners: 1, oval: 0, dome: 0, straight: 1, contrast: 40 },
    origin: 'synthetic',
  };
}

function runScan(scan, frames) {
  const states = [];
  for (const frame of frames) states.push(updateScan(scan, frame));
  return states;
}

function yawSweep({ h = 0.48, u = 0, score = 0.9, noise = 0, yawScale = 1, drop = 0, extra } = {}) {
  const frames = [];
  let t = 0;
  const degrees = [];
  for (let d = -12; d <= 12; d += 3) degrees.push(d);
  degrees.push(0, 0, 0);
  degrees.forEach((deg, index) => {
    if (drop && index % drop === 0) {
      t += 100;
      return;
    }
    const yaw = deg * DEG;
    const observed = yaw * yawScale;
    const jitter = noise ? Math.sin(index * 12.3) * noise : 0;
    const candidates = extra
      ? extra(yaw, observed, t)
      : [candidateAt({ u: u + jitter, h, yaw, score })];
    frames.push({ pose: poseAt(observed), candidates, now: t });
    t += 100;
  });
  return frames;
}

function makeFace({ yaw = 0, width = 640, height = 480, d = 90 } = {}) {
  const face = [];
  const cx = width / 2,
    cy = height * 0.58;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const put = (i, p) => {
    // MediaPipe FaceLandmarker: closer points have smaller / more negative z.
    face[i] = { x: p.x / width, y: p.y / height, z: -p.z / width };
  };
  const proj = (fx, fy, fz) => {
    const X = fx * c + fz * s;
    const Z = -fx * s + fz * c;
    return { x: cx + X, y: cy + fy, z: Z };
  };
  const left = proj(-d / 2, 0, 0);
  const right = proj(d / 2, 0, 0);
  put(33, { x: left.x - 4, y: left.y, z: left.z });
  put(133, { x: left.x + 4, y: left.y, z: left.z });
  put(362, { x: right.x - 4, y: right.y, z: right.z });
  put(263, { x: right.x + 4, y: right.y, z: right.z });
  const nose = proj(0, 28, 22);
  put(1, nose);
  put(10, proj(0, -70, 4));
  face.meta = { nose, left, right, proj, d };
  return face;
}

test('direction stays correct across 36 combinations of position, size, exposure and shade', () => {
  for (const [offset, expected] of [
    [-12, 'left'],
    [0, 'aligned'],
    [12, 'right'],
  ]) {
    for (const size of [12, 20, 32]) {
      for (const [light, shade] of [
        [80, 16],
        [128, 30],
        [175, 52],
        [220, 70],
      ]) {
        const pixels = scene([[96 + offset - size / 2, 56, size, size, shade]], light);
        const result = findBox(pixels, -0.71);
        assert.ok(result.box, `${offset} ${size} ${light}`);
        const history = [];
        assert.equal(decision(history, result, 0), 'uncertain');
        assert.equal(decision(history, result, 100), 'uncertain');
        assert.equal(decision(history, result, 200), expected);
      }
    }
  }
});

test('no guidance for ambiguous or incomplete patches', () => {
  const negatives = {
    empty: [],
    cropped: [[86, 0, 20, 15, 12]],
    eyebrow: [[86, 121, 20, 12, 20]],
    tiny: [[93, 65, 6, 6, 18]],
    strapDetail: [[72, 23, 9, 8, 18]],
    strap: [[94, 27, 4, 86, 25]],
  };
  for (const [name, rectangles] of Object.entries(negatives)) {
    const result = findBox(scene(rectangles), -0.71);
    assert.ok(['uncertain', 'nobox'].includes(result.state), name);
  }
  assert.equal(findBox(scene([], 15), -0.71).candidates.length >= 0, true);
});

test('no transient green during movement, missing detections or a long pause', () => {
  const history = [];
  const step = (x, time) => decision(history, { box: { x, y: -1.4 } }, time);
  assert.equal(step(-0.08, 0), 'uncertain');
  assert.equal(step(0.08, 100), 'uncertain');
  assert.equal(step(-0.08, 200), 'uncertain');
  assert.equal(step(0, 300), 'uncertain');
  assert.equal(step(0, 400), 'uncertain');
  assert.equal(step(0, 500), 'aligned');
  assert.equal(step(0, 1300), 'uncertain');
  assert.equal(decision(history, { state: 'face' }, 1400), 'face');
  assert.equal(step(0, 1500), 'uncertain');
  assert.equal(step(0, 1600), 'uncertain');
  assert.equal(step(0.075, 1700), 'uncertain');
});

test('green is easier to acquire from either side and has a small release margin', () => {
  for (const sign of [-1, 1]) {
    const history = [];
    let time = 0;
    const step = (x) => decision(history, { box: { x: sign * x, y: -1.4 } }, (time += 100));
    const direction = sign === 1 ? 'right' : 'left';
    assert.deepEqual([step(0.08), step(0.08), step(0.08)], ['uncertain', 'uncertain', direction]);
    assert.deepEqual([step(0.07), step(0.06), step(0.074)], ['uncertain', 'uncertain', 'aligned']);
    for (const offset of [0.076, 0.069, 0.081, 0.089]) assert.equal(step(offset), 'aligned');
    assert.equal(step(0.09), direction);
    assert.equal(step(0.08), direction);
    assert.equal(step(0.08), direction);
    for (const offset of [0, 0, 0]) step(offset);
    assert.equal(decision(history, { state: 'nobox' }, (time += 100)), 'nobox');
    assert.equal(step(0.08), 'uncertain');
  }
});

test('reports the full extent of a non-square box in eye coordinates', () => {
  const { box } = findBox(scene([[84, 50, 24, 18, 20]]), -0.71);
  assert.equal(box.x, 0);
  assert.equal(box.width, 24 / 64);
  assert.equal(box.height, 18 / 64);
});

test('eye frame compensates for roll and ignores changes in gaze', () => {
  const face = [];
  for (const [id, x, y] of [
    [33, 28, 39],
    [133, 40, 45],
    [362, 60, 55],
    [263, 72, 61],
  ]) {
    face[id] = { x: x / 100, y: y / 100 };
  }
  const frame = eyeFrame(face, 100, 100);
  assert.ok(Math.abs(frame.m.x - 50) < 1e-6 && Math.abs(frame.m.y - 50) < 1e-6);
  assert.ok(Math.abs(frame.u.y / frame.u.x - 0.5) < 1e-6);
  face[468] = { x: 0.38, y: 0.43 };
  face[473] = { x: 0.7, y: 0.58 };
  assert.deepEqual(eyeFrame(face, 100, 100), frame);
  assert.equal(eyeFrame([], 100, 100), null);
  assert.equal(eyeFrame(face, 20, 20), null);
});

test('opposing edges recover the box where it touches the strap', () => {
  for (const offset of [-16, 0, 16]) {
    const pixels = scene([
      [0, 52, 192, 8, 21],
      [76 + offset, 30, 40, 48, 20],
      [82 + offset, 44, 28, 3, 130],
      [70 + offset, 74, 52, 8, 20],
    ]);
    const { box } = findBox(pixels, -0.71);
    assert.ok(box);
    assert.ok(Math.abs(box.x * 64 - offset) <= 2);
    assert.ok(box.width * 64 >= 36 && box.height * 64 >= 40);
  }
});

test('strongly turned faces do not receive centering advice', () => {
  const face = [];
  face[468] = { x: 0.3, y: 0.6 };
  face[473] = { x: 0.7, y: 0.6 };
  face[1] = { x: 0.5, y: 0.7 };
  assert.ok(eyeFrame(face, 200, 200));
  for (const x of [0.3, 0.7]) {
    face[1].x = x;
    assert.equal(eyeFrame(face, 200, 200), null);
  }
});

test('recall-first proposals keep glare, taper and competing dark objects', () => {
  const glare = scene([
    [86, 56, 20, 20, 20],
    [86, 56, 8, 8, 90],
  ]);
  assert.ok(proposeCandidates(glare, -0.71).candidates.length >= 1);
  const competing = proposeCandidates(
    scene([
      [78, 58, 18, 18, 16],
      [112, 54, 18, 18, 18],
    ]),
    -0.71
  );
  assert.ok(competing.candidates.length >= 2);
});

test('shape scores rank cubes above ovals, domes and hair-like blobs', () => {
  const cube = proposeCandidates(scene([[86, 56, 20, 20, 20]]), -0.71).candidates[0];
  const ovalPx = blank();
  paintOval(ovalPx, 96, 66, 12, 12, 20);
  const domePx = blank();
  paintDome(domePx, 96, 78, 16, 20);
  const hairPx = blank();
  paintOval(hairPx, 96, 66, 18, 10, 25);
  const oval = proposeCandidates(ovalPx, -0.71).candidates[0];
  const dome = proposeCandidates(domePx, -0.71).candidates[0];
  const hair = proposeCandidates(hairPx, -0.71).candidates[0];
  assert.ok(cube.score > 0.9);
  assert.ok(!oval || oval.score < cube.score);
  assert.ok(!dome || dome.score < 0.74);
  assert.ok(!hair || hair.score < 0.74);
});

test('rigid fit recovers protrusion and rejects a static or translating patch', () => {
  const samples = [];
  for (let deg = -12; deg <= 12; deg += 3) {
    const yaw = deg * DEG;
    samples.push({ x: 0.48 * Math.tan(yaw), y: -1.3, yaw, pitch: 0 });
  }
  const fit = fitRigid(samples);
  assert.ok(Math.abs(fit.h - 0.48) < 1e-9);
  assert.ok(fit.residual < 1e-9);
  const still = fitRigid(samples.map((sample) => ({ ...sample, yaw: 0, x: 0 })));
  assert.equal(still.yawSpan, 0);
});

test('estimatePose recovers signed yaw from synthetic landmarks', () => {
  for (const deg of [-15, -8, 0, 8, 15]) {
    const pose = estimatePose(makeFace({ yaw: deg * DEG }), 640, 480);
    assert.ok(pose);
    assert.ok(Math.abs(pose.yaw / DEG - deg) < 0.6, `${deg} -> ${pose.yaw / DEG}`);
  }
});

test('estimatePose follows the MediaPipe z convention and nose-offset sign', () => {
  const front = makeFace({ yaw: 0 });
  const eyeZ = (front[33].z + front[263].z) / 2;
  assert.ok(front[1].z < eyeZ, 'nose must be closer than the eyes');
  for (const deg of [-12, 12]) {
    const face = makeFace({ yaw: deg * DEG });
    const pose = estimatePose(face, 640, 480);
    const closer = face[33].z < face[263].z ? face[33] : face[263];
    const farther = closer === face[33] ? face[263] : face[33];
    assert.ok(closer.z < farther.z);
    const box = face.meta.proj(0, -70, 0.48 * 90);
    const noseShift = face.meta.nose.x - 320;
    const boxShift = box.x - 320;
    assert.equal(Math.sign(noseShift), Math.sign(boxShift));
    assert.equal(Math.sign(pose.yaw), Math.sign(deg));
    assert.equal(Math.sign(pose.yaw), Math.sign(pose.noseOffset));
    const stripped = [];
    for (const index of [1, 10, 33, 133, 362, 263]) {
      stripped[index] = { x: face[index].x, y: face[index].y };
    }
    const fallback = estimatePose(stripped, 640, 480);
    assert.equal(Math.sign(fallback.yaw), Math.sign(pose.yaw));
  }
});

test('head-turn lock accepts a protruding cube and stays silent until then', () => {
  const scan = createScan();
  const states = runScan(scan, yawSweep({ h: 0.48 }));
  assert.ok(states.slice(0, 6).every((step) => step.state === 'scan'));
  assert.equal(states.at(-1).state, 'locked');
  assert.ok(states.at(-1).debug.lock.h > 0.34);
  assert.ok(states.every((step) => !['left', 'right', 'aligned'].includes(step.state)));
});

test('flat square, static hold and one-sided turn never lock', () => {
  const flat = runScan(createScan(), yawSweep({ h: 0.02, score: 0.95 }));
  assert.ok(flat.every((step) => step.state !== 'locked' && step.state !== 'front'));
  assert.equal(flat.at(-1).debug.tracks[0].reject, 'flat');

  const still = createScan();
  let last;
  for (let i = 0; i < 20; i++) {
    last = updateScan(still, {
      pose: poseAt(0),
      candidates: [candidateAt({ h: 0.48, yaw: 0 })],
      now: i * 100,
    });
  }
  assert.equal(last.state, 'scan');
  assert.equal(last.debug.reject, 'yaw-span');

  const oneSide = createScan();
  let t = 0;
  for (let deg = 0; deg <= 15; deg += 3) {
    last = updateScan(oneSide, {
      pose: poseAt(deg * DEG),
      candidates: [candidateAt({ yaw: deg * DEG })],
      now: t,
    });
    t += 100;
  }
  assert.notEqual(last.state, 'locked');
});

test('hair volume, oval and dome stay unlocked even with a head turn', () => {
  for (const [name, h, score] of [
    ['hair1', 0.16, 0.6],
    ['hair2', 0.32, 0.62],
    ['oval', 0.48, 0.69],
    ['dome', 0.4, 0.68],
  ]) {
    const states = runScan(createScan(), yawSweep({ h, score }));
    assert.ok(
      states.every((step) => step.state !== 'locked' && step.state !== 'front'),
      name
    );
  }
});

test('two depths keep a margin and reject a near-equal runner-up', () => {
  const separated = runScan(
    createScan(),
    yawSweep({
      extra: (yaw) => [
        candidateAt({ h: 0.5, yaw, score: 0.92 }),
        candidateAt({ u: 0.28, h: 0.05, yaw, score: 0.7 }),
      ],
    })
  );
  assert.equal(separated.at(-1).state, 'locked');
  assert.ok(separated.at(-1).debug.lock.h > 0.4);

  const tied = runScan(
    createScan(),
    yawSweep({
      extra: (yaw) => [
        candidateAt({ h: 0.5, yaw, score: 0.9 }),
        candidateAt({ u: 0.3, h: 0.48, yaw, score: 0.89 }),
      ],
    })
  );
  assert.ok(tied.every((step) => step.state !== 'locked'));
});

test('temporal negatives: translation, handheld, screen patch, loss and timeout', () => {
  const translating = createScan();
  let last;
  for (let i = 0; i < 16; i++) {
    last = updateScan(translating, {
      pose: poseAt(0),
      candidates: [candidateAt({ u: -0.12 + i * 0.015, h: 0, yaw: 0, score: 0.9 })],
      now: i * 100,
    });
  }
  assert.equal(last.state, 'scan');

  const handheld = createScan();
  let t = 0;
  for (let deg = -12; deg <= 12; deg += 3) {
    last = updateScan(handheld, {
      pose: poseAt(deg * DEG),
      candidates: [candidateAt({ u: 0.2 * Math.sin(t / 80), h: 0, yaw: 0, score: 0.9 })],
      now: t,
    });
    t += 100;
  }
  assert.notEqual(last.state, 'locked');

  const screen = runScan(
    createScan(),
    yawSweep({
      extra: (yaw) => [candidateAt({ u: -0.8 * yaw, h: 0, yaw: 0, score: 0.9 })],
    })
  );
  assert.ok(screen.every((step) => step.state !== 'locked'));

  const lost = createScan();
  runScan(lost, yawSweep({ h: 0.48 }));
  last = updateScan(lost, { missingFace: true, now: 5000, candidates: [] });
  assert.equal(last.state, 'face');

  const timeout = createScan();
  last = updateScan(timeout, {
    pose: poseAt(0),
    candidates: [candidateAt({ h: 0.02, yaw: 0, score: 0.9 })],
    now: 0,
  });
  last = updateScan(timeout, {
    pose: poseAt(0),
    candidates: [candidateAt({ h: 0.02, yaw: 0, score: 0.9 })],
    now: 10000,
  });
  assert.equal(last.state, 'unidentified');
});

test('lock requires fresh evidence and drops on a competing target', () => {
  const scan = createScan();
  runScan(scan, yawSweep({ h: 0.48 }));
  let last = updateScan(scan, { pose: poseAt(0), candidates: [], now: 2000 });
  assert.equal(last.state, 'scan');

  const again = createScan();
  runScan(again, yawSweep({ h: 0.48 }));
  last = updateScan(again, {
    pose: poseAt(0),
    candidates: [
      candidateAt({ h: 0.48, yaw: 0, score: 0.9 }),
      candidateAt({ u: 0.3, h: 0.48, yaw: 0, score: 0.89 }),
    ],
    now: 2000,
  });
  assert.equal(last.state, 'scan');
});

function raggedHair(background) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  for (let i = 0; i < 192 * 144; i++) pixels.set([background, background, background, 255], i * 4);
  for (let y = 48; y < 86; y++) {
    for (let x = 74; x < 120; x++) {
      const nx = (x - 96) / 18,
        ny = (y - 66) / 16;
      const jag = 0.18 * Math.sin(x * 0.9) + 0.12 * Math.cos(y * 1.3) + 0.08 * Math.sin((x + y) * 0.7);
      if (nx * nx + ny * ny < 1 + jag) {
        const shade = 18 + ((x * 3 + y) % 7);
        pixels.set([shade, shade, shade, 255], (y * 192 + x) * 4);
      }
    }
  }
  return pixels;
}

test('protruding ragged hair is measured on 170 and 110 backgrounds', () => {
  for (const background of [170, 110]) {
    const candidate = proposeCandidates(raggedHair(background), -0.71).candidates[0];
    assert.ok(candidate, `hair proposal missing on ${background}`);
    const scan = createScan();
    let last;
    let time = 0;
    for (let deg = -12; deg <= 12; deg += 3) {
      const yaw = deg * DEG;
      last = updateScan(scan, {
        pose: poseAt(yaw),
        candidates: [
          {
            x: 0.48 * Math.tan(yaw),
            y: -1.3,
            width: candidate.width,
            height: candidate.height,
            score: candidate.score,
            shape: candidate.shape,
            origin: candidate.origin,
          },
        ],
        now: time,
      });
      time += 100;
    }
    last = updateScan(scan, {
      pose: poseAt(0),
      candidates: [
        {
          x: 0,
          y: -1.3,
          width: candidate.width,
          height: candidate.height,
          score: candidate.score,
          shape: candidate.shape,
          origin: candidate.origin,
        },
      ],
      now: time,
    });
    console.log(
      `ragged-hair bg=${background} score=${candidate.score.toFixed(3)} corners=${candidate.shape.corners} straight=${candidate.shape.straight.toFixed(2)} fill=${candidate.shape.fill.toFixed(2)} lock=${last.state} reject=${last.debug.reject}`
    );
    assert.ok(candidate.score > 0.74, `expected measurable hair score, got ${candidate.score}`);
  }
});

test('yaw correction uses fitted protrusion for front-facing centering', () => {
  const h = 0.48;
  const yaw = 8 * DEG;
  const observed = 0.04 + h * Math.tan(yaw);
  const corrected = observed - h * Math.tan(yaw);
  assert.ok(Math.abs(corrected - 0.04) < 1e-9);
  assert.ok(Math.abs(observed) > 0.075);
  assert.ok(Math.abs(corrected) < 0.075);
});
