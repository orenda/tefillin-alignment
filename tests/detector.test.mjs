import test from 'node:test';
import assert from 'node:assert/strict';
import { eyeFrame, findBox, decision } from '../detector.js';

function scene(rectangles, background = 170) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  function paint(x, y, width, height, shade, alpha = 255) {
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) {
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

function ellipseScene(cx, cy, rx, ry, shade = 20, background = 170) {
  const pixels = scene([], background);
  for (let row = Math.floor(cy - ry); row <= Math.ceil(cy + ry); row++) {
    for (let col = Math.floor(cx - rx); col <= Math.ceil(cx + rx); col++) {
      const dx = (col - cx) / rx,
        dy = (row - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;
      const noise = ((col * 7 + row * 13) % 9) - 4;
      const value = shade + noise;
      pixels.set([value, value, value, 255], (row * 192 + col) * 4);
    }
  }
  return pixels;
}

function paintEllipse(pixels, cx, cy, rx, ry, shade) {
  for (let row = Math.floor(cy - ry); row <= Math.ceil(cy + ry); row++) {
    for (let col = Math.floor(cx - rx); col <= Math.ceil(cx + rx); col++) {
      const dx = (col - cx) / rx,
        dy = (row - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;
      const noise = ((col * 7 + row * 13) % 9) - 4;
      const value = shade + noise;
      pixels.set([value, value, value, 255], (row * 192 + col) * 4);
    }
  }
}

function guided(result) {
  return Boolean(result.box);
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
    competing: [
      [86, 60, 20, 20, 12],
      [115, 54, 18, 18, 22],
    ],
    differentShades: [
      [86, 60, 20, 20, 12],
      [115, 54, 18, 18, 70],
    ],
    cropped: [[86, 0, 20, 15, 12]],
    outsideVideo: [
      [0, 0, 192, 50, 0, 0],
      [85, 50, 22, 18, 16],
    ],
    eyebrow: [[86, 121, 20, 12, 20]],
    tiny: [[93, 65, 6, 6, 18]],
    strapDetail: [[72, 23, 9, 8, 18]],
    wideShadow: [[75, 54, 42, 20, 18]],
    temple: [[146, 58, 18, 18, 18]],
    lowContrast: [
      [81, 47, 30, 30, 83],
      [86, 52, 20, 20, 72],
    ],
    strap: [[94, 27, 4, 86, 25]],
  };
  for (const [name, rectangles] of Object.entries(negatives)) {
    const result = findBox(scene(rectangles), -0.71);
    assert.ok(['uncertain', 'nobox'].includes(result.state), name);
  }
  assert.equal(findBox(scene([], 15), -0.71).state, 'uncertain');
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
      [82 + offset, 44, 28, 3, 130], // reflected light across the front
      [70 + offset, 74, 52, 8, 20], // wider base
    ]);
    const { box } = findBox(pixels, -0.71);
    assert.ok(box);
    assert.ok(Math.abs(box.x * 64 - offset) <= 1);
    assert.ok(box.width * 64 >= 39 && box.height * 64 >= 46);
  }
});

