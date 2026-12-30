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

function paintEllipse(pixels, cx, cy, rx, ry, shade, flatBottom = false) {
  for (let row = Math.floor(cy - ry); row <= Math.ceil(cy + ry); row++) {
    for (let col = Math.floor(cx - rx); col <= Math.ceil(cx + rx); col++) {
      if (col < 0 || row < 0 || col >= 192 || row >= 144) continue;
      const nx = (col + 0.5 - cx) / rx;
      const ny = (row + 0.5 - cy) / ry;
      if (nx * nx + ny * ny > 1) continue;
      if (flatBottom && row > cy) continue;
      const noise = ((col * 7 + row * 13) % 9) - 4;
      const value = shade + noise;
      pixels.set([value, value, value, 255], (row * 192 + col) * 4);
    }
  }
}

function paintHair(pixels, originX = 78) {
  for (let i = 0; i < 9; i++) {
    const x = originX + i * 4;
    for (let y = 28; y < 86; y++) {
      const wobble = Math.round(Math.sin((y + i) * 0.35) * 1.4);
      for (let dx = 0; dx < 2; dx++) {
        const col = x + wobble + dx;
        if (col < 0 || col >= 192) continue;
        pixels.set([22, 22, 22, 255], (y * 192 + col) * 4);
      }
    }
  }
}

function outlineState(result) {
  const history = [];
  return decision(history, result);
}

const GUIDANCE = new Set(['aligned', 'left', 'right']);

test('centered and offset boxes stay unverified, never directional or aligned', () => {
  let found = 0;
  let total = 0;
  for (const offset of [-12, 0, 12]) {
    for (const size of [12, 20, 32]) {
      for (const [light, shade] of [
        [80, 16],
        [128, 30],
        [175, 52],
        [220, 70],
      ]) {
        total++;
        const pixels = scene([[96 + offset - size / 2, 56, size, size, shade]], light);
        const result = findBox(pixels, -0.71);
        const state = outlineState(result);
        assert.equal(GUIDANCE.has(state), false, `${offset}/${size}/${light}`);
        if (result.box) {
          found++;
          assert.equal(state, 'unverified');
        } else {
          assert.ok(['uncertain', 'nobox'].includes(result.state), `${offset}/${size}/${light}`);
        }
      }
    }
  }
  assert.equal(total, 36);
  assert.ok(found >= 30, `expected most synthetic boxes to localize, got ${found}/${total}`);
  console.log(`synthetic centered/offset boxes localized: ${found}/${total}`);
});

test('ambiguous or incomplete patches omit the candidate outline', () => {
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
  let outlined = 0;
  for (const [name, rectangles] of Object.entries(negatives)) {
    const result = findBox(scene(rectangles), -0.71);
    const state = outlineState(result);
    assert.equal(GUIDANCE.has(state), false, name);
    if (result.box) outlined++;
    else assert.ok(['uncertain', 'nobox'].includes(result.state), name);
  }
  assert.equal(findBox(scene([], 15), -0.71).state, 'uncertain');
  console.log(`named incomplete/ambiguous negatives with unverified outline: ${outlined}/${Object.keys(negatives).length}`);
});

test('shape negatives never receive guidance; outline counts are reported', () => {
  const cases = [];
  for (const [rx, ry] of [
    [10, 7],
    [11, 7],
    [14, 10],
    [16, 12],
    [18, 18],
  ]) {
    for (const offset of [-12, 0, 12]) {
      const pixels = scene([]);
      paintEllipse(pixels, 96 + offset, 66, rx, ry, 18);
      cases.push([`oval-${rx}x${ry}@${offset}`, pixels]);
    }
  }
  for (const offset of [-12, 0, 12]) {
    const dome = scene([]);
    paintEllipse(dome, 96 + offset, 70, 16, 18, 18, true);
    cases.push([`dome@${offset}`, dome]);
    const hair = scene([]);
    paintHair(hair, 78 + offset);
    cases.push([`hair@${offset}`, hair]);
    cases.push([`strap@${offset}`, scene([[[94 + offset, 27, 4, 86, 25]]])]);
    cases.push([
      `competing@${offset}`,
      scene([
        [86 + offset, 60, 20, 20, 12],
        [115, 54, 18, 18, 22],
      ]),
    ]);
  }
  let outlined = 0;
  const hits = [];
  for (const [name, pixels] of cases) {
    const result = findBox(pixels, -0.71);
    const state = outlineState(result);
    assert.equal(GUIDANCE.has(state), false, name);
    if (result.box) {
      outlined++;
      hits.push(name);
      assert.equal(state, 'unverified');
    }
  }
  console.log(`shape/strap/competing negatives with unverified outline: ${outlined}/${cases.length}`);
  if (hits.length) console.log(`outlined negatives: ${hits.join(', ')}`);
  assert.equal(cases.length, 27);
});

test('decision never returns guidance after a found patch, loss, or pause', () => {
  const history = [];
  const box = { box: { x: 0, y: -1.4 } };
  assert.equal(decision(history, box, 0), 'unverified');
  assert.equal(decision(history, box, 100), 'unverified');
  assert.equal(decision(history, { box: { x: 0.2, y: -1.4 } }, 200), 'unverified');
  assert.equal(decision(history, { state: 'face' }, 1400), 'face');
  assert.equal(decision(history, { state: 'nobox' }, 1500), 'nobox');
  assert.equal(decision(history, box, 1600), 'unverified');
});

test('reports the full extent of a non-square box in eye coordinates', () => {
  const { box } = findBox(scene([[84, 50, 24, 18, 20]]), -0.71);
  assert.equal(box.x, 0);
  assert.equal(box.width, 24 / 64);
  assert.equal(box.height, 18 / 64);
  assert.equal(outlineState({ box }), 'unverified');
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
    assert.equal(outlineState({ box }), 'unverified');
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

test('strongly turned faces do not receive a tracking overlay', () => {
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
