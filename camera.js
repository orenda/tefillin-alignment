const vendor = new URL('./vendor/', import.meta.url);

async function loadModel() {
  const { FaceLandmarker, FilesetResolver } = await import('./vendor/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', vendor).href);
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('face_landmarker.task', vendor).href, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
  });
}

function release(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function createCamera(video, detect, render) {
  let session = null;
  let modelPromise;

  function stop(state = 'off') {
    if (session) {
      cancelAnimationFrame(session.frame);
      session.assist = null;
      session.stalled = true;
    }
    detect.clear?.();
    session = null;
    release(video.srcObject);
    video.pause();
    video.srcObject = null;
    render(state);
  }

  function run(current, model) {
    let lastTime = -Infinity;
    let stalled = false;
    let lastFrame = -1;
    current.stalled = false;
    function frame(now) {
      if (current !== session) return;
      if (video.readyState >= 2 && video.currentTime !== lastFrame && now - lastTime >= 80) {
        stalled = false;
        current.stalled = false;
        lastTime = now;
        lastFrame = video.currentTime;
        try {
          const [face] = model.detectForVideo(video, now).faceLandmarks;
          const assist = current.assist;
          current.assist = null;
          const { state, tracking } = detect(video, face, current.history, now, assist);
          current.state = state;
          render(state, tracking);
        } catch (error) {
          modelPromise = null;
          stop(/webgl|activeTexture/i.test(String(error)) ? 'webgl' : 'model');
          try {
            model.close();
          } catch {
            /* The graphics context may already be gone. */
          }
          return;
        }
      } else if (!stalled && now - lastTime > 500) {
        // Never leave a previous alignment visible on a frozen camera feed.
        stalled = true;
        current.stalled = true;
        current.assist = null;
        current.history.length = 0;
        detect.clear?.();
        current.state = 'stalled';
        render('stalled');
      }
      current.frame = requestAnimationFrame(frame);
    }
    current.frame = requestAnimationFrame(frame);
  }

  async function start() {
    if (session || document.hidden) return;
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices ||
      (policy && !policy.allowsFeature('camera'))
    ) {
      return stop('host');
    }
    // A late permission grant or model load belongs only to the session that requested it.
    const current = { history: [], frame: 0, assist: null, stalled: false, state: 'permission' };
    session = current;
    render('permission');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (current !== session) return release(stream);
      stream.getVideoTracks()[0].addEventListener(
        'ended',
        () => {
          if (current === session) stop('error');
        },
        { once: true }
      );
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      if (current === session) stop(error.name === 'NotAllowedError' ? 'denied' : 'error');
      return;
    }
    if (current !== session) return;
    render('modelwait');
    try {
      modelPromise ??= loadModel().catch((error) => {
        modelPromise = null;
        throw error;
      });
      const model = await modelPromise;
      if (current === session) run(current, model);
    } catch {
      if (current === session) stop('model');
    }
  }
  function tap(point) {
    if (!session || session.stalled) return;
    // Accept a tap only while the current frame can still confirm a target.
    if (!['tap', 'tapmiss', 'retap', 'uncertain', 'left', 'right', 'aligned'].includes(session.state))
      return;
    session.assist = { tap: point };
  }

  function clearLock() {
    if (!session) return;
    session.assist = { clear: true };
    session.history.length = 0;
  }

  return {
    start,
    stop,
    tap,
    clearLock,
    get active() {
      return session !== null;
    },
  };
}