test('edge fallback declines competing rectangles and an image boundary', () => {
  const strap = [0, 53, 192, 8, 21];
  const box = [76, 30, 40, 48, 20];
  for (const patches of [
    [strap, [47, 30, 40, 48, 20], [105, 30, 40, 48, 20]],
    [strap, [84, 34, 24, 30, 20]], // small pattern joined to a dark band
    // A highlight creates a local edge inside a wider dark region.
    [strap, [0, 30, 116, 48, 32], [72, 30, 4, 48, 46]],
    [strap, box, [0, 0, 192, 30, 0, 0]],
    [strap, [72, 40, 48, 10, 20]],
  ]) {
    assert.equal(findBox(scene(patches), -0.71).state, 'uncertain');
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

test('round, oval and hair-like patches never become a box or green', () => {
  const distractors = {
    round: ellipseScene(96, 62, 13, 13),
    oval: ellipseScene(96, 62, 15, 11),
    largeOval: ellipseScene(93, 60, 29, 22),
    hair: (() => {
      const pixels = scene([]);
      paintEllipse(pixels, 96, 58, 18, 10, 22);
      paintEllipse(pixels, 90, 66, 10, 12, 18);
      for (let row = 50; row < 70; row++) {
        for (let col = 88; col < 96; col++) {
          const noise = ((col * 7 + row * 13) % 9) - 4;
          pixels.set([16 + noise, 16 + noise, 16 + noise, 255], (row * 192 + col) * 4);
        }
      }
      return pixels;
    })(),
  };
  for (const [name, pixels] of Object.entries(distractors)) {
    const result = findBox(pixels, -0.71);
    assert.equal(guided(result), false, name);
    const history = [];
    const states = [0, 100, 200].map((time) => decision(history, result, time));
    assert.deepEqual(states, ['uncertain', 'uncertain', 'uncertain'], name);
  }
});

test('on-target rectangles still acquire green, including a slightly rounded box', () => {
  const pixels = scene([[84, 50, 24, 18, 20]]);
  const result = findBox(pixels, -0.71);
  assert.ok(result.box);
  const history = [];
  assert.equal(decision(history, result, 0), 'uncertain');
  assert.equal(decision(history, result, 100), 'uncertain');
  assert.equal(decision(history, result, 200), 'aligned');

  const rounded = scene([]);
  for (let row = 50; row < 68; row++) {
    for (let col = 84; col < 108; col++) {
      const dx = col < 87 ? 87 - col : col > 104 ? col - 104 : 0;
      const dy = row < 53 ? 53 - row : row > 64 ? row - 64 : 0;
      if (dx * dx + dy * dy > 9 && dx && dy) continue;
      const noise = ((col * 7 + row * 13) % 9) - 4;
      rounded.set([20 + noise, 20 + noise, 20 + noise, 255], (row * 192 + col) * 4);
    }
  }
  const roundedBox = findBox(rounded, -0.71);
  assert.ok(roundedBox.box);
  const roundedHistory = [];
  assert.equal(decision(roundedHistory, roundedBox, 0), 'uncertain');
  assert.equal(decision(roundedHistory, roundedBox, 100), 'uncertain');
  assert.equal(decision(roundedHistory, roundedBox, 200), 'aligned');

  const large = findBox(scene([[67, 40, 58, 44, 20]]), -0.71);
  assert.ok(large.box);
  const largeHistory = [];
  assert.equal(decision(largeHistory, large, 0), 'uncertain');
  assert.equal(decision(largeHistory, large, 100), 'uncertain');
  assert.equal(decision(largeHistory, large, 200), 'aligned');
});

test('C0-like oval detections and a lost lock never produce green', () => {
  // Recorded C0 geometry spanned three centered samples, then the outline
  // disappeared. Pixel replay is unavailable here, so this uses a synthetic
  // oval of similar size and checks that loss clears advice immediately.
  const oval = ellipseScene(93, 60, 29, 22);
  const ovalResult = findBox(oval, -0.71);
  assert.equal(guided(ovalResult), false);
  const ovalHistory = [];
  assert.equal(decision(ovalHistory, ovalResult, 0), 'uncertain');
  assert.equal(decision(ovalHistory, ovalResult, 83), 'uncertain');
  assert.equal(decision(ovalHistory, ovalResult, 167), 'uncertain');
  assert.equal(decision(ovalHistory, { state: 'nobox' }, 250), 'nobox');

  const history = [];
  const box = { box: { x: -0.03, y: -1.4, width: 0.91, height: 0.69 } };
  assert.equal(decision(history, box, 0), 'uncertain');
  assert.equal(decision(history, box, 83), 'uncertain');
  assert.equal(decision(history, box, 167), 'aligned');
  assert.equal(decision(history, { state: 'uncertain' }, 250), 'uncertain');
  assert.equal(history.length, 0);
  assert.equal(decision(history, box, 333), 'uncertain');
});

test('a large size change starts a fresh sequence instead of holding green', () => {
  const history = [];
  const step = (width, height, time) =>
    decision(history, { box: { x: 0, y: -1.4, width, height } }, time);
  assert.equal(step(0.4, 0.4, 0), 'uncertain');
  assert.equal(step(0.4, 0.4, 100), 'uncertain');
  assert.equal(step(0.4, 0.4, 200), 'aligned');
  assert.equal(step(0.9, 0.8, 300), 'uncertain');
  assert.equal(step(0.9, 0.8, 400), 'uncertain');
  assert.equal(step(0.9, 0.8, 500), 'aligned');
});

test('missing box or face clears advice immediately', () => {
  const history = [];
  const box = { box: { x: 0, y: -1.4, width: 0.4, height: 0.3 } };
  assert.equal(decision(history, box, 0), 'uncertain');
  assert.equal(decision(history, box, 100), 'uncertain');
  assert.equal(decision(history, box, 200), 'aligned');
  assert.equal(decision(history, { state: 'nobox' }, 300), 'nobox');
  assert.equal(decision(history, box, 400), 'uncertain');
  assert.equal(decision(history, { state: 'face' }, 500), 'face');
  assert.equal(history.length, 0);
});
