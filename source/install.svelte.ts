import { hosted } from './support.ts';

const webApp = hosted && !!document.querySelector('link[rel="manifest"]');
const standalone = matchMedia('(display-mode: standalone)');
const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

type Offer = Event & { prompt(): Promise<unknown> };
export const install = $state({
  visible: webApp && !standalone.matches && !Reflect.get(navigator, 'standalone'),
  offer: undefined as Offer | undefined,
  ready: undefined as boolean | undefined,
});

export function offlineHint() {
  if (install.ready === false) return 'Offline access unavailable. Reopen online to retry.';
  return install.ready ? 'Offline ready. Save a PNG to keep this workout.' : 'Links and PNGs open at Ready.';
}
export function installationHelp() {
  if (ios)
    return 'Use Safari’s Share button, in the toolbar or address bar menu. Choose View More if needed, then Add to Home Screen. Leave Open as Web App on if offered and tap Add.';
  if (/Android/.test(navigator.userAgent))
    return 'Open Chrome’s menu and choose Install. Look under Install and create shortcut or Add to Home screen if needed.';
  if (/Mac/.test(navigator.platform) && !/Chrom/.test(navigator.userAgent))
    return 'In Safari, choose File → Add to Dock. You can also use the install icon in Chrome’s address bar.';
  return 'In Chrome or Edge, choose the install icon in the address bar. You can also keep using this tab.';
}

function showOfflineStatus(ready: boolean) {
  install.ready = ready;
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
      showOfflineStatus(
        !!active && new URL(active.scriptURL).pathname === '/sw.js' && cached.some((r) => r?.ok),
      );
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

export async function promptInstall() {
  const request = install.offer;
  if (!request) return;
  install.offer = undefined;
  try {
    await request.prompt();
  } catch {
    /* use the browser menu instead */
  }
}

if (webApp) {
  window.addEventListener('beforeinstallprompt', (event) => {
    if (!('prompt' in event) || typeof event.prompt !== 'function') return;
    event.preventDefault();
    install.offer = event as Offer;
  });
  window.addEventListener('appinstalled', () => {
    install.visible = false;
    install.offer = undefined;
    document.querySelector<HTMLDialogElement>('#installation')?.close();
  });
  void prepareOffline();
}
