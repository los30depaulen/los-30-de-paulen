(function () {
  'use strict';

  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const permissionHelp = 'Puedes permitir las notificaciones de Paulen en los ajustes del dispositivo.';

  function applicationKey(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(value)) return null;
    const bytes = Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='), (char) => char.charCodeAt(0));
    return bytes.length === 65 && bytes[0] === 4 ? bytes : null;
  }

  function create({cloud, publicKey, section, button, status, time, onTime}) {
    const key = applicationKey(publicKey);
    const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let registration;
    let manager;
    let subscription;
    let enabled = false;
    let savedTime;
    let busy = false;
    let version = 0;

    function unavailable() {
      if (!key) return 'Las notificaciones de la app todavía no están disponibles.';
      if (appleMobile && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
        return 'Añade Paulen a la pantalla de inicio y ábrela desde su icono.';
      }
      if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return 'Este dispositivo no admite las notificaciones de la app.';
      }
      return '';
    }

    function draw(message = '') {
      const reason = unavailable();
      const denied = !reason && Notification.permission === 'denied';
      button.textContent = enabled ? 'Desactivar notificaciones' : 'Activar notificaciones';
      button.hidden = Boolean(reason || (denied && !enabled));
      button.disabled = busy;
      time.disabled = busy;
      status.textContent = message || reason || (denied ? permissionHelp : enabled ? 'Avisos activos en este dispositivo.' : '');
    }

    function worker() {
      if (!registration) {
        registration = (async () => {
          const registered = await navigator.serviceWorker.register('./push-worker.js', { updateViaCache: 'none' });
          if (registered.active) return registered;
          let timeout;
          try {
            return await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => {
              timeout = setTimeout(() => reject(new Error('Service worker activation timed out.')), 8000);
            })]);
          } finally { clearTimeout(timeout); }
        })().catch((error) => { registration = undefined; throw error; });
      }
      return registration;
    }

    function applyTime(value) {
      time.value = value;
      onTime(value);
    }

    function useStatus(result) {
      if (typeof result?.enabled !== 'boolean' || (result.enabled && !timePattern.test(result.time))) {
        throw new Error('Invalid notification settings.');
      }
      enabled = result.enabled;
      savedTime = enabled ? result.time : undefined;
      if (enabled) applyTime(savedTime);
    }

    async function run(action, failure) {
      if (busy) return;
      const request = version;
      const current = () => request === version;
      busy = true;
      draw('Un momento…');
      let message;
      try { message = await action(current); }
      catch {
        if (current()) message = Notification.permission === 'denied' && !enabled ? permissionHelp : failure;
      }
      finally {
        if (current()) {
          busy = false;
          draw(message);
        }
      }
    }

    function refresh() {
      section.hidden = false;
      if (unavailable()) { draw(); return; }
      return run(async (current) => {
        const pushManager = (await worker()).pushManager;
        const device = await pushManager.getSubscription();
        if (!current()) return;
        manager = pushManager;
        subscription = device;
        const result = device ? await cloud.pushStatus(device.endpoint) : { enabled: false };
        if (current()) useStatus(result);
      }, 'No se pudo comprobar el estado de los avisos.');
    }

    function changeTime() {
      if (!enabled || !subscription) return;
      const chosenTime = time.value;
      return run(async (current) => {
        try {
          const result = await cloud.pushEnable(subscription.toJSON(), chosenTime);
          if (current()) useStatus(result);
        } catch (error) {
          if (current()) applyTime(savedTime);
          throw error;
        }
      }, 'No se pudo guardar la hora. Inténtalo otra vez.');
    }

    button.addEventListener('click', () => {
      if (unavailable()) return;
      if (!manager) { refresh(); return; }
      if (enabled && subscription) {
        run(async (current) => {
          const device = subscription;
          const result = await cloud.pushDisable(device.endpoint);
          if (!current()) return;
          if (result?.enabled !== false) throw new Error('Notification settings were not disabled.');
          useStatus(result);
          subscription = null;
          await device.unsubscribe().catch(() => {});
        }, 'No se pudieron desactivar los avisos. Inténtalo otra vez.');
        return;
      }
      run(async (current) => {
        // The browser prompts for permission here. Safari requires calling subscribe in the original tap.
        const device = subscription || await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        if (!current()) return;
        subscription = device;
        const result = await cloud.pushEnable(device.toJSON(), time.value);
        if (current()) useStatus(result);
      }, 'No se pudieron activar los avisos. Inténtalo otra vez.');
    });

    function reset() {
      version += 1;
      busy = false;
      enabled = false;
      manager = undefined;
      subscription = undefined;
      savedTime = undefined;
      section.hidden = true;
      draw();
    }

    return { refresh, changeTime, reset };
  }

  window.PaulenPush = { create };
})();
