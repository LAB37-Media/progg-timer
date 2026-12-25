import { readFileSync as file, writeFileSync as write, mkdirSync } from 'node:fs';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const read = (f) => file(f, 'utf8');
const { version, license } = JSON.parse(read('../package.json'));
const notices = [
  'Progg Timer ' + version + ' © 2026 LAB37 Media AB\nSPDX-License-Identifier: ' + license,
  read('../LICENSE'),
  'QR encoder\n' + read('vendor/LICENSE'),
  ...['OFL', 'Inter-OFL', 'BigShoulders-OFL', 'SpaceMono-OFL'].map((f) => read('fonts/' + f + '.txt')),
].join('\n\n');
const data = (name, type) => 'data:' + type + ';base64,' + file(name).toString('base64');
const plan = ['Stations', 'Engine circuit', 60, 20, 2, 10, ['SkiErg', 'Row', 'Sled push', 'Wall balls']];
const code = [
  '(() => {',
  '"use strict";',
  ...[
    'clock',
    'workout',
    'events',
    'vendor/qrcode',
    'numerals',
    'state',
    'sound',
    'display',
    'preview',
    'cards',
    'actions',
    'editor',
    'install',
    'boot',
  ].map((f) =>
    read(f + '.js')
      .replace(/^import \{[^}]+\} from [^;]+;/gm, '')
      .replace(/^export \{[^}]+\};/gm, ''),
  ),
  '})();',
].join('\n');
new Script(code, { filename: 'progg-timer.js' });
let styles = read('style.css').replace('@FONT', () => data('fonts/InstrumentSans.woff2', 'font/woff2'));
styles = styles
  .replace('@DISPLAY', () => data('fonts/BigShoulders.woff2', 'font/woff2'))
  .replace('@MONO', () => data('fonts/SpaceMono.woff2', 'font/woff2'));
for (const name of ['work', 'rotate', 'base'])
  styles = styles.replace('@' + name.toUpperCase(), () => data('studio/' + name + '.webp', 'image/webp'));
const output = read('shell.html')
  .replace(
    '<title>',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'\">\n<title>",
  )
  .replace('@icon', () => data('brand/icon.svg', 'image/svg+xml'))
  .replace('@plan', encodeURIComponent(JSON.stringify(plan)))
  .replace('/*@css*/', () => styles)
  .replace('/*@code*/', () => code)
  .replaceAll('@version', version)
  .replace('@notices', () => notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
if (/@(DISPLAY|MONO|FONT|WORK|ROTATE|BASE|icon|plan|version|notices)\b/.test(output))
  throw Error('Missing local asset');
if (process.argv.includes('--check')) {
  const { check } = await import('./check.mjs');
  check(code.replace(read('vendor/qrcode.js'), ''), read('shell.html'));
} else {
  mkdirSync('../dist', { recursive: true });
  write('../dist/index.html', output);
}
