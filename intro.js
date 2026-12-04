(function () {
  'use strict';

  const splash = document.getElementById('splash');
  const scene = splash?.querySelector('.splash-content');
  if (!scene) return;

  const video = scene.querySelector('.splash-video');
  const sound = splash.querySelector('.splash-sound');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const revealTime = 7.75;
  const finalHold = 950;
  const staticHold = 1400;
  const blockedHold = 4200;
  const playbackTimeout = 4200;
  let active;
  let wantsSound = true;

  function syncSound(run) {
    if (!sound) return;
    sound.hidden = run?.phase !== 'playing' && run?.phase !== 'blocked';
    sound.textContent = video && !video.muted ? 'Silenciar' : 'Activar sonido';
  }

  function disconnect(run) {
    run.listeners?.abort();
    cancelAnimationFrame(run.frame);
    clearTimeout(run.timer);
    clearTimeout(run.watchdog);
  }

  function stop() {
    if (active) disconnect(active);
    active = undefined;
    video?.pause();
    syncSound();
  }

  function finishAfter(run, delay) {
    run.timer = setTimeout(() => {
      if (active !== run) return;
      stop();
      run.onFinish?.();
    }, delay);
  }

  function showStatic(run, blocked = false) {
    if (active !== run || run.phase === 'static') return;
    disconnect(run);
    run.phase = blocked ? 'blocked' : 'static';
    video?.pause();
    scene.classList.remove('has-video', 'is-preparing', 'is-revealing');
    scene.classList.add('is-complete');
    syncSound(run);
    finishAfter(run, blocked ? blockedHold : staticHold);
  }

  function reveal(run) {
    if (active !== run || run.revealed) return;
    run.revealed = true;
    scene.classList.remove('is-preparing');
    scene.classList.add('is-revealing');
  }

  function checkTime(run) {
    const threshold = Number.isFinite(video.duration)
      ? Math.min(revealTime, Math.max(0, video.duration - 1))
      : revealTime;
    if (video.currentTime >= threshold) reveal(run);
  }

  function followFrames(run) {
    checkTime(run);
    if (!run.revealed && active === run && run.phase === 'playing') {
      run.frame = requestAnimationFrame(() => followFrames(run));
    }
  }

  function watchProgress(run) {
    clearTimeout(run.watchdog);
    run.watchdog = setTimeout(() => showStatic(run), playbackTimeout);
  }

  function startPlayback(run) {
    video.play()?.catch((error) => {
      if (active !== run) return;
      if (error.name === 'NotAllowedError' && !video.muted) {
        // Browsers that require a gesture can still show the intro in silence.
        // Keep the sound preference so a later replay can start with audio.
        video.muted = true;
        syncSound(run);
        startPlayback(run);
      } else {
        showStatic(run, error.name === 'NotAllowedError' && Boolean(sound));
      }
    });
  }

  function play(onFinish) {
    stop();
    const run = { onFinish, phase: 'loading', latestTime: 0 };
    active = run;
    scene.classList.remove('has-video', 'is-preparing', 'is-revealing', 'is-complete');
    if (motion.matches || !video || video.error) {
      showStatic(run);
      return;
    }

    scene.classList.add('has-video', 'is-preparing');
    video.muted = !wantsSound;
    video.loop = false;
    if (video.currentTime !== 0) video.currentTime = 0;
    run.listeners = new AbortController();
    const options = { signal: run.listeners.signal };
    video.addEventListener('playing', () => {
      if (active !== run) return;
      run.phase = 'playing';
      syncSound(run);
      watchProgress(run);
      cancelAnimationFrame(run.frame);
      followFrames(run);
    }, options);
    video.addEventListener('timeupdate', () => {
      if (active !== run || run.phase !== 'playing') return;
      if (video.currentTime > run.latestTime) {
        run.latestTime = video.currentTime;
        watchProgress(run);
      }
      checkTime(run);
    }, options);
    video.addEventListener('ended', () => {
      if (active !== run || !video.ended) return;
      reveal(run);
      disconnect(run);
      run.phase = 'ended';
      syncSound(run);
      finishAfter(run, finalHold);
    }, options);
    video.addEventListener('error', () => showStatic(run), options);

    watchProgress(run);
    startPlayback(run);
  }

  sound?.addEventListener('click', (event) => {
    event.stopPropagation();
    const run = active;
    if (run?.phase === 'blocked') {
      wantsSound = true;
      play(run.onFinish);
      return;
    }
    if (run?.phase !== 'playing') return;
    wantsSound = video.muted;
    video.muted = !wantsSound;
    syncSound(run);
    if (wantsSound) {
      // Start the soundtrack from its first beat when sound is enabled.
      run.revealed = false;
      run.latestTime = 0;
      scene.classList.remove('is-revealing');
      scene.classList.add('is-preparing');
      video.currentTime = 0;
      watchProgress(run);
      cancelAnimationFrame(run.frame);
      followFrames(run);
      startPlayback(run);
    }
  });

  function respectMotion() {
    if (motion.matches && active) showStatic(active);
  }

  if (typeof motion.addEventListener === 'function') motion.addEventListener('change', respectMotion);
  else motion.addListener(respectMotion);

  syncSound();
  window.PaulenIntro = Object.freeze({ play, stop });
})();
