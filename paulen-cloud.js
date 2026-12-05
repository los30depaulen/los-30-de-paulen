(function () {
  'use strict';

  const config = window.PaulenCloudConfig;
  if (!config) return;

  function isPublishable(key) {
    if (typeof key !== 'string') return false;
    if (/^sb_publishable_[A-Za-z0-9._-]+$/.test(key)) return true;
    try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'; }
    catch { return false; }
  }

  let project;
  try { project = new URL(config.url); } catch { return; }
  const publicKey = config.key || config.publishableKey;
  if (project.protocol !== 'https:' || project.username || project.password || project.pathname !== '/' ||
      project.search || project.hash || !isPublishable(publicKey)) return;

  const origin = project.origin;
  const storageKey = `paulen.cloud.auth:${origin}`;
  const signingPath = '/object/sign/paulen-media/';
  let memorySession = null;
  let useMemory = false;
  let refreshJob = null;
  let sessionVersion = 0;

  function readSession() {
    if (useMemory) return memorySession;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return saved && typeof saved.accessToken === 'string' && typeof saved.refreshToken === 'string' &&
        Number.isFinite(saved.expiresAt) && typeof saved.userId === 'string' ? saved : null;
    } catch { useMemory = true; return memorySession; }
  }

  function saveSession(value) {
    memorySession = value;
    if (useMemory) return;
    try {
      if (value) localStorage.setItem(storageKey, JSON.stringify(value));
      else localStorage.removeItem(storageKey);
    } catch { useMemory = true; }
  }

  function authError(status, code) {
    return Object.assign(new Error('No se pudo completar la petición.'), { status, code });
  }

  async function post(path, body, token) {
    const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(origin + path, {
      method: 'POST', headers, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store',
      redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(15000)
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw authError(response.status, data?.code || data?.error_code);
    return data;
  }

  function fromToken(data, previous) {
    const expiresAt = Number(data?.expires_at) * 1000 || Date.now() + Number(data?.expires_in) * 1000;
    const userId = data?.user?.id ?? previous?.userId;
    if (typeof data?.access_token !== 'string' || typeof data?.refresh_token !== 'string' ||
        typeof userId !== 'string' || !Number.isFinite(expiresAt)) throw authError(502, 'invalid-session');
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt, userId };
  }

  async function refreshFrom(previous, force) {
    const current = readSession();
    if (!current) return null;
    if (current.userId !== previous.userId || current.refreshToken !== previous.refreshToken ||
        (!force && current.expiresAt - Date.now() > 60000)) return current;

    const version = sessionVersion;
    try {
      const result = await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: current.refreshToken });
      if (version !== sessionVersion || readSession()?.refreshToken !== current.refreshToken) return readSession();
      const renewed = fromToken(result, current);
      saveSession(renewed);
      return renewed;
    } catch (error) {
      if (version !== sessionVersion || readSession()?.refreshToken !== current.refreshToken) return readSession();
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        saveSession(null);
        return null;
      }
      throw error;
    }
  }

  function session(force = false) {
    const current = readSession();
    if (!current || (!force && current.expiresAt - Date.now() > 60000)) return Promise.resolve(current);
    if (!refreshJob) {
      const refresh = () => refreshFrom(current, force);
      refreshJob = (navigator.locks?.request(storageKey, refresh) || refresh()).finally(() => { refreshJob = null; });
    }
    return refreshJob;
  }

  async function signIn(email, password) {
    const version = ++sessionVersion;
    const result = await post('/auth/v1/token?grant_type=password', { email, password });
    if (version !== sessionVersion) throw authError(401, 'session-changed');
    const signedIn = fromToken(result);
    saveSession(signedIn);
    return signedIn;
  }

  async function signOut() {
    const current = readSession();
    sessionVersion += 1;
    saveSession(null);
    if (!current) return;
    try { await post('/auth/v1/logout?scope=local', {}, current.accessToken); }
    catch (error) { if (error.status !== 401 && error.status !== 403) throw error; }
  }

  async function authorized(path, body) {
    const current = await session();
    if (!current) throw authError(401, 'session-required');
    try { return await post(path, body, current.accessToken); }
    catch (error) {
      if (error.status !== 401) throw error;
      const next = await session(true);
      if (!next || next.userId !== current.userId) throw authError(401, 'session-required');
      return post(path, body, next.accessToken);
    }
  }

  function rpc(name, payload) { return authorized(`/rest/v1/rpc/${name}`, payload); }

  async function signedUrl(path) {
    if (typeof path !== 'string' || !path || path.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw authError(400, 'invalid-media');
    }
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const result = await authorized('/storage/v1' + signingPath + encoded, { expiresIn: 600 });
    const signed = result?.signedURL;
    if (typeof signed !== 'string' || !signed) throw authError(502, 'missing-media');
    const target = new URL(signed.startsWith('/object/') ? '/storage/v1' + signed : signed, origin);
    if (target.origin !== origin || !target.pathname.startsWith('/storage/v1' + signingPath) || !target.searchParams.get('token')) {
      throw authError(502, 'invalid-media');
    }
    return target.href;
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    const previousId = memorySession?.userId;
    memorySession = readSession();
    if (previousId !== memorySession?.userId || !memorySession) {
      sessionVersion += 1;
      document.dispatchEvent(new Event('paulen:session-change'));
    }
  });
  memorySession = readSession();

  window.PaulenCloud = Object.freeze({
    session, signIn, signOut, signedUrl,
    catalog: () => rpc('paulen_list', {}),
    open: (id) => rpc('paulen_open', { p_memory_id: id }),
    setFavorite: (id, value) => rpc('paulen_set_favorite', { p_memory_id: id, p_favorite: value }),
    pushStatus: (endpoint) => rpc('paulen_push_status', { p_endpoint: endpoint }),
    pushEnable: (subscription, time, previous = null) => rpc('paulen_push_enable', {
      p_subscription: subscription, p_time: time, p_previous_endpoint: previous
    }),
    pushDisable: (endpoint) => rpc('paulen_push_disable', { p_endpoint: endpoint })
  });
})();
