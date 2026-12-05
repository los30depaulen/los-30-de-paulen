(function () {
  'use strict';

  const dialog = document.getElementById('surprise-dialog');
  const host = document.getElementById('story-media');
  const shareButton = document.getElementById('share-button');
  const downloadButton = document.getElementById('download-button');
  if (!dialog || !host || !shareButton || !downloadButton) return;

  const status = document.getElementById('story-media-status') || document.createElement('p');
  if (!status.id) {
    status.id = 'story-media-status';
    shareButton.after(status);
  }
  status.setAttribute('role', 'status');

  const loadingPause = 'story-media-loading';
  const sharingPause = 'story-media-sharing';
  const mimeByExtension = {
    avif: 'image/avif', gif: 'image/gif', jpeg: 'image/jpeg', jpg: 'image/jpeg',
    png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm'
  };
  const loader = document.createElement('img');
  loader.alt = '';
  loader.className = 'story-loader';
  loader.decoding = 'async';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let loadingVisual = null;
  let loaderFailed = false;
  let current = null;
  let shareTask = null;
  let waitingItem = null;

  function setStatus(message = '') {
    status.textContent = message;
    status.hidden = !message;
  }

  function stateLabel(message) {
    const label = document.createElement('p');
    label.className = 'story-loading';
    label.textContent = message;
    label.setAttribute('aria-hidden', 'true');
    return label;
  }

  loader.addEventListener('error', () => {
    loaderFailed = true;
    if (loadingVisual === loader && loader.parentNode === host) {
      loadingVisual = stateLabel(status.textContent);
      loader.replaceWith(loadingVisual);
    }
  });

  function mediaUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, document.baseURI);
      return url.protocol === 'http:' || url.protocol === 'https:' ||
        (url.protocol === 'file:' && location.protocol === 'file:') ? url : null;
    } catch {
      return null;
    }
  }

  function filenameFor(url, source) {
    const basename = (source.filename || url.pathname).split(/[/\\]/).pop();
    const fallback = source.type === 'video' ? 'recuerdo-paulen.mp4' : 'recuerdo-paulen.jpg';
    if (!basename) return fallback;
    try { return decodeURIComponent(basename).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'); }
    catch { return fallback; }
  }

  function sharingUnavailable() {
    if (!window.isSecureContext) {
      return 'Compartir necesita un enlace HTTPS. Con este enlace local puedes usar Descargar.';
    }
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' ||
        typeof File !== 'function') {
      return 'Este navegador no permite compartir archivos. Puedes usar Descargar.';
    }
    return '';
  }

  function updateSharingState() {
    shareButton.disabled = !!shareTask;
    if (current && (shareTask?.item === current || waitingItem === current)) {
      window.PaulenStories?.pause(sharingPause);
    } else {
      window.PaulenStories?.resume(sharingPause);
    }
  }

  function clear() {
    const previous = current;
    current = null;
    clearTimeout(previous?.loadTimeout);
    previous?.request.abort();
    waitingItem = null;
    // A native share sheet may outlive this story. Keep it as the only active
    // share until it closes; aborted file preparation can be discarded now.
    if (shareTask && !shareTask.native) shareTask = null;
    if (previous?.type === 'video') {
      previous.element.pause();
      previous.element.removeAttribute('src');
      previous.element.load();
    }
    host.replaceChildren();
    loadingVisual = null;
    host.hidden = true;
    host.removeAttribute('aria-busy');
    delete dialog.dataset.storyFormat;
    shareButton.hidden = true;
    downloadButton.hidden = true;
    downloadButton.disabled = false;
    status.classList.remove('sr-only');
    setStatus();
    window.PaulenStories?.resume(loadingPause);
    updateSharingState();
  }

  function showFeedback(message, busy) {
    const animate = busy && !reducedMotion.matches && !loaderFailed;
    loadingVisual = animate ? loader : stateLabel(message);
    if (animate && !loader.hasAttribute('src')) loader.src = 'assets/story-loader.webp';
    host.append(loadingVisual);
    host.hidden = false;
    host.setAttribute('aria-busy', String(busy));
    // The live region is outside the busy media container, so loading/error
    // feedback remains available immediately to assistive technology.
    setStatus(message);
    status.classList.add('sr-only');
  }

  function finishLoading() {
    clearTimeout(current?.loadTimeout);
    loadingVisual?.remove();
    loadingVisual = null;
    host.setAttribute('aria-busy', 'false');
    status.classList.remove('sr-only');
    setStatus();
  }

  function showState(message, busy) {
    clear();
    showFeedback(message, busy);
    window.PaulenStories?.pause(loadingPause);
  }

  function show(source) {
    clear();
    if (!source || !['image', 'video'].includes(source.type)) return;
    const url = mediaUrl(source.src);
    if (!url) {
      setStatus('No se ha podido cargar este recuerdo.');
      return;
    }

    const video = source.type === 'video';
    const element = document.createElement(video ? 'video' : 'img');
    const item = {
      element, url, type: source.type, filename: filenameFor(url, source),
      request: new AbortController(), file: null, preparing: null
    };
    current = item;
    if (source.format === 'artwork') dialog.dataset.storyFormat = source.format;
    element.className = video ? 'story-video' : 'story-image';
    // Keep video controls reachable if the browser waits for a tap before
    // preloading metadata, as can happen on a mobile connection.
    element.hidden = !video;
    function fail(message) {
      if (current !== item || item.failed) return;
      item.failed = true;
      finishLoading();
      element.hidden = true;
      shareButton.hidden = true;
      downloadButton.hidden = true;
      item.request.abort();
      waitingItem = null;
      if (shareTask?.item === item && !shareTask.native) shareTask = null;
      updateSharingState();
      setStatus(message);
      window.PaulenStories?.pause(loadingPause);
    }
    element.addEventListener('error', () => fail('No se ha podido cargar este recuerdo.'));
    if (video) {
      element.controls = true;
      element.playsInline = true;
      element.preload = 'metadata';
      element.addEventListener('loadedmetadata', () => {
        if (current !== item || item.failed) return;
        finishLoading();
        element.hidden = false;
      }, { once: true });
      element.setAttribute('aria-label', source.alt || source.title || 'Vídeo del recuerdo');
      const poster = mediaUrl(source.poster);
      if (poster) element.poster = poster.href;
    } else {
      element.alt = source.alt || source.title || 'Imagen del recuerdo';
      element.decoding = 'async';
      if (url.origin !== location.origin && url.protocol === 'https:') element.crossOrigin = 'anonymous';
      window.PaulenStories?.pause(loadingPause);
      element.addEventListener('load', () => {
        if (current !== item || item.failed) return;
        finishLoading();
        element.hidden = false;
        if (source.format !== 'artwork' && /\.(png|webp)$/i.test(item.filename)) {
          const cutout = window.PaulenStoryFraming?.trim(element);
          if (cutout) {
            cutout.className = 'story-cutout';
            cutout.setAttribute('role', 'img');
            cutout.setAttribute('aria-label', element.alt);
            host.replaceChildren(cutout);
          }
        }
        window.PaulenStories?.resume(loadingPause);
        // Get the shareable photo after it is visible. Full videos are only
        // prepared for sharing on request, leaving playback bandwidth free.
        if (!sharingUnavailable()) prepareFile(item).catch(() => {});
      }, { once: true });
      item.loadTimeout = setTimeout(() => {
        fail('La imagen está tardando demasiado. Cierra y vuelve a intentarlo.');
        element.removeAttribute('src');
      }, 25000);
    }
    showFeedback('Abriendo tu sorpresa…', true);
    host.append(element);
    shareButton.hidden = false;
    downloadButton.hidden = false;
    element.src = url.href;
  }

  async function download(item) {
    if (!item.file && item.url.origin !== location.origin) {
      setStatus('Preparando la descarga…');
      try {
        await prepareFile(item);
      } catch {
        if (current === item && dialog.open) setStatus('No se ha podido preparar el archivo. Inténtalo de nuevo.');
        return;
      }
      if (current !== item || !dialog.open) return;
    }
    const blobUrl = item.file ? URL.createObjectURL(item.file) : null;
    const link = document.createElement('a');
    link.href = blobUrl || item.url.href;
    link.download = item.filename;
    link.hidden = true;
    dialog.append(link);
    link.click();
    link.remove();
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
    setStatus('Archivo enviado a descargas.');
  }

  function prepareFile(item) {
    if (item.file) return Promise.resolve(item.file);
    if (item.preparing) return item.preparing;
    item.preparing = (async () => {
      const response = await fetch(item.url.href, { signal: item.request.signal });
      if (!response.ok) throw new Error('No se pudo leer el archivo.');
      const blob = await response.blob();
      if (item.request.signal.aborted) throw new DOMException('Cancelado', 'AbortError');
      const extension = item.filename.split('.').pop().toLowerCase();
      const receivedType = blob.type.toLowerCase().split(';')[0].trim();
      const type = mimeByExtension[extension] || receivedType;
      if (!blob.size || !type.startsWith(item.type + '/') ||
          (receivedType && receivedType !== 'application/octet-stream' &&
           !receivedType.startsWith(item.type + '/'))) {
        throw new Error('El archivo no es una imagen o un vídeo válido.');
      }
      item.file = new File([blob], item.filename, { type });
      return item.file;
    })().finally(() => { item.preparing = null; });
    return item.preparing;
  }

  downloadButton.addEventListener('click', async () => {
    const item = current;
    if (!item) return;
    waitingItem = null;
    updateSharingState();
    downloadButton.disabled = true;
    window.PaulenStories?.pause('story-media-download');
    try { await download(item); }
    finally {
      downloadButton.disabled = false;
      window.PaulenStories?.resume('story-media-download');
    }
  });

  shareButton.addEventListener('click', async () => {
    const item = current;
    if (!item || shareTask || !dialog.open) return;
    const unavailable = sharingUnavailable();
    if (unavailable) {
      waitingItem = null;
      setStatus(unavailable);
      updateSharingState();
      return;
    }

    const task = { item, native: false };
    shareTask = task;
    waitingItem = null;
    updateSharingState();
    if (item.type === 'video') item.element.pause();
    try {
      if (!item.file) {
        setStatus('Preparando el archivo…');
        await prepareFile(item);
        if (current !== item || !dialog.open || shareTask !== task) return;
        if (!navigator.canShare({ files: [item.file] })) {
          setStatus('Este navegador no permite compartir este archivo. Puedes usar Descargar.');
        } else {
          waitingItem = item;
          setStatus('Archivo listo. Toca Compartir para elegir dónde enviarlo.');
        }
        return;
      }
      const data = { files: [item.file] };
      if (!navigator.canShare(data)) {
        setStatus('Este navegador no permite compartir este archivo. Puedes usar Descargar.');
      } else if (navigator.userActivation?.isActive === false) {
        waitingItem = item;
        setStatus('Archivo listo. Toca Compartir para elegir dónde enviarlo.');
      } else {
        task.native = true;
        setStatus();
        // No await before this call when the file is ready: preserve the tap.
        await navigator.share(data);
      }
    } catch (error) {
      if (current !== item || !dialog.open || shareTask !== task) return;
      if (error.name === 'AbortError') {
        setStatus();
      } else if (error.name === 'NotAllowedError') {
        setStatus('No se pudo abrir Compartir. Toca de nuevo o revisa los permisos del navegador.');
      } else if (error.name === 'TypeError') {
        setStatus('Este navegador no permite compartir este archivo. Puedes usar Descargar.');
      } else {
        setStatus('No se pudo compartir. Inténtalo de nuevo o usa Descargar.');
      }
    } finally {
      if (shareTask === task) {
        shareTask = null;
        updateSharingState();
      }
    }
  });

  dialog.addEventListener('close', () => { if (!dialog.open) clear(); });
  setStatus();
  window.PaulenStoryMedia = Object.freeze({
    show, clear,
    loading: message => showState(message || 'Abriendo tu sorpresa…', true),
    error: message => showState(message || 'No se pudo cargar este recuerdo.', false)
  });
})();
