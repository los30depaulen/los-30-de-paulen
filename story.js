(function () {
  'use strict';

  const dialog = document.getElementById('surprise-dialog');
  const progress = document.getElementById('story-progress');
  const fill = progress?.querySelector('.story-segment-fill');
  if (!dialog || !fill) return;

  const pauses = new Set();
  let story = null;
  let frame = null;
  let gesture = null;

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
    gesture = null;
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

  dialog.addEventListener('touchstart', (event) => {
    gesture = null;
    if (!dialog.open || !story) return;
    pause('touch');
    if (event.touches.length !== 1) return;
    const { identifier, clientX, clientY } = event.touches[0];
    if (interactive(event.target, clientY)) return;
    gesture = { identifier, x: clientX, y: clientY };
  }, { passive: true });

  dialog.addEventListener('touchmove', (event) => {
    if (event.touches.length !== 1) gesture = null;
    const touch = event.touches[0];
    if (gesture && touch?.identifier === gesture.identifier && event.cancelable && isDownSwipe(touch, 8)) {
      event.preventDefault();
    }
  }, { passive: false });

  dialog.addEventListener('touchend', (event) => {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture?.identifier);
    const close = event.touches.length === 0 && touch && isDownSwipe(touch, 65);
    gesture = null;
    if (close) closeStory(performance.now());
    if (event.touches.length === 0) resume('touch');
  }, { passive: true });

  dialog.addEventListener('touchcancel', () => {
    gesture = null;
    resume('touch');
  }, { passive: true });

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clear();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause('hidden');
    else resume('hidden');
  });

  window.PaulenStories = Object.freeze({ present, pause, resume, clear });
})();
