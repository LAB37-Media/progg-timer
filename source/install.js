// Only the hosted site declares a manifest. A downloaded HTML file is self-contained.
const webApp = hosted && !!document.querySelector('link[rel="manifest"]');
const standalone = matchMedia('(display-mode: standalone)');
const installation = el('installation');
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installed = false;
let offlineReady;
/** @type {Event & {prompt(): Promise<unknown>}} */
let promptEvent;

function canInstall() {
  return webApp && !installed && !standalone.matches && !navigator['standalone'];
}
function offlineHint() {
  if (offlineReady === false) return 'Offline access unavailable. Reopen online to retry.';
  return offlineReady ? 'Offline ready. Save a PNG to keep this workout.' : 'Links and PNGs open at Ready.';
}
function installationHelp() {
  if (ios) return 'Use Safari’s Share button, in the toolbar or address bar menu. Choose View More if needed, then Add to Home Screen. Leave Open as Web App on if offered and tap Add.';
  if (/Android/.test(navigator.userAgent))
    return 'Open Chrome’s menu and choose Install. Look under Install and create shortcut or Add to Home screen if needed.';
  if (/Mac/.test(navigator.platform) && !/Chrom/.test(navigator.userAgent))
    return 'In Safari, choose File → Add to Dock. You can also use the install icon in Chrome’s address bar.';
  return 'In Chrome or Edge, choose the install icon in the address bar. You can also keep using this tab.';
}
function updateInstallSteps() {
  el('installNow').hidden = !promptEvent;
  setText(el('howToInstall'), promptEvent
    ? 'Open the timer in its own window, straight from your device.'
    : installationHelp());
}
function showOfflineStatus(ready) {
  const previous = offlineHint();
  offlineReady = ready;
  el('offlineStatus').dataset.ready = String(ready);
  setText(el('offlineStatus'), ready ? 'Offline ready' : offlineHint());
  if (el('cardStatus').textContent === previous) setText(el('cardStatus'), offlineHint());
}
async function prepareOffline() {
  if (!isSecureContext || !('serviceWorker' in navigator) || !('caches' in window)) {
    showOfflineStatus(false);
    return;
  }
  const workers = navigator.serviceWorker;
  async function checkCache() {
    try {
      const active = (await workers.getRegistration('/'))?.active;
      const names = (await caches.keys()).filter((key) => key.startsWith('progg-timer-'));
      const cached = await Promise.all(names.map((cacheName) => caches.match('/', { cacheName })));
      showOfflineStatus(!!active && new URL(active.scriptURL).pathname === '/sw.js' && cached.some((r) => r?.ok));
    } catch {
      showOfflineStatus(false);
    }
  }
  workers.addEventListener('controllerchange', checkCache);
  if (workers.controller) void checkCache();
  try {
    const registration = await workers.register('/sw.js', { updateViaCache: 'none' });
    const worker = registration.installing;
    if (worker) {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'redundant' || worker.state === 'activated') void checkCache();
      });
    } else await checkCache();
  } catch {
    await checkCache();
  }
}
if (webApp) {
  window.addEventListener('beforeinstallprompt', (event) => {
    if (typeof event['prompt'] !== 'function') return;
    event.preventDefault();
    promptEvent = /** @type {typeof promptEvent} */ (event);
    updateInstallSteps();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = undefined;
    el('install').hidden = true;
    installation.close();
  });
  el('install').onclick = () => {
    updateInstallSteps();
    installation.showModal();
  };
  el('closeInstall').onclick = () => installation.close();
  el('installNow').onclick = async () => {
    const request = promptEvent;
    if (!request) return;
    promptEvent = undefined;
    try {
      await request.prompt();
    } catch {
      // Some browsers withdraw a prompt after it has been offered. The menu still works.
    }
    updateInstallSteps();
  };
  void prepareOffline();
}
