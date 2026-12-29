import { findBox, decision, proposeBox } from '../detector.js';

function scene(rectangles, background = 170) {
  const pixels = new Uint8ClampedArray(192 * 144 * 4);
  function paint(x, y, width, height, shade, alpha = 255) {
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) {
        const noise = ((col * 7 + row * 13) % 9) - 4;
        pixels.set([shade + noise, shade + noise, shade + noise, alpha], (row * 192 + col) * 4);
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
      pixels.set([shade + noise, shade + noise, shade + noise, 255], (row * 192 + col) * 4);
    }
  }
  return pixels;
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

function run(pixels) {
  const proposal = proposeBox(pixels, -0.71);
  const result = findBox(pixels, -0.71);
  const history = [];
  const last = [0, 100, 200].map((time) => decision(history, result, time))[2];
  return {
    proposed: Boolean(proposal.box),
    verified: Boolean(result.box),
    last,
    state: result.state ?? last,
    guided: ['aligned', 'left', 'right'].includes(last),
  };
}

const positives = [
  ['cube centered', scene([[86, 56, 20, 20, 20]]), 'aligned'],
  ['cube left', scene([[74, 56, 20, 20, 20]]), 'left'],
  ['cube right', scene([[98, 56, 20, 20, 20]]), 'right'],
  [
    'strap box',
    scene([
      [0, 52, 192, 8, 21],
      [76, 30, 40, 48, 20],
      [82, 44, 28, 3, 130],
      [70, 74, 52, 8, 20],
    ]),
    'aligned',
  ],
];

const negatives = [
  ['centered oval', ellipseScene(96, 62, 15, 11)],
  ['round', ellipseScene(96, 62, 13, 13)],
  ['hair ellipse', ellipseScene(96, 62, 18, 10, 25)],
  ['large oval', ellipseScene(93, 60, 29, 22)],
  ['frac oval', hardRaster((x, y) => ((x - 95.5) / 10) ** 2 + ((y - 61.5) / 7) ** 2 <= 1)],
  ['dome', hardRaster((x, y) => y <= 74 && ((x - 96) / 16) ** 2 + ((74 - y) / 20) ** 2 <= 1)],
  ['strap', scene([[94, 27, 4, 86, 25]])],
  [
    'competing',
    scene([
      [86, 60, 20, 20, 12],
      [115, 54, 18, 18, 22],
    ]),
  ],
  ['empty', scene([])],
];

console.log('POSITIVES');
let missed = 0;
for (const [name, pixels, expected] of positives) {
  const row = run(pixels);
  if (row.last !== expected) missed++;
  console.log(name, row);
}

console.log('NEGATIVES');
let falseGuide = 0,
  falseVerified = 0;
for (const [name, pixels] of negatives) {
  const row = run(pixels);
  if (row.guided) falseGuide++;
  if (row.verified) falseVerified++;
  console.log(name, row);
}

let ovalProposed = 0,
  ovalVerified = 0,
  ovalGuided = 0,
  ovalTotal = 0;
for (let w = 16; w <= 60; w += 2) {
  for (let h = 16; h <= 60; h += 2) {
    ovalTotal++;
    const row = run(ellipseScene(96, 62, w / 2, h / 2));
    if (row.proposed) ovalProposed++;
    if (row.verified) ovalVerified++;
    if (row.guided) ovalGuided++;
  }
}

console.log('\nmissed positives', missed);
console.log('false verified', falseVerified);
console.log('false guidance', falseGuide);
console.log('oval sweep', { ovalTotal, ovalProposed, ovalVerified, ovalGuided });
