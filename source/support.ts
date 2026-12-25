import { every90, pack, type Workout } from './workout.ts';

export const hosted = ['http:', 'https:'].includes(location.protocol);
export const original = document.querySelector<HTMLMetaElement>('meta[name=workout]')!.content;
// Capture the untouched file before Svelte mounts, so Save timer never exports
// a live clock or temporary controls.
const template = hosted ? '' : '<!doctype html>\n' + document.documentElement.outerHTML;

export function classLink(data: Workout) {
  const page = document.querySelector('meta[name=progg-room]')
    ? 'https://timer.progg.app/'
    : location.origin + location.pathname;
  const code = pack(data);
  return page + (code === pack(every90) ? '#90' : '#gym1=' + code);
}

export function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}

export function fileBase(name: string) {
  return (
    name
      .replace(/[^a-zA-Z0-9 -]/g, '')
      .trim()
      .replace(/ +/g, '-') || 'Gym'
  );
}

export function saveHTML(data: Workout) {
  const copy = template.replace(
    'name="workout" content="' + original + '"',
    () => 'name="workout" content="' + pack(data) + '"',
  );
  save(new Blob([copy], { type: 'text/html;charset=utf-8' }), fileBase(data[1]) + '-timer.html');
}

let wake: WakeLockSentinel | undefined;
let pending = false;
let wanted = false;
export async function keepAwake(active: boolean) {
  wanted = active && !document.hidden;
  if (!wanted) {
    const old = wake;
    wake = undefined;
    await old?.release().catch(() => {});
    return;
  }
  if (wake || pending || !navigator.wakeLock) return;
  pending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wanted) await lock.release();
    else {
      wake = lock;
      lock.addEventListener('release', () => {
        if (wake === lock) wake = undefined;
      });
    }
  } catch {
    /* permission or battery settings can deny a wake lock */
  } finally {
    pending = false;
  }
}
