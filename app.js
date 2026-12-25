import { createCamera } from './camera.js';
import { createDetector } from './detector.js';

const $ = (id) => document.getElementById(id);
const video = $('video'),
  guide = $('guide'),
  stage = $('stage'),
  button = $('camera');
const ctx = guide.getContext('2d');
const copy = {
  off: ['○', 'המצלמה כבויה', 'Camera off'],
  permission: ['⋯', 'ממתין לגישה למצלמה', 'Waiting for camera permission'],
  modelwait: ['⋯', 'טוען את המודל', 'Loading the model'],
  face: ['◎', 'הבט ישר למצלמה', 'Look straight at the camera'],
  stalled: ['⋯', 'ממתין לתמונה מהמצלמה', 'Waiting for camera frames'],
  uncertain: [
    '?',
    'אין ודאות. הישאר יציב ובדוק את התאורה',
    'Unsure. Hold still and check the lighting.',
  ],
  nobox: ['?', 'לא זוהתה תפילין', 'No tefillin box detected'],
  aligned: ['✓', 'מיושר', 'Aligned'],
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

function draw(t, state) {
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
  ctx.moveTo(0, top - 0.1 * d);
  ctx.lineTo(0, 0.58 * d);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#fcfffd';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, 2 * Math.PI);
  ctx.fill();
  if (!box || state === 'uncertain') return;
  ctx.strokeStyle = ctx.fillStyle = state === 'aligned' ? '#76ffae' : '#ffdf71';
  ctx.lineWidth = Math.max(2, radius * 0.63);
  ctx.beginPath();
  ctx.arc(box.x, box.y, radius * 1.6, 0, 2 * Math.PI);
  ctx.stroke();
  if (state === 'aligned') return;
  const wing = Math.min(d * 0.09, Math.abs(box.x) * 0.5);
  const tail = Math.sign(box.x) * wing;
  ctx.beginPath();
  ctx.moveTo(box.x, box.y);
  ctx.lineTo(0, box.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, box.y);
  ctx.lineTo(tail, box.y - wing * 0.6);
  ctx.lineTo(tail, box.y + wing * 0.6);
  ctx.closePath();
  ctx.fill();
}

const camera = createCamera(video, createDetector(), render);
button.addEventListener('click', () => (camera.active ? camera.stop() : camera.start()));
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
