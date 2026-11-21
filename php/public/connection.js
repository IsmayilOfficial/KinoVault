(() => {
  const statusEl = document.getElementById('kv-conn-status');
  const dotEl = document.getElementById('kv-conn-dot');
  const labelEl = document.getElementById('kv-conn-label');
  const bannerEl = document.getElementById('kv-conn-banner');
  const retryEl = document.getElementById('kv-conn-retry');

  if (!statusEl || !dotEl || !labelEl) return;

  let checking = false;

  function applyState(state) {
    statusEl.classList.remove('conn-ok', 'conn-warn', 'conn-err');
    if (state === 'connected') {
      statusEl.classList.add('conn-ok');
      labelEl.textContent = 'Online';
      statusEl.title = 'KinoVault backend connected (click to verify)';
      if (bannerEl) bannerEl.hidden = true;
    } else if (state === 'reconnecting') {
      statusEl.classList.add('conn-warn');
      labelEl.textContent = 'Reconnecting...';
      statusEl.title = 'Reconnecting to KinoVault backend...';
      if (bannerEl) bannerEl.hidden = false;
    } else {
      statusEl.classList.add('conn-err');
      labelEl.textContent = 'Offline · Retry';
      statusEl.title = 'Connection to KinoVault backend lost. Click to retry.';
      if (bannerEl) bannerEl.hidden = false;
    }
  }

  async function checkHealth(manual) {
    if (checking) return;
    if (navigator.onLine === false) {
      applyState('disconnected');
      return;
    }
    checking = true;
    if (manual) applyState('reconnecting');

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch('/?action=health', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!res.ok) {
        applyState('disconnected');
        return;
      }
      const data = await res.json();
      applyState(data && data.ok ? 'connected' : 'disconnected');
    } catch {
      applyState('disconnected');
    } finally {
      window.clearTimeout(timeoutId);
      checking = false;
    }
  }

  statusEl.addEventListener('click', () => checkHealth(true));
  if (retryEl) {
    retryEl.addEventListener('click', () => checkHealth(true));
  }
  window.addEventListener('offline', () => applyState('disconnected'));
  window.addEventListener('online', () => checkHealth(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkHealth(false);
  });

  window.setInterval(() => checkHealth(false), 15000);
  checkHealth(false);
})();
