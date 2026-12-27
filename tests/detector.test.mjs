import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eyeFrame,
  findBox,
  decision,
  findBoxNear,
  createAssistedLock,
  mapDisplayTap,
  videoPointToCrop,
  createDetector,
} from '../detector.js';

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

function paintRect(pixels, x, y, width, height, shade) {
  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      if (row < 0 || col < 0 || row >= 144 || col >= 192) continue;
      const noise = ((col * 7 + row * 13) % 9) - 4;
      const value = Math.max(0, Math.min(255, shade + noise));
      pixels.set([value, value, value, 255], (row * 192 + col) * 4);
    }
  }
}

function paintTilted(pixels, cx, cy, width, height, degrees, shade) {
  const rad = (degrees * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  for (let row = 0; row < 144; row++) {
    for (let col = 0; col < 192; col++) {
      const dx = col - cx,
        dy = row - cy;
      const lx = dx * c + dy * s,
        ly = -dx * s + dy * c;
      if (Math.abs(lx) <= width / 2 && Math.abs(ly) <= height / 2) paintRect(pixels, col, row, 1, 1, shade);
    }
  }
}

function lockedState(pixels) {
  const result = findBox(pixels, -0.71);
  const history = [];
  const states = [0, 100, 200].map((time) => decision(history, result, time));
  return { result, states, last: states[2] };
}

function hardRaster(draw, shade = 20, background = 170) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  for (let y = 0; y < 144; y++) {
    for (let x = 0; x < 192; x++) {
      const value = draw(x, y) ? shade : background;
      pixels.set([value, value, value, 255], 4 * (192 * y + x));
    }
  }
  return pixels;
}

function fractionalOval(rx, ry, dx = 0, shade = 20, background = 170) {
  return hardRaster(
    (x, y) => ((x - 95.5 - dx) / rx) ** 2 + ((y - 61.5) / ry) ** 2 <= 1,
    shade,
    background,
  );
}

function flatDome(width, height, shade = 20, background = 170) {
  const rx = width / 2,
    baseY = 74;
  return hardRaster(
    (x, y) => y <= baseY && ((x - 96) / rx) ** 2 + ((baseY - y) / height) ** 2 <= 1,
    shade,
    background,
  );
}

function ovalSweepGreens(background) {
  const shade = Math.max(8, Math.round(background * 0.12));
  let greens = 0;
  for (let width = 16; width <= 60; width += 2) {
    for (let height = 16; height <= 60; height += 2) {
      const pixels = scene([], background);
      paintEllipse(pixels, 96, 62, width / 2, height / 2, shade);
      if (['aligned', 'left', 'right'].includes(lockedState(pixels).last)) greens++;
    }
  }
  return greens;
}

function cubeOnWiderBase(extra) {
  const pixels = scene([]);
  paintRect(pixels, 83, 40, 26, 26, 20);
  paintRect(pixels, 83 - extra, 66, 26 + 2 * extra, 8, 20);
  return pixels;
}

