(function () {
  'use strict';

  const dialog = document.getElementById('surprise-dialog');
  const progress = document.getElementById('story-progress');
  const fill = progress?.querySelector('.story-segment-fill');
  if (!dialog || !fill) return;

  const pauses = new Set();
  const root = document.documentElement;
  const viewport = window.visualViewport;
  let story = null;
  let frame = null;
  let gesture = null;
  let touchTimeout;
  let scrollPosition = null;

  function isZoomed() {
    return Math.abs((viewport?.scale ?? 1) - 1) > 0.01;
  }

  function syncViewport() {
    if (!dialog.open || !viewport) return;
    const zoomed = isZoomed();
    dialog.classList.toggle('is-zoomed', zoomed);
    // Keep the existing layout while the reader is panning a magnified view.
    if (zoomed || viewport.height <= 0) return;
    dialog.style.setProperty('--story-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
    dialog.style.setProperty('--story-viewport-height', `${Math.ceil(viewport.height)}px`);
  }

  function unlockViewport() {
    if (!scrollPosition) return;
    const { x, y } = scrollPosition;
    scrollPosition = null;
    viewport?.removeEventListener('resize', syncViewport);
    viewport?.removeEventListener('scroll', syncViewport);
    dialog.classList.remove('is-zoomed');
    dialog.style.removeProperty('--story-viewport-top');
    dialog.style.removeProperty('--story-viewport-height');
    root.classList.remove('is-story-open');
    root.style.removeProperty('--story-scroll-offset');
    window.scrollTo({ left: x, top: y, behavior: 'instant' });
  }

  function open() {
    if (dialog.open) return;
    if (!scrollPosition) {
      scrollPosition = { x: window.scrollX, y: Math.max(0, window.scrollY) };
      root.style.setProperty('--story-scroll-offset', `${-scrollPosition.y}px`);
      root.classList.add('is-story-open');
      viewport?.addEventListener('resize', syncViewport);
      viewport?.addEventListener('scroll', syncViewport);
    }
    try { dialog.showModal(); }
    catch (error) {
      unlockViewport();
      throw error;
    }
    syncViewport();
    requestAnimationFrame(syncViewport);
  }

  function updateClock(time) {
    if (story?.startedAt == null) return;
    story.elapsed = Math.min(story.duration, story.elapsed + Math.max(0, time - story.startedAt));
    story.startedAt = time;
  }

  function stop(time) {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (!story) return;
    updateClock(time);
    story.startedAt = null;
  }

  function render(time, force = false) {
    if (!story) return;
    const video = story.video;
    const fraction = video
      ? Number.isFinite(video.duration) && video.duration > 0
        ? Math.max(0, Math.min(1, video.currentTime / video.duration)) : 0
      : story.elapsed / story.duration;
    fill.style.transform = `scaleX(${fraction})`;

    const percent = Math.floor(fraction * 100);
    if (force || (percent !== story.ariaPercent && time - story.ariaTime >= 500)) {
      progress.setAttribute('aria-valuenow', String(percent));
      story.ariaPercent = percent;
      story.ariaTime = time;
    }
  }

  function available() {
    return story && dialog.open && !document.hidden && !pauses.size &&
      (!story.video || dialog.contains(story.video));
  }

  function closeStory(time) {
    stop(time);
    story = null;
    if (dialog.open) dialog.close();
  }

  function clear() {
    stop(performance.now());
    story = null;
    clearTouch();
    pauses.clear();
    fill.style.transform = 'scaleX(0)';
    progress.setAttribute('aria-valuenow', '0');
  }

  function schedule(time) {
    if (!available() || frame !== null) return;
    const video = story.video;
    if (video ? video.ended : story.elapsed >= story.duration) {
      render(time, true);
      closeStory(time);
      return;
    }
    if (video && (video.paused || video.seeking || video.readyState < video.HAVE_FUTURE_DATA)) return;
    story.startedAt = video ? null : time;
    frame = requestAnimationFrame(tick);
  }

  function tick(time) {
    frame = null;
    if (!available()) {
      stop(time);
      return;
    }
    updateClock(time);
    render(time);
    schedule(time);
  }

  function pause(reason) {
    if (!reason) return;
    pauses.add(reason);
    const time = performance.now();
    stop(time);
    render(time);
  }

  function resume(reason) {
    if (reason) pauses.delete(reason);
    schedule(performance.now());
  }

  function present({ duration = 8000 } = {}) {
    if (!dialog.open) return;
    const time = performance.now();
    stop(time);
    story = {
      duration: Number.isFinite(duration) && duration > 0 ? duration : 8000,
      video: dialog.querySelector('#story-media video'),
      elapsed: 0,
      startedAt: null,
      ariaTime: -Infinity,
      ariaPercent: -1
    };
    render(time, true);
    schedule(time);
  }

  function updateVideo(event) {
    if (!story?.video || !dialog.open || event.target !== story.video) return;
    const time = performance.now();
    if (['pause', 'waiting', 'seeking', 'ended', 'error'].includes(event.type)) stop(time);
    render(time, event.type === 'ended' || event.type === 'seeked');
    if (event.type !== 'waiting' && event.type !== 'error') schedule(time);
  }

  for (const event of ['loadedmetadata', 'durationchange', 'play', 'playing', 'pause', 'waiting', 'seeking', 'seeked', 'timeupdate', 'ended', 'error']) {
    dialog.addEventListener(event, updateVideo, true);
  }

  function interactive(target, y) {
    if (!(target instanceof Element)) return false;
    if (target.closest('button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return true;
    const video = target.closest('video');
    // Let users drag the video itself without intercepting the native seek bar.
    return Boolean(video?.controls && y >= video.getBoundingClientRect().bottom - 56);
  }

  function isDownSwipe(touch, minimum) {
    const dx = Math.abs(touch.clientX - gesture.x);
    const dy = touch.clientY - gesture.y;
    return dy >= minimum && dy > dx * 1.3;
  }

  function clearTouch() {
    gesture = null;
    clearTimeout(touchTimeout);
    resume('touch');
  }

  dialog.addEventListener('touchstart', (event) => {
    clearTouch();
    if (!dialog.open || !story || isZoomed() || event.touches.length !== 1) return;
    const { identifier, clientX, clientY } = event.touches[0];
    if (interactive(event.target, clientY)) return;
    gesture = { identifier, x: clientX, y: clientY };
    pause('touch');
    // The browser can take over a touch when its interface moves or opens.
    touchTimeout = setTimeout(clearTouch, 10000);
  }, { passive: true });

  dialog.addEventListener('touchmove', (event) => {
    if (isZoomed() || event.touches.length !== 1) clearTouch();
    const touch = event.touches[0];
    if (gesture && touch?.identifier === gesture.identifier && event.cancelable && isDownSwipe(touch, 8)) {
      event.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('touchend', (event) => {
    if (!gesture) return;
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture.identifier);
    const close = event.touches.length === 0 && !isZoomed() && touch && isDownSwipe(touch, 65);
    if (close) closeStory(performance.now());
    if (event.touches.length === 0 || touch) clearTouch();
  }, { capture: true, passive: true });

  document.addEventListener('touchcancel', clearTouch, { capture: true, passive: true });
  window.addEventListener('blur', clearTouch);

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clear();
    unlockViewport();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause('hidden');
      clearTouch();
    } else {
      syncViewport();
      resume('hidden');
    }
  });

  window.PaulenStories = Object.freeze({ open, present, pause, resume, clear });
})();
