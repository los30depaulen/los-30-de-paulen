(function () {
  'use strict';
  const E = window.PaulenEngine;
  const cloud = window.PaulenCloud;
  const cloudMode = Boolean(cloud || window.PaulenCloudConfig || document.documentElement.hasAttribute('data-cloud-required'));
  let memories = [];
  let categoryById = new Map();
  let memoryById = new Map();
  let memoryIds = new Set();
  let memoryNumbers = new Map();
  let usedCategories = new Set();
  const $ = (selector) => document.querySelector(selector);
  const key = 'paulen.gift.v1';
  let state = E.createState();
  let activeFilter = 'all';
  let activeCategory = null;
  let currentId = null;
  let choosing = false;
  let toastTimer;
  let storageWarning = false;
  let lastDay = E.todayKey();
  const grid = $('#surprise-grid');
  const surpriseDialog = $('#surprise-dialog');
  const settingsDialog = $('#settings-dialog');
  const splash = $('#splash');
  const cloudPanel = $('#cloud-login');
  const cloudStatus = $('#cloud-status');
  const cloudForm = $('#cloud-form');
  let cloudReady = false;
  let cloudToday;
  let cloudCanOpen = false;
  let cloudVersion = 0;
  let cloudRevision = 0;
  let opening = false;
  let favoriting = false;
  let splashTimer;
  let splashHideTimer;

  function finishSplash() {
    clearTimeout(splashTimer);
    window.PaulenIntro?.stop();
    splash.classList.add('is-leaving');
    document.body.classList.remove('is-entering');
    $('.mobile-page').inert = false;
    splashHideTimer = setTimeout(() => { splash.hidden = true; }, 400);
  }
  function startSplash() {
    clearTimeout(splashTimer);
    clearTimeout(splashHideTimer);
    [surpriseDialog, settingsDialog].forEach((dialog) => { if (dialog.open) dialog.close(); });
    splash.hidden = false;
    splash.classList.remove('is-leaving');
    document.body.classList.add('is-entering');
    $('.mobile-page').inert = true;
    window.scrollTo(0, 0);
    if (window.PaulenIntro) window.PaulenIntro.play(finishSplash);
    else splashTimer = setTimeout(finishSplash, 1400);
  }
  splash.addEventListener('click', (event) => {
    if (!event.target.closest('.splash-sound')) finishSplash();
  });
  $('#brand-button').addEventListener('click', startSplash);

  function toast(message) {
    clearTimeout(toastTimer);
    (document.querySelector('dialog[open]') || document.body).append($('#toast'));
    $('#toast').textContent = message;
    $('#toast').classList.add('visible');
    toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4800);
  }
  function readState() {
    if (cloudMode) return;
    try { state = E.sanitizeState(JSON.parse(localStorage.getItem(key)), memoryIds); }
    catch { if (!storageWarning) { storageWarning = true; toast('El navegador no permite guardar el progreso. Se conservará mientras tengas esta página abierta.'); } }
  }
  function saveState() {
    if (cloudMode) return;
    try { localStorage.setItem(key, JSON.stringify(state)); }
    catch { if (!storageWarning) { storageWarning = true; toast('No se pudo guardar. Tu progreso se conservará mientras tengas la página abierta.'); } }
  }
  function setCatalog(categories, entries) {
    categoryById = new Map(categories.map((category) => [category.id, category]));
    memories = entries.filter(({ id, categoryId }) => Number.isSafeInteger(id) && id > 0 && categoryById.has(categoryId));
    memoryById = new Map(memories.map((memory) => [memory.id, memory]));
    memoryIds = new Set(memoryById.keys());
    memoryNumbers = new Map(memories.map(({ id }, index) => [id, index + 1]));
    usedCategories = new Set(memories.map((memory) => memory.categoryId));
    if (!usedCategories.has(activeCategory)) activeCategory = null;
    const buttons = $('#category-filters');
    buttons.replaceChildren();
    for (const category of categories) {
      if (!usedCategories.has(category.id)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'category-filter';
      button.dataset.tone = category.tone;
      button.dataset.category = category.id;
      button.setAttribute('aria-label', category.label);
      button.title = category.label;
      button.addEventListener('click', () => {
        activeCategory = activeCategory === category.id ? null : category.id;
        render();
      });
      buttons.append(button);
    }
  }

  function render() {
    const count = memories.reduce((total, { id }) => total + Number(Object.hasOwn(state.opened, id)), 0);
    const firstUnopened = memories.find(({ id }) => !Object.hasOwn(state.opened, id));
    const canOpenNew = cloudMode ? cloudCanOpen : firstUnopened && E.canOpen(state, firstUnopened.id, undefined, memoryIds);
    $('#opened-count').replaceChildren(document.createTextNode(count + ' '), Object.assign(document.createElement('span'), { textContent: '/ ' + memories.length }));
    const today = cloudToday || E.todayKey();
    const date = new Date(today + 'T12:00:00Z');
    const dateLabel = new Intl.DateTimeFormat('es-ES', {weekday:'long', day:'numeric', month:'long', timeZone:'Europe/Madrid'}).format(date);
    $('#today-date').textContent = dateLabel[0].toUpperCase() + dateLabel.slice(1);
    $('#today-date').dateTime = today;
    const fragment = document.createDocumentFragment();
    const favorites = new Set(state.favorites);
    for (const memory of memories) {
      if (activeCategory && memory.categoryId !== activeCategory) continue;
      const id = memory.id;
      const category = categoryById.get(memory.categoryId);
      const opened = Object.hasOwn(state.opened, id);
      const favorite = favorites.has(id);
      if ((activeFilter === 'unopened' && opened) || (activeFilter === 'opened' && !opened) || (activeFilter === 'favorites' && !favorite)) continue;
      const allowed = opened || canOpenNew;
      const button = document.createElement('button');
      button.className = 'surprise-tile' + (opened ? ' opened' : '') + (favorite ? ' favorite' : '') + (!allowed ? ' unavailable' : '');
      button.dataset.id = id;
      button.dataset.tone = category.tone;
      button.setAttribute('aria-label', 'Sorpresa ' + memoryNumbers.get(id) + ', ' + category.label + (opened ? ', descubierta' : ', sin abrir') + (favorite ? ', favorita' : '') + (!allowed ? ', aún no disponible' : ''));
      if (!allowed) button.setAttribute('aria-disabled', 'true');
      fragment.append(button);
    }
    const visible = fragment.childElementCount;
    grid.replaceChildren(fragment);
    $('#empty-state').hidden = visible > 0;
    $('#random-button').disabled = memories.length === 0;
    $('.category-row').hidden = usedCategories.size === 0;
    const emptyTexts = { all: 'Pronto llegarán tus recuerdos.', opened: 'Tu primera sorpresa te espera.', favorites: 'Aquí, tus favoritos.' };
    $('#empty-message').textContent = activeCategory ? 'Aún no hay recuerdos en esta vista.' : emptyTexts[activeFilter];
    $('#category-name').textContent = categoryById.get(activeCategory)?.label || 'Categorías';
    for (const button of document.querySelectorAll('[data-category]')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === activeCategory));
    }
    for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === activeFilter));
    for (const radio of document.querySelectorAll('input[name="mode"]')) radio.checked = state.mode === radio.value;
    $('#reminder-time').value = state.reminder.time;
  }

  function showSurprise(id) {
    if (cloudMode) return openCloudMemory(id);
    if (!storageWarning) readState();
    const result = E.open(state, id, undefined, memoryIds);
    if (!result.ok) {
      const reasons = { 'daily-limit': 'La sorpresa de hoy ya es tuya. Mañana puedes elegir otra; las abiertas siguen aquí. ♡', 'not-started': 'Tu año de sorpresas empieza el 17 de noviembre de 2026.', 'year-complete': 'Tu año ha terminado. Puedes volver a todas las sorpresas que abriste.', 'invalid-id': 'No encontramos esa sorpresa.' };
      toast(reasons[result.reason]);
      render();
      return;
    }
    state = result.state;
    saveState();
    presentSurprise(id, memoryById.get(id));
  }

  function presentSurprise(id, memory) {
    const category = categoryById.get(memory.categoryId);
    currentId = id;
    $('#surprise-title').textContent = memoryNumbers.get(id) + ' / ' + memories.length;
    $('#story-category').textContent = category.label;
    surpriseDialog.dataset.tone = category.tone;
    const date = new Date(state.opened[id] + 'T12:00:00Z');
    $('#opened-date').textContent = new Intl.DateTimeFormat('es-ES', {day:'numeric', month:'short'}).format(date);
    updateFavorite();
    render();
    if (!surpriseDialog.open) surpriseDialog.showModal();
    window.PaulenStoryMedia.show({ ...memory, title: category.label });
    window.PaulenStories.present({ duration: 8000 });
    surpriseDialog.scrollTop = 0;
  }
  function updateFavorite() {
    const favorite = state.favorites.includes(currentId);
    $('#favorite-button').setAttribute('aria-pressed', String(favorite));
    $('#favorite-button').setAttribute('aria-label', favorite ? 'Quitar de favoritas' : 'Guardar en favoritas');
  }

  function setCloudVisible(visible) {
    cloudReady = visible;
    cloudPanel.hidden = visible;
    document.documentElement.classList.toggle('has-cloud-session', visible);
    document.querySelectorAll('[data-cloud-private]').forEach((section) => { section.hidden = !visible; });
  }

  function clearCloud() {
    cloudVersion += 1;
    if (surpriseDialog.open) surpriseDialog.close();
    if (settingsDialog.open) settingsDialog.close();
    window.PaulenStoryMedia.clear();
    setCloudVisible(false);
    setCatalog([], []);
    state.opened = {};
    state.favorites = [];
    cloudCanOpen = false;
    cloudToday = undefined;
    activeFilter = 'all';
    currentId = null;
    render();
  }

  function dateKey(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
  }

  async function loadCloudCatalog(version) {
    const revision = cloudRevision;
    const result = await cloud.catalog();
    if (version !== cloudVersion || revision !== cloudRevision) return;
    if (!Array.isArray(result?.categories) || !Array.isArray(result.memories)) throw new Error('Invalid catalog.');
    const safeCategories = result.categories.filter(({ id, label, tone }) => typeof id === 'string' &&
      typeof label === 'string' && Number.isInteger(tone) && tone >= 0 && tone <= 6);
    setCatalog(safeCategories, result.memories.map(({ id, categoryId }) => ({ id, categoryId })));
    state.opened = Object.fromEntries([...memoryIds].filter((id) => dateKey(result.opened?.[id])).map((id) => [id, result.opened[id]]));
    state.favorites = (result.favorites || []).filter((id) => memoryIds.has(id) && Object.hasOwn(state.opened, id));
    cloudCanOpen = result.canOpenNew === true;
    cloudToday = dateKey(result.today) ? result.today : undefined;
    cloudStatus.textContent = '';
    setCloudVisible(true);
    render();
  }

  async function cloudFailure(error, fallback) {
    if (error.status === 401 || error.status === 403 || error.code === '42501') {
      clearCloud();
      cloudStatus.textContent = error.status === 401 ? 'Vuelve a iniciar sesión.' : 'Esta cuenta no tiene acceso al regalo.';
      if (error.status !== 401) await cloud.signOut().catch(() => {});
    } else if (cloudReady) toast(fallback);
    else cloudStatus.textContent = fallback;
  }

  async function openCloudMemory(id) {
    if (!cloudReady || opening || !memoryIds.has(id)) return;
    const version = cloudVersion;
    opening = true;
    grid.setAttribute('aria-busy', 'true');
    try {
      const result = await cloud.open(id);
      if (version !== cloudVersion) return;
      if (!result?.ok) {
        toast({ 'daily-limit': 'La sorpresa de hoy ya es tuya. Mañana puedes elegir otra. ♡',
          'not-started': 'Tu año de sorpresas aún no ha empezado.',
          'year-complete': 'Puedes volver a las sorpresas que ya abriste.' }[result?.reason] || 'No encontramos esa sorpresa.');
        await loadCloudCatalog(version);
        return;
      }
      const memory = result.memory;
      if (!memory || memory.id !== id || memory.categoryId !== memoryById.get(id).categoryId ||
          !['image', 'video'].includes(memory.type) || !dateKey(result.openedOn)) throw new Error('Invalid memory.');
      cloudRevision += 1;
      state.opened[id] = result.openedOn;
      cloudCanOpen = result.canOpenNew === true;
      if (dateKey(result.today)) cloudToday = result.today;
      render();
      const src = await cloud.signedUrl(memory.storagePath);
      if (version !== cloudVersion) return;
      presentSurprise(id, { id, categoryId: memory.categoryId, type: memory.type, format: memory.format,
        filename: memory.filename, alt: memory.alt, src });
    } catch (error) {
      if (version === cloudVersion) await cloudFailure(error, 'No se pudo abrir la sorpresa. Inténtalo de nuevo.');
    } finally { opening = false; grid.removeAttribute('aria-busy'); }
  }
  function showSettings(reminder) {
    if (cloudMode && (!cloudReady || opening)) return;
    render();
    $('#reset-confirm').hidden = true;
    if (!settingsDialog.open) settingsDialog.showModal();
    settingsDialog.scrollTop = 0;
    if (reminder) $('#reminder-section').scrollIntoView({block:'start', behavior:'smooth'});
  }

  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-id]');
    if (!button || choosing) return;
    const id = Number(button.dataset.id);
    const allowed = cloudMode ? Object.hasOwn(state.opened, id) || cloudCanOpen : E.canOpen(state, id, undefined, memoryIds);
    if (!allowed || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showSurprise(id);
      return;
    }
    choosing = true;
    button.classList.add('is-pressed');
    setTimeout(() => {
      choosing = false;
      button.classList.remove('is-pressed');
      if (button.isConnected && !surpriseDialog.open && !settingsDialog.open && !document.body.classList.contains('is-entering')) {
        showSurprise(id);
      }
    }, 100);
  });
  $('#random-button').addEventListener('click', () => {
    if (choosing) return;
    if (!storageWarning) readState();
    const candidates = activeCategory ? new Set(memories.filter((memory) => memory.categoryId === activeCategory).map(({ id }) => id)) : memoryIds;
    const pending = cloudMode ? [...candidates].filter((id) => !Object.hasOwn(state.opened, id)) : null;
    const id = cloudMode ? pending[Math.floor(Math.random() * pending.length)] ?? null : E.randomUnopened(state, undefined, candidates);
    if (id === null) { toast('Ya has abierto todos los recuerdos de esta vista. ♡'); return; }
    const canOpen = cloudMode ? cloudCanOpen : E.canOpen(state, id, undefined, memoryIds);
    if (!canOpen) { showSurprise(id); return; }
    choosing = true;
    $('#random-button').classList.add('is-choosing');
    setTimeout(() => { choosing = false; $('#random-button').classList.remove('is-choosing'); showSurprise(id); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380);
  });
  document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { activeFilter = button.dataset.filter; render(); }));
  $('#show-all').addEventListener('click', () => { activeFilter = 'all'; activeCategory = null; render(); });
  $('#favorite-button').addEventListener('click', async () => {
    if (cloudMode) {
      if (!cloudReady || favoriting || currentId === null) return;
      const version = cloudVersion;
      favoriting = true;
      try {
        const result = await cloud.setFavorite(currentId, !state.favorites.includes(currentId));
        if (version !== cloudVersion) return;
        if (!result?.ok || !Array.isArray(result.favorites)) throw new Error('Invalid favorites.');
        cloudRevision += 1;
        state.favorites = result.favorites.filter((id) => memoryIds.has(id) && Object.hasOwn(state.opened, id));
        if (surpriseDialog.open) updateFavorite();
        render();
      } catch (error) {
        if (version === cloudVersion) await cloudFailure(error, 'No se pudo guardar en favoritos.');
      } finally { favoriting = false; }
      return;
    }
    if (!storageWarning) readState();
    if (state.favorites.includes(currentId)) state.favorites = state.favorites.filter((id) => id !== currentId);
    else state.favorites.push(currentId);
    saveState(); updateFavorite(); render();
  });
  $('#settings-button').addEventListener('click', () => showSettings(false));
  $('#reminder-button').addEventListener('click', () => showSettings(true));
  document.querySelectorAll('input[name="mode"]').forEach((radio) => radio.addEventListener('change', () => {
    if (cloudMode) return;
    if (!storageWarning) readState();
    state.mode = radio.value; saveState(); render();
    toast(state.mode === 'demo' ? 'Modo prueba: todas las sorpresas están disponibles.' : 'Una nueva al día. Las que ya abriste siguen siendo tuyas.');
  }));
  $('#reminder-time').addEventListener('change', (event) => {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) { event.target.value = state.reminder.time; return; }
    state.reminder.time = event.target.value; saveState();
  });
  $('#calendar-button').addEventListener('click', () => {
    if (!window.PaulenCalendar || !window.PaulenCalendar.download(state.reminder.time, location.href.split('#')[0])) { toast('El año de sorpresas ha terminado. Puedes seguir leyendo tus mensajes.'); return; }
    state.reminder.enabled = true; saveState();
    toast('Abre el archivo descargado en tu calendario y confirma el aviso diario. ♡');
  });
  document.querySelectorAll('.close-dialog').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
  [surpriseDialog, settingsDialog].forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      const box = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
    });
    dialog.addEventListener('close', () => { if (dialog.contains($('#toast'))) document.body.append($('#toast')); });
  });
  surpriseDialog.addEventListener('close', () => {
    const tile = grid.querySelector('[data-id="' + currentId + '"]');
    if (tile) tile.focus({preventScroll:true});
  });
  $('#reset-button').addEventListener('click', () => { $('#reset-confirm').hidden = false; $('#confirm-reset').focus(); });
  $('#cancel-reset').addEventListener('click', () => { $('#reset-confirm').hidden = true; });
  $('#confirm-reset').addEventListener('click', () => { if (cloudMode) return; state = E.createState(); activeFilter = 'all'; activeCategory = null; saveState(); render(); settingsDialog.close(); toast('Cajita a estrenar. Lo bonito empieza otra vez.'); });
  $('#back-to-top').addEventListener('click', () => window.scrollTo({top:0, behavior:'smooth'}));
  window.addEventListener('storage', (event) => { if (!cloudMode && (event.key === key || event.key === null)) { readState(); render(); if (surpriseDialog.open) updateFavorite(); } });
  async function checkDay() {
    const today = E.todayKey();
    if (today === lastDay) return;
    if (cloudMode) {
      if (!cloudReady || opening || favoriting) return;
      const version = cloudVersion;
      try { await loadCloudCatalog(version); } catch (error) {
        if (version === cloudVersion) await cloudFailure(error, 'No se pudo actualizar el regalo.');
      }
    }
    lastDay = today;
    render();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 30000);

  if (cloudMode) {
    const submit = $('#cloud-submit');
    const password = $('#cloud-password');
    setCloudVisible(false);
    state.mode = 'daily';
    $('.mode-options').hidden = true;
    $('.about-demo').hidden = true;
    $('.settings-footnote').textContent = 'Importa el archivo y activa los avisos de tu calendario.';
    $('#cloud-signout').hidden = false;
    submit.disabled = true;

    if (!cloud) cloudStatus.textContent = 'El acceso privado aún no está configurado.';
    else {
      async function restoreCloud() {
        const version = cloudVersion;
        submit.disabled = true;
        cloudStatus.textContent = 'Un momento…';
        try {
          const current = await cloud.session();
          if (version !== cloudVersion) return;
          if (current) await loadCloudCatalog(version);
          else cloudStatus.textContent = '';
        } catch (error) {
          if (version === cloudVersion) await cloudFailure(error, 'No se pudo conectar. Inténtalo de nuevo.');
        } finally { submit.disabled = false; }
      }

      cloudForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled) return;
        const version = ++cloudVersion;
        submit.disabled = true;
        cloudStatus.textContent = 'Un momento…';
        try { await cloud.signIn($('#cloud-email').value.trim(), password.value); }
        catch (error) {
          if (version === cloudVersion) {
            cloudStatus.textContent = [400, 401].includes(error.status) ? 'Revisa tu correo y contraseña.' :
              error.status === 429 ? 'Espera un momento antes de volver a intentarlo.' : 'No se pudo conectar. Inténtalo de nuevo.';
          }
          return;
        } finally { password.value = ''; submit.disabled = false; }
        if (version !== cloudVersion) return;
        await restoreCloud();
      });

      $('#cloud-signout').addEventListener('click', async () => {
        clearCloud();
        cloudForm.reset();
        cloudStatus.textContent = 'Sesión cerrada.';
        try { await cloud.signOut(); } catch { cloudStatus.textContent = 'Sesión cerrada aquí. No se pudo conectar.'; }
        $('#cloud-email').focus();
      });

      document.addEventListener('paulen:session-change', () => { clearCloud(); restoreCloud(); });
      restoreCloud();
    }
  } else {
    const local = window.PaulenMemories;
    if (local) setCatalog(local.categories, local.memories);
    readState();
    render();
  }
  startSplash();
  window.addEventListener('pageshow', (event) => { if (event.persisted) startSplash(); });
})();
