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
  let cloudGiftWindow;
  let cloudCanOpen = false;
  let cloudAvailableNew = null;
  let cloudVersion = 0;
  let cloudRevision = 0;
  let opening = null;
  let storyVersion = 0;
  let favoriting = false;
  let splashTimer;
  let splashHideTimer;
  const reminderTime = $('#reminder-time');
  const push = cloud && window.PaulenPush?.create({
    cloud,
    publicKey: window.PAULEN_PUSH_PUBLIC_KEY || window.PaulenCloudConfig?.pushPublicKey,
    section: $('#push-controls'),
    button: $('#push-button'),
    status: $('#push-status'),
    time: reminderTime,
    onTime: (time) => { state.reminder.time = time; }
  });

  function finishSplash() {
    clearTimeout(splashTimer);
    window.PaulenIntro?.stop();
    splash.classList.add('is-leaving');
    document.body.classList.remove('is-entering');
    $('.mobile-page').inert = false;
    splashHideTimer = setTimeout(() => { splash.hidden = true; }, 400);
  }
  function startSplash() {
    storyVersion += 1;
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

  function diagonalMemories(entries) {
    const categoryIds = [...new Set(entries.map(({ categoryId }) => categoryId))]
      .sort((a, b) => categoryById.get(a).tone - categoryById.get(b).tone || a.localeCompare(b));
    if (categoryIds.length < 2) return entries;
    const groups = categoryIds.map((id) => entries.filter(({ categoryId }) => categoryId === id));
    const columns = 7;
    const preferredCounts = groups.map(() => 0);
    const slots = entries.map((_, index) => {
      const group = (Math.floor(index / columns) + index % columns) % groups.length;
      preferredCounts[group] += 1;
      return group;
    });
    const reserved = groups.map((group, index) => Math.min(group.length, preferredCounts[index]));
    const extras = groups.map((group, index) => group.length - reserved[index]);
    const remaining = extras.slice();
    const visited = groups.map(() => 0);
    const gaps = extras.reduce((total, count) => total + count, 0);

    // Keep each color on its diagonal, spreading scarce colors over the full grid.
    for (let index = 0; index < slots.length; index += 1) {
      const group = slots[index];
      const share = reserved[group] / preferredCounts[group];
      const previous = visited[group]++;
      if (Math.round(previous * share) === Math.round((previous + 1) * share)) slots[index] = -1;
    }

    // Give surplus colors their share of the gaps, favoring a different color
    // on adjacent tiles. Memories themselves stay in order inside each category.
    let filled = 0;
    for (let index = 0; index < slots.length; index += 1) {
      if (slots[index] >= 0) continue;
      const column = index % columns;
      const neighbors = [slots[index - columns], slots[index + columns]];
      if (column > 0) neighbors.push(slots[index - 1]);
      if (column < columns - 1) neighbors.push(slots[index + 1]);
      const winner = remaining.reduce((best, count, group) => {
        if (!count) return best;
        const expected = (filled + 1) * extras[group] / gaps;
        const allocated = extras[group] - count;
        const matches = neighbors.filter((neighbor) => neighbor === group).length;
        const score = expected - allocated - matches / 2;
        return score > best.score ? { group, score } : best;
      }, { group: -1, score: -Infinity });
      slots[index] = winner.group;
      remaining[winner.group] -= 1;
      filled += 1;
    }

    const offsets = groups.map(() => 0);
    return slots.map((group) => groups[group][offsets[group]++]);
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
    const availability = $('#daily-availability');
    const available = cloudAvailableNew;
    availability.hidden = !cloudReady || available === null;
    if (!availability.hidden) {
      let message = 'Hoy ya estás al día.';
      if (available === 1) message = 'Tienes 1 sorpresa para abrir.';
      else if (available > 1) message = `Tienes ${available} sorpresas para abrir.`;
      else if (memories.length > 0 && count === memories.length) message = 'Ya abriste todas tus sorpresas.';
      else if (cloudGiftWindow && today < cloudGiftWindow.startDate) message = 'Tu primera sorpresa llegará pronto.';
      if (availability.textContent !== message) availability.textContent = message;
    }
    const fragment = document.createDocumentFragment();
    const favorites = new Set(state.favorites);
    const visibleMemories = memories.filter(({ id, categoryId }) => {
      if (activeCategory && categoryId !== activeCategory) return false;
      const opened = Object.hasOwn(state.opened, id);
      return !(activeFilter === 'unopened' && opened) && !(activeFilter === 'opened' && !opened) &&
        !(activeFilter === 'favorites' && !favorites.has(id));
    });
    for (const memory of diagonalMemories(visibleMemories)) {
      const id = memory.id;
      const category = categoryById.get(memory.categoryId);
      const opened = Object.hasOwn(state.opened, id);
      const favorite = favorites.has(id);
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
    reminderTime.value = state.reminder.time;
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

  function prepareStory(id, memory) {
    const category = categoryById.get(memory.categoryId);
    const sameStory = surpriseDialog.open && currentId === id;
    currentId = id;
    $('#surprise-title').textContent = memoryNumbers.get(id) + ' / ' + memories.length;
    $('#story-category').textContent = category.label;
    surpriseDialog.dataset.tone = category.tone;
    const openedOn = state.opened[id];
    $('#opened-date').textContent = openedOn ? new Intl.DateTimeFormat('es-ES', {day:'numeric', month:'short'})
      .format(new Date(openedOn + 'T12:00:00Z')) : '';
    updateFavorite();
    if (!sameStory) window.PaulenStories.clear();
    window.PaulenStories.open();
    surpriseDialog.scrollTop = 0;
    return category;
  }

  function presentSurprise(id, memory) {
    const category = prepareStory(id, memory);
    window.PaulenStoryMedia.show({ ...memory, title: category.label });
    window.PaulenStories.present({ duration: 8000 });
    render();
  }

  function presentLoadingStory(id) {
    prepareStory(id, memoryById.get(id));
    $('#favorite-button').disabled = true;
    window.PaulenStoryMedia.loading('Abriendo tu sorpresa…');
    window.PaulenStories.present({ duration: 8000 });
  }
  function updateFavorite() {
    const favorite = state.favorites.includes(currentId);
    $('#favorite-button').setAttribute('aria-pressed', String(favorite));
    $('#favorite-button').setAttribute('aria-label', favorite ? 'Quitar de favoritas' : 'Guardar en favoritas');
    $('#favorite-button').disabled = Boolean(cloudMode && (opening || favoriting || !Object.hasOwn(state.opened, currentId)));
  }

  function setCloudVisible(visible) {
    cloudReady = visible;
    cloudPanel.hidden = visible;
    document.documentElement.classList.toggle('has-cloud-session', visible);
    document.querySelectorAll('[data-cloud-private]').forEach((section) => { section.hidden = !visible; });
  }

  function clearCloud() {
    cloudVersion += 1;
    storyVersion += 1;
    push?.reset();
    if (surpriseDialog.open) surpriseDialog.close();
    if (settingsDialog.open) settingsDialog.close();
    window.PaulenStoryMedia.clear();
    window.PaulenStories.clear();
    setCloudVisible(false);
    setCatalog([], []);
    state.opened = {};
    state.favorites = [];
    state.reminder = E.createState().reminder;
    cloudCanOpen = false;
    cloudAvailableNew = null;
    cloudToday = undefined;
    cloudGiftWindow = undefined;
    activeFilter = 'all';
    currentId = null;
    render();
  }

  function dateKey(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
  }

  function applyCloudAllowance(result) {
    const preview = result.previewMode === true || result.mode === 'demo';
    const amount = !preview && Number.isSafeInteger(result.availableNew) && result.availableNew >= 0
      ? result.availableNew : null;
    const daily = !preview && (cloudAvailableNew !== null || result.previewMode === false || result.mode === 'daily');
    cloudCanOpen = amount === null ? result.canOpenNew === true : amount > 0;
    cloudAvailableNew = amount ?? (daily ? Number(cloudCanOpen) : null);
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
    applyCloudAllowance(result);
    cloudToday = dateKey(result.today) ? result.today : undefined;
    cloudGiftWindow = dateKey(result.startDate) && dateKey(result.endDate) && result.startDate <= result.endDate
      ? { startDate: result.startDate, endDate: result.endDate } : undefined;
    cloudStatus.textContent = '';
    setCloudVisible(true);
    render();
    return true;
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
    if (!cloudReady || !memoryIds.has(id)) return;
    if (opening) {
      if (!surpriseDialog.open) toast('Un momento, estamos terminando de abrir la sorpresa anterior.');
      return;
    }
    const version = cloudVersion;
    const job = { version, storyVersion: ++storyVersion, id, confirmed: false };
    opening = job;
    grid.setAttribute('aria-busy', 'true');
    // Paint the dialog in the tap's task. Neither the open RPC nor URL signing
    // needs to finish before Paulen sees a response.
    presentLoadingStory(id);
    const visible = () => version === cloudVersion && job.storyVersion === storyVersion &&
      currentId === id && surpriseDialog.open;
    try {
      const result = await cloud.open(id);
      if (version !== cloudVersion) return;
      if (!result?.ok) {
        const message = { 'daily-limit': 'Hoy ya estás al día. Mañana llega otra sorpresa. ♡',
          'not-started': 'Tu año de sorpresas aún no ha empezado.',
          'year-complete': 'Puedes volver a las sorpresas que ya abriste.' }[result?.reason] || 'No encontramos esa sorpresa.';
        if (visible()) window.PaulenStoryMedia.error(message);
        await loadCloudCatalog(version);
        return;
      }
      const memory = result.memory;
      if (!memory || memory.id !== id || memory.categoryId !== memoryById.get(id).categoryId ||
          !['image', 'video'].includes(memory.type) || !dateKey(result.openedOn)) throw new Error('Invalid memory.');
      job.confirmed = true;
      cloudRevision += 1;
      state.opened[id] = result.openedOn;
      applyCloudAllowance(result);
      if (dateKey(result.today)) cloudToday = result.today;
      // Only a confirmed server response marks a circle as opened. Closing a
      // pending dialog does not undo a successful open or start another one.
      render();
      if (!visible()) return;
      const src = await cloud.signedUrl(memory.storagePath);
      if (!visible()) return;
      presentSurprise(id, { id, categoryId: memory.categoryId, type: memory.type, format: memory.format,
        filename: memory.filename, alt: memory.alt, src });
    } catch (error) {
      if (version !== cloudVersion) return;
      if (error.status === 401 || error.status === 403 || error.code === '42501') {
        await cloudFailure(error, 'No se pudo abrir la sorpresa. Inténtalo de nuevo.');
      } else {
        const message = 'No se pudo abrir la sorpresa. Cierra y vuelve a intentarlo.';
        if (visible()) window.PaulenStoryMedia.error(message);
        // A dropped response may still have committed on the server.
        if (!job.confirmed) await loadCloudCatalog(version).catch(() => {});
      }
    } finally {
      if (opening === job) {
        opening = null;
        grid.removeAttribute('aria-busy');
        if (surpriseDialog.open) updateFavorite();
      }
    }
  }
  function showSettings() {
    if (cloudMode && (!cloudReady || opening)) return;
    render();
    $('#reset-confirm').hidden = true;
    if (!settingsDialog.open) settingsDialog.showModal();
    settingsDialog.scrollTop = 0;
    $('#reminder-section').scrollIntoView({block:'start', behavior:'smooth'});
    push?.refresh();
  }

  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-id]');
    if (!button || surpriseDialog.open || settingsDialog.open || document.body.classList.contains('is-entering')) return;
    const id = Number(button.dataset.id);
    showSurprise(id);
  });
  $('#random-button').addEventListener('click', () => {
    if (surpriseDialog.open || settingsDialog.open || document.body.classList.contains('is-entering')) return;
    if (!storageWarning) readState();
    const candidates = activeCategory ? new Set(memories.filter((memory) => memory.categoryId === activeCategory).map(({ id }) => id)) : memoryIds;
    const pending = cloudMode ? [...candidates].filter((id) => !Object.hasOwn(state.opened, id)) : null;
    const id = cloudMode ? pending[Math.floor(Math.random() * pending.length)] ?? null : E.randomUnopened(state, undefined, candidates);
    if (id === null) { toast('Ya has abierto todos los recuerdos de esta vista. ♡'); return; }
    showSurprise(id);
  });
  document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { activeFilter = button.dataset.filter; render(); }));
  $('#show-all').addEventListener('click', () => { activeFilter = 'all'; activeCategory = null; render(); });
  $('#favorite-button').addEventListener('click', async () => {
    if (cloudMode) {
      if (!cloudReady || opening || favoriting || currentId === null || !surpriseDialog.open) return;
      const version = cloudVersion;
      favoriting = true;
      updateFavorite();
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
      } finally {
        favoriting = false;
        if (surpriseDialog.open) updateFavorite();
      }
      return;
    }
    if (!storageWarning) readState();
    if (state.favorites.includes(currentId)) state.favorites = state.favorites.filter((id) => id !== currentId);
    else state.favorites.push(currentId);
    saveState(); updateFavorite(); render();
  });
  $('#reminder-button').addEventListener('click', showSettings);
  document.querySelectorAll('input[name="mode"]').forEach((radio) => radio.addEventListener('change', () => {
    if (cloudMode) return;
    if (!storageWarning) readState();
    state.mode = radio.value; saveState(); render();
    toast(state.mode === 'demo' ? 'Modo prueba: todas las sorpresas están disponibles.' : 'Una nueva al día. Las que ya abriste siguen siendo tuyas.');
  }));
  reminderTime.addEventListener('change', (event) => {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) { event.target.value = state.reminder.time; return; }
    state.reminder.time = event.target.value; saveState();
    push?.changeTime();
  });
  $('#calendar-button').addEventListener('click', () => {
    if (!window.PaulenCalendar || !window.PaulenCalendar.download(state.reminder.time, location.href.split('#')[0], cloudGiftWindow)) { toast('El año de sorpresas ha terminado. Puedes seguir leyendo tus mensajes.'); return; }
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
    if (surpriseDialog.open) return;
    storyVersion += 1;
    const tile = grid.querySelector('[data-id="' + currentId + '"]');
    if (tile) tile.focus({preventScroll:true});
    currentId = null;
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
      try {
        if (await loadCloudCatalog(version)) lastDay = today;
      } catch (error) {
        if (version === cloudVersion) await cloudFailure(error, 'No se pudo actualizar el regalo.');
      }
      return;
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
