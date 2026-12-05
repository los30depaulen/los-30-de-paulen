(() => {
  'use strict';

  const fragment = new URLSearchParams(location.hash.slice(1));
  const request = document.querySelector('#request-password');
  if (!request) {
    if (fragment.get('type') === 'recovery' || fragment.has('error_code')) {
      const target = new URL('cambiar-contrasena.html', location.href);
      target.hash = location.hash;
      history.replaceState(null, '', location.pathname + location.search);
      location.replace(target.href);
    }
    return;
  }

  const save = document.querySelector('#save-password');
  const finish = document.querySelector('#finish-recovery');
  const status = document.querySelector('#recovery-status');
  const config = window.PaulenCloudConfig;
  const token = fragment.get('type') === 'recovery' ? fragment.get('access_token') : null;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (!config || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(config.url) || !/^sb_publishable_[\w-]+$/.test(config.key)) {
    status.textContent = 'La recuperación aún no está configurada.';
    return;
  }

  async function send(path, method, body, authorized) {
    const headers = { apikey: config.key, 'Content-Type': 'application/json' };
    if (authorized) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(config.url + path, {
      method, headers, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(15000)
    });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => null) };
  }

  async function complete() {
    finish.disabled = true;
    try {
      const result = await send('/rest/v1/rpc/paulen_finish_recovery', 'POST', {}, true);
      if (!result.ok || result.data !== true) throw new Error('Pending recovery');
      finish.hidden = true;
      status.textContent = 'Contraseña guardada. Paulen ya puede entrar con la nueva.';
      await send('/auth/v1/logout?scope=local', 'POST', {}, true).catch(() => {});
    } catch {
      finish.hidden = false;
      status.textContent = 'La contraseña se guardó. Pulsa Activar acceso para terminar.';
    } finally { finish.disabled = false; }
  }

  request.hidden = Boolean(token);
  save.hidden = !token;
  if (fragment.has('error_code')) status.textContent = 'El enlace ha caducado o ya se usó. Solicita otro.';

  request.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = request.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = '';
    try {
      const redirect = new URL('./', location.href).href;
      const result = await send('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect), 'POST', {
        email: document.querySelector('#recovery-email').value.trim()
      });
      if (!result.ok) throw new Error('Recovery request failed');
      status.textContent = 'Revisa el correo de la cuenta y abre el enlace de Supabase.';
    } catch { status.textContent = 'No se pudo enviar el enlace. Espera un momento y vuelve a intentarlo.'; }
    finally { button.disabled = false; }
  });

  save.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = save.querySelector('button');
    if (!token || button.disabled) return;
    const password = document.querySelector('#new-password').value;
    if (password !== document.querySelector('#confirm-password').value) {
      status.textContent = 'Las contraseñas deben coincidir.';
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      status.textContent = 'Elige una contraseña más corta.';
      return;
    }
    button.disabled = true;
    status.textContent = '';
    try {
      const result = await send('/auth/v1/user', 'PUT', { password }, true);
      if (!result.ok) {
        status.textContent = result.data?.code === 'same_password'
          ? 'Elige una contraseña distinta de la anterior.'
          : 'Supabase no pudo guardar la contraseña. Si el enlace caducó, solicita otro.';
        return;
      }
      save.reset();
      save.hidden = true;
      await complete();
    } catch { status.textContent = 'No se pudo confirmar el cambio. Vuelve a intentarlo.'; }
    finally { button.disabled = false; }
  });
  finish.addEventListener('click', complete);
})();
