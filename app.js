import { createCamera } from './camera.js';
import { createDetector, mapDisplayTap } from './detector.js';

const $ = (id) => document.getElementById(id);
const video = $('video'),
  guide = $('guide'),
  stage = $('stage'),
  button = $('camera'),
  tapTarget = $('tapTarget'),
  reselect = $('reselect');
const ctx = guide.getContext('2d');
const copy = {
  off: ['○', 'המצלמה כבויה', 'Camera off'],
  permission: ['⋯', 'ממתין לגישה למצלמה', 'Waiting for camera permission'],
  modelwait: ['⋯', 'טוען את המודל', 'Loading the model'],
  face: ['◎', 'הבט ישר למצלמה', 'Look straight at the camera'],
  stalled: ['⋯', 'ממתין לתמונה מהמצלמה', 'Waiting for camera frames'],
  uncertain: [
    '?',
    'אין ודאות. הבט ישר וודא ששתי העיניים וכל הבית בתמונה',
    'Unsure. Keep both eyes and the whole box in view.',
  ],
  nobox: ['?', 'לא זוהתה תפילין', 'No tefillin box detected'],
  tap: ['☝', 'הקש על בית התפילין בתמונה', 'Tap the tefillin box in the picture'],
  tapmiss: ['☝', 'לא זוהה בית במקום שהוקש. נסה שוב', 'No box found at that tap. Try again.'],
  retap: ['☝', 'המעקב אבד. הקש שוב על הבית', 'Tracking lost. Tap the box again.'],
  aligned: ['✓', 'ממורכז לרוחב בלבד', 'Centered left to right only'],
  left: ['←', 'הזז שמאלה', 'Move left (as shown in the mirror)'],
  right: ['→', 'הזז ימינה', 'Move right (as shown in the mirror)'],
  denied: ['!', 'הגישה למצלמה לא אושרה', 'Camera permission denied. Check Chrome’s site permissions.'],
  host: [
    '!',
    'הדף הזה לא יכול להפעיל מצלמה',
    'Camera blocked here. Use a top-level HTTPS page in Chrome.',
  ],
  error: ['!', 'לא ניתן להפעיל את המצלמה', 'Camera unavailable. Check that it isn’t in use.'],
  webgl: [
    '!',
    'הדפדפן לא תומך בעיבוד הווידאו כאן',
    'Video processing needs WebGL. Try Chrome with graphics acceleration on.',
  ],
  model: [
    '!',
    'לא ניתן לטעון את המודל',
    'Could not load the model. Check your connection and try again.',
  ],
};
function show(key) {
  if ($('readout').dataset.state === key) return;
  $('readout').dataset.state = key;
  [$('symbol').textContent, $('stateHe').textContent, $('stateEn').textContent] = copy[key];
}

function render(state, tracking) {
  const active = camera.active;
  if (button.getAttribute('aria-pressed') !== String(active)) {
    button.setAttribute('aria-pressed', String(active));
    $('buttonHe').textContent = active ? 'כבה מצלמה' : 'הפעל מצלמה';
    $('buttonEn').textContent = active ? 'Stop camera' : 'Start camera';
  }
  const preview = video.readyState >= 2 && active;
  if ($('placeholder').hidden !== preview) $('placeholder').hidden = preview;
  const canTap = preview && ['tap', 'tapmiss', 'retap', 'uncertain', 'left', 'right', 'aligned'].includes(state);
  tapTarget.hidden = !canTap;
  reselect.hidden = !active || !['left', 'right', 'aligned', 'uncertain', 'retap', 'tapmiss'].includes(state);
  if (!active) stage.style.removeProperty('aspect-ratio');
  if (
    preview &&
    (guide.width !== video.videoWidth || guide.height !== video.videoHeight || !stage.style.aspectRatio)
  ) {
    guide.width = video.videoWidth;
    guide.height = video.videoHeight;
    stage.style.aspectRatio = guide.width + ' / ' + guide.height;
  }
  draw(tracking, state);
  show(state);
}