function competingCubeAndSquare(mirror = false) {
  const pixels = scene([]);
  const cubeX = mirror ? 104 : 58;
  paintRect(pixels, cubeX, 42, 30, 30, 20);
  paintRect(pixels, cubeX - 7, 72, 44, 8, 20);
  paintRect(pixels, mirror ? 72 : 104, 50, 16, 16, 18);
  return pixels;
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

test('dim-background ovals never acquire guidance', () => {
  for (const background of [70, 55, 48]) {
    assert.equal(ovalSweepGreens(background), 0, `bg ${background}`);
    for (const size of [30, 36]) {
      const pixels = scene([], background);
      paintEllipse(pixels, 96, 62, size / 2, size / 2, 8);
      const { result, states } = lockedState(pixels);
      assert.equal(guided(result), false, `bg ${background} circle ${size}`);
      assert.deepEqual(states, ['uncertain', 'uncertain', 'uncertain']);
    }
  }
  assert.equal(ovalSweepGreens(170), 0);
});

test('a rejected real box beside a distractor stays uncertain in both directions', () => {
  for (const mirror of [false, true]) {
    const { result, last } = lockedState(competingCubeAndSquare(mirror));
    assert.equal(guided(result), false, mirror ? 'mirrored' : 'left box');
    assert.equal(last, 'uncertain', mirror ? 'mirrored' : 'left box');
  }
  const leftOnly = scene([]);
  paintRect(leftOnly, 58, 42, 30, 30, 20);
  paintRect(leftOnly, 51, 72, 44, 8, 20);
  assert.equal(lockedState(leftOnly).last, 'left');
});

test('blocked competition withholds a wrong-direction arrow', () => {
  // Instinct review scene: a cube on a wider base fails the shape check, so a
  // nearby square must not become guidance. Deleting
  // `if (blocked) return { state: 'uncertain' };` lets the square return right.
  const pixels = scene([
    [70, 44, 30, 30, 20],
    [60, 74, 50, 7, 20],
    [120, 56, 16, 16, 20],
  ]);
  const { result, last } = lockedState(pixels);
  assert.equal(guided(result), false);
  assert.equal(last, 'uncertain');
});

test('component-path shape guard rejects a V6-acceptable round patch', () => {
  // A 26 px circle is large enough for the component path and was accepted by
  // V6. Rectangle fallback already declined this size of blob. If the
  // component-path shape guard is removed, this patch becomes a box again.
  const pixels = ellipseScene(96, 62, 13, 13);
  const result = findBox(pixels, -0.71);
  assert.equal(guided(result), false);
  assert.equal(lockedState(pixels).last, 'uncertain');
});

test('real-box geometry still acquires advice', () => {
  for (const extra of [4, 6, 8]) {
    const { result, last } = lockedState(cubeOnWiderBase(extra));
    assert.ok(result.box, `wide base ${extra}`);
    assert.equal(last, 'aligned', `wide base ${extra}`);
  }

  const glare = scene([]);
  paintRect(glare, 83, 48, 26, 26, 20);
  paintRect(glare, 83, 48, 9, 9, 140);
  assert.equal(lockedState(glare).last, 'aligned');

  const taper = scene([]);
  for (let row = 0; row < 28; row++) {
    const width = Math.round(22 + (14 * row) / 27);
    paintRect(taper, Math.round(96 - width / 2), 46 + row, width, 1, 20);
  }
  assert.equal(lockedState(taper).last, 'aligned');

  for (const background of [170, 110]) {
    const tilted = scene([], background);
    paintTilted(tilted, 96, 60, 28, 28, 8, 20);
    assert.equal(lockedState(tilted).last, 'aligned', `tilt bg ${background}`);
  }

  assert.equal(lockedState(scene([[84, 50, 24, 18, 20]])).last, 'aligned');
  const strap = scene([
    [0, 52, 192, 8, 21],
    [76, 30, 40, 48, 20],
    [82, 44, 28, 3, 130],
    [70, 74, 52, 8, 20],
  ]);
  assert.equal(lockedState(strap).last, 'aligned');
});

test('fractional-center small ovals never acquire guidance', () => {
  for (const [rx, ry] of [
    [10, 7],
    [11, 7],
  ]) {
    for (const dx of [0, -12, 12]) {
      const { result, last } = lockedState(fractionalOval(rx, ry, dx));
      assert.equal(guided(result), false, `r=${rx}x${ry} dx=${dx}`);
      assert.equal(last, 'uncertain', `r=${rx}x${ry} dx=${dx}`);
    }
  }
});

test('integer-radius oval sweeps stay silent at both centers and dim backgrounds', () => {
  for (const background of [170, 70, 55, 48]) {
    const shade = background === 170 ? 20 : 8;
    for (const [cx, cy] of [
      [96, 62],
      [95.5, 61.5],
    ]) {
      let guidedCount = 0;
      for (let rx = 5; rx <= 30; rx++) {
        for (let ry = 5; ry <= 30; ry++) {
          const pixels = hardRaster(
            (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1,
            shade,
            background,
          );
          if (['aligned', 'left', 'right'].includes(lockedState(pixels).last)) guidedCount++;
        }
      }
      assert.equal(guidedCount, 0, `bg ${background} center ${cx},${cy}`);
    }
  }
});

test('flat-bottom domes never acquire guidance', () => {
  for (const [width, height] of [
    [30, 24],
    [40, 30],
  ]) {
    const { result, last } = lockedState(flatDome(width, height));
    assert.equal(guided(result), false, `dome ${width}x${height}`);
    assert.equal(last, 'uncertain', `dome ${width}x${height}`);
  }
  let guidedCount = 0;
  for (let width = 16; width <= 34; width += 2) {
    for (let height = 12; height <= 30; height += 2) {
      if (['aligned', 'left', 'right'].includes(lockedState(flatDome(width, height)).last)) guidedCount++;
    }
  }
  assert.equal(guidedCount, 0);
});

test('held-back box positives still acquire advice', () => {
  for (const extra of [4, 5, 6, 7, 8]) {
    assert.equal(lockedState(cubeOnWiderBase(extra)).last, 'aligned', `wide base ${extra}`);
  }
  for (const glare of [6, 9, 12]) {
    for (const [gx, gy] of [
      [83, 48],
      [83 + 26 - glare, 48],
      [83, 48 + 26 - glare],
      [83 + 26 - glare, 48 + 26 - glare],
    ]) {
      const pixels = scene([]);
      paintRect(pixels, 83, 48, 26, 26, 20);
      paintRect(pixels, gx, gy, glare, glare, 140);
      assert.equal(lockedState(pixels).last, 'aligned', `glare ${glare} at ${gx},${gy}`);
    }
  }
  for (const [topW, botW] of [
    [22, 36],
    [36, 22],
  ]) {
    const pixels = scene([]);
    for (let row = 0; row < 28; row++) {
      const width = Math.round(topW + ((botW - topW) * row) / 27);
      paintRect(pixels, Math.round(96 - width / 2), 46 + row, width, 1, 20);
    }
    assert.equal(lockedState(pixels).last, 'aligned', `taper ${topW}->${botW}`);
  }
  for (const background of [170, 110]) {
    for (const degrees of [-15, -12, -8, -4, 4, 8, 12, 15]) {
      const pixels = scene([], background);
      paintTilted(pixels, 96, 60, 28, 28, degrees, 20);
      assert.equal(lockedState(pixels).last, 'aligned', `tilt ${degrees} bg ${background}`);
    }
  }
  for (const [offset, expected] of [
    [-12, 'left'],
    [0, 'aligned'],
    [12, 'right'],
  ]) {
    assert.equal(lockedState(scene([[84 + offset, 50, 24, 18, 20]])).last, expected);
  }
});

function strapScene(knock = null) {
  const pixels = scene([]);
  paintRect(pixels, 0, 52, 192, 8, 21);
  paintRect(pixels, 76, 30, 40, 48, 20);
  paintRect(pixels, 82, 44, 28, 3, 130);
  paintRect(pixels, 70, 74, 52, 8, 20);
  if (knock) paintRect(pixels, ...knock, 150);
  return pixels;
}

function guidedLock(pixels, point) {
  const lock = createAssistedLock();
  const confirmed = lock.confirm(pixels, -0.71, point);
  const history = [];
  const states = [0, 100, 200].map((time) => {
    const tracked = confirmed.box ? lock.track(pixels, -0.71) : confirmed;
    return tracked.box ? decision(history, tracked, time) : tracked.state;
  });
  return { lock, confirmed, last: states[2], states };
}

test('assisted lock stays silent until a tap confirms fresh box evidence', () => {
  const pixels = scene([[84, 50, 24, 18, 20]]);
  const lock = createAssistedLock();
  assert.equal(lock.locked, false);
  assert.equal(lock.track(pixels, -0.71).state, 'tap');
  assert.equal(findBox(pixels, -0.71).box.x, 0);

  const miss = lock.confirm(pixels, -0.71, { px: 96, py: 110 });
  assert.equal(Boolean(miss.box), false);
  assert.equal(lock.locked, false);

  const { confirmed, last, states } = guidedLock(pixels, { px: 96, py: 59 });
  assert.ok(confirmed.box);
  assert.deepEqual(states, ['uncertain', 'uncertain', 'aligned']);
  assert.equal(last, 'aligned');
});

test('off-target, oval and dome taps never confirm a lock', () => {
  const box = scene([[84, 50, 24, 18, 20]]);
  assert.equal(Boolean(createAssistedLock().confirm(box, -0.71, { px: 40, py: 40 }).box), false);
  assert.equal(Boolean(createAssistedLock().confirm(scene([]), -0.71, { px: 96, py: 62 }).box), false);

  const oval = ellipseScene(96, 62, 13, 13);
  assert.equal(Boolean(createAssistedLock().confirm(oval, -0.71, { px: 96, py: 62 }).box), false);
  assert.equal(Boolean(findBoxNear(oval, -0.71, { px: 96, py: 62 }).box), false);

  assert.equal(Boolean(createAssistedLock().confirm(flatDome(30, 24), -0.71, { px: 96, py: 62 }).box), false);
});

test('a tapped box with one missing corner can still acquire guidance', () => {
  for (const knock of [
    [76, 70, 10, 12],
    [76, 30, 10, 10],
  ]) {
    const pixels = strapScene(knock);
    assert.equal(findBox(pixels, -0.71).state, 'uncertain');
    const { confirmed, last } = guidedLock(pixels, { px: 96, py: 54 });
    assert.ok(confirmed.box, knock.join(','));
    assert.equal(last, 'aligned', knock.join(','));
  }
});

test('a confirmed lock ignores a competing distractor and clears on loss', () => {
  const pixels = competingCubeAndSquare();
  const lock = createAssistedLock();
  const confirmed = lock.confirm(pixels, -0.71, { px: 73, py: 57 });
  assert.ok(confirmed.box);
  assert.ok(confirmed.box.x < -0.2);
  const history = [];
  let last = 'uncertain';
  for (const time of [0, 100, 200]) {
    const tracked = lock.track(pixels, -0.71);
    assert.ok(tracked.box);
    assert.ok(tracked.box.x < -0.2);
    last = decision(history, tracked, time);
  }
  assert.equal(last, 'left');

  const moved = scene([]);
  paintRect(moved, 110, 42, 30, 30, 20);
  paintRect(moved, 103, 72, 44, 8, 20);
  assert.equal(lock.track(moved, -0.71).state, 'retap');
  assert.equal(lock.locked, false);

  const again = createAssistedLock();
  again.confirm(pixels, -0.71, { px: 73, py: 57 });
  assert.equal(again.track(scene([]), -0.71).state, 'retap');
});

test('reselect clears a lock and a new tap can confirm again', () => {
  const pixels = scene([[84, 50, 24, 18, 20]]);
  const lock = createAssistedLock();
  assert.ok(lock.confirm(pixels, -0.71, { px: 96, py: 59 }).box);
  lock.clear();
  assert.equal(lock.locked, false);
  assert.equal(lock.track(pixels, -0.71).state, 'tap');
  assert.ok(lock.confirm(pixels, -0.71, { px: 96, py: 59 }).box);
});

test('tap mapping handles mirror, letterboxing and cover crop', () => {
  const contain = mapDisplayTap(50, 120, {
    left: 10,
    top: 20,
    width: 200,
    height: 200,
    videoWidth: 640,
    videoHeight: 480,
    mirrored: true,
    objectFit: 'contain',
  });
  // 200x200 view of 640x480 contain: scale 200/640, letterbox 25px top and bottom.
  // Mirrored x: visual 40px from view left → unmirrored 160 → video x = 512.
  // Visual y 100 is 75px into the drawn video → video y = 240.
  assert.ok(contain);
  assert.equal(Math.round(contain.x), 512);
  assert.equal(Math.round(contain.y), 240);

  const letterbox = mapDisplayTap(110, 25, {
    left: 10,
    top: 20,
    width: 200,
    height: 200,
    videoWidth: 640,
    videoHeight: 480,
    mirrored: true,
    objectFit: 'contain',
  });
  assert.equal(letterbox, null);

  const cover = mapDisplayTap(110, 120, {
    left: 10,
    top: 20,
    width: 200,
    height: 200,
    videoWidth: 640,
    videoHeight: 480,
    mirrored: false,
    objectFit: 'cover',
  });
  // cover scale 200/480, drawn width > view, crop sides.
  assert.ok(cover);
  assert.ok(cover.x > 0 && cover.x < 640);
  assert.equal(Math.round(cover.y), 240);

  const tracking = { m: { x: 320, y: 300 }, u: { x: 1, y: 0 }, v: { x: 0, y: 1 }, d: 64 };
  const crop = videoPointToCrop({ x: 320, y: 210 }, tracking);
  assert.equal(Math.round(crop.px), 96);
  assert.equal(Math.round(crop.py), 71);
});

function mockDetectorCanvas() {
  if (globalThis.document?.createElement) return;
  globalThis.document = {
    createElement() {
      const canvas = {
        width: 192,
        height: 144,
        getContext() {
          return {
            resetTransform() {},
            clearRect() {},
            setTransform() {},
            drawImage(video) {
              canvas.pixels = video.pixels;
            },
            getImageData() {
              return { data: canvas.pixels };
            },
          };
        },
      };
      return canvas;
    },
  };
}

function videoFrame(pixels) {
  return { videoWidth: 640, videoHeight: 480, pixels };
}

function faceLandmarks() {
  const face = [];
  face[468] = { x: (320 - 46) / 640, y: 300 / 480 };
  face[473] = { x: (320 + 46) / 640, y: 300 / 480 };
  return face;
}

function cropPixels({ square = false, shift = 0 } = {}) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  for (let i = 0; i < 192 * 144; i++) pixels.set([187, 187, 187, 255], i * 4);
  if (!square) return pixels;
  const left = 83 + shift;
  for (let y = 48; y < 74; y++) {
    for (let x = left; x < left + 26; x++) pixels.set([20, 20, 20, 255], (y * 192 + x) * 4);
  }
  return pixels;
}

test('a pending tap does not survive face loss to authorize a later box', () => {
  mockDetectorCanvas();
  for (const shift of [0, 12]) {
    const detect = createDetector();
    const history = [];
    const face = faceLandmarks();
    const empty = videoFrame(cropPixels());
    assert.equal(detect(empty, face, history, 0).state, 'tap');
    detect.tap({ x: 320 + shift * (92 / 64), y: 156 });
    assert.equal(detect(empty, null, history, 100).state, 'face');
    const later = videoFrame(cropPixels({ square: true, shift }));
    const states = [200, 300, 400].map((time) => detect(later, face, history, time).state);
    assert.equal(states.includes('aligned') || states.includes('left') || states.includes('right'), false, states);
    assert.equal(detect.locked(), false);
    assert.ok(states.every((state) => state === 'tap' || state === 'tapmiss'), states);
  }
});
