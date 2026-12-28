const vendor = new URL('./vendor/', import.meta.url);

async function loadModel() {
  const { FaceLandmarker, FilesetResolver } = await import('./vendor/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', vendor).href);
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('face_landmarker.task', vendor).href, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  });
}

function release(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function createCamera(video, detect, render) {
  let session = null;
  let modelPromise;

  function stop(state = 'off') {
    if (session) cancelAnimationFrame(session.frame);
    if (session) detect.reset?.(session.history);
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
    function frame(now) {
      if (current !== session) return;
      if (video.readyState >= 2 && video.currentTime !== lastFrame && now - lastTime >= 80) {
        stalled = false;
        lastTime = now;
        lastFrame = video.currentTime;
        try {
          const result = model.detectForVideo(video, now);
          const [face] = result.faceLandmarks;
          const matrix = result.facialTransformationMatrixes?.[0];
          const { state, tracking } = detect(video, face, current.history, now, { matrix });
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
        current.history.length = 0;
        current.history.session = null;
        detect.reset?.(current.history);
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
    const current = { history: [], frame: 0 };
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
  return {
    start,
    stop,
    get active() {
      return session !== null;
    },
  };
}