export function draw(t, state) {
  ctx.resetTransform();
  ctx.clearRect(0, 0, guide.width, guide.height);
  if (!t) return;
  const { m, u, v, d, top, box } = t,
    radius = Math.max(2.5, Math.min(6, d * 0.032));
  // Draw in the eye frame, with the origin between the eyes and x along the eye line.
  ctx.setTransform(u.x, u.y, v.x, v.y, m.x, m.y);
  ctx.strokeStyle = '#f4fff7';
  ctx.lineWidth = Math.max(1.5, radius * 0.53);
  ctx.setLineDash([radius * 1.35, radius]);
  ctx.beginPath();
  const gap = radius * 1.5;
  // Leave room for the lighter base, which can extend beyond the darkest patch.
  const padding = box ? Math.max(radius, Math.min(box.width, box.height) * 0.17) : 0;
  const guideTop = box ? Math.max(top - 0.1 * d, box.y + box.height / 2 + padding + gap) : top - 0.1 * d;
  ctx.moveTo(0, guideTop);
  ctx.lineTo(0, 0.58 * d);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#fcfffd';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, 2 * Math.PI);
  ctx.fill();
  if (!box) return;

  // Leave the detected patch visible. The box and arrow follow the head tilt.
  // Color appears only after a confirmed tap. White means the lock is still settling.
  const color = { aligned: '#76ffae', left: '#ffdf71', right: '#ffdf71' }[state] ?? '#f4fff7';
  const halfWidth = box.width / 2 + padding;
  const halfHeight = box.height / 2 + padding;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, radius * 0.63);
  ctx.strokeRect(box.x - halfWidth, box.y - halfHeight, 2 * halfWidth, 2 * halfHeight);
  if (state !== 'left' && state !== 'right') return;

  // Point toward the midline in camera coordinates. CSS mirrors the whole guide.
  const direction = -Math.sign(box.x);
  const start = box.x + direction * (halfWidth + gap);
  const tip = start + direction * 5 * radius;
  const tail = tip - direction * 2 * radius;
  ctx.beginPath();
  ctx.moveTo(start, box.y);
  ctx.lineTo(tip, box.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tip, box.y);
  ctx.lineTo(tail, box.y - radius * 1.4);
  ctx.lineTo(tail, box.y + radius * 1.4);
  ctx.closePath();
  ctx.fill();
}

const camera = createCamera(video, createDetector(), render);
button.addEventListener('click', () => (camera.active ? camera.stop() : camera.start()));

function viewLayout() {
  const rect = stage.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    mirrored: true,
    objectFit: getComputedStyle(video).objectFit || 'contain',
  };
}

function handleTap(event) {
  if (!camera.active || video.readyState < 2) return;
  const state = $('readout').dataset.state;
  if (!['tap', 'tapmiss', 'retap', 'uncertain', 'left', 'right', 'aligned'].includes(state)) return;
  const point = mapDisplayTap(event.clientX, event.clientY, viewLayout());
  if (!point) return;
  camera.tap(point);
}

tapTarget.addEventListener('pointerup', handleTap);
reselect.addEventListener('click', () => camera.clearLock());
window.addEventListener('pagehide', () => camera.stop());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) camera.stop();
});

// Share the public address even in a local preview or when opened with tracking parameters.
const invitation =
  'נסו את האפליקציה למרכוז תפילין של ראש בעזרת מצלמת הטלפון.\nhttps://orenda.github.io/tefillin-alignment/';
const share = $('share');
share.href = 'https://wa.me/?text=' + encodeURIComponent(invitation);
share.addEventListener('click', () => camera.stop());

const install = $('install');
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  install.hidden = false;
});
install.addEventListener('click', async () => {
  const prompt = installPrompt;
  installPrompt = null;
  install.hidden = true;
  if (prompt) await prompt.prompt();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  install.hidden = true;
});

const offlineCopy = {
  ready: ['מוכן לשימוש ללא אינטרנט', 'Ready to use offline'],
  update: [
    'עדכון מוכן. סגור את כל הלשוניות של האפליקציה ופתח מחדש.',
    'Update ready. Close all app tabs and reopen.',
  ],
  failed: [
    'הכנה לשימוש ללא אינטרנט לא הושלמה. פתח שוב עם חיבור לאינטרנט.',
    'Offline setup incomplete. Reopen this page while online.',
  ],
  unsupported: [
    'שימוש ללא אינטרנט אינו זמין בדפדפן הזה.',
    'Offline use is not available in this browser.',
  ],
};
function offlineState(state) {
  $('offline').dataset.state = state;
  [$('offlineHe').textContent, $('offlineEn').textContent] = offlineCopy[state];
}
async function setupOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    offlineState('unsupported');
    return;
  }
  const workers = navigator.serviceWorker;
  try {
    const reg = await workers.register('./sw.js', { scope: './', updateViaCache: 'none' });
    const updateStatus = () => {
      if (reg.waiting && workers.controller) offlineState('update');
      else if (workers.controller && reg.active) offlineState('ready');
    };
    const watch = (worker) =>
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'redundant' && !reg.active) offlineState('failed');
        else updateStatus();
      });
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    workers.addEventListener('controllerchange', updateStatus);
    updateStatus();
  } catch (error) {
    console.error(error);
    offlineState('failed');
  }
}
setupOffline();
