import { readFileSync as file, writeFileSync as write, mkdirSync } from 'node:fs';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const read = (f) => file(f, 'utf8');
const { version, license } = JSON.parse(read('../package.json'));
const notices = [
  'Progg Timer ' + version + ' © 2026 LAB37 Media AB\nSPDX-License-Identifier: ' + license,
  read('../LICENSE'),
  'Svelte\n' + read('../node_modules/svelte/LICENSE.md'),
  'esm-env\n' + read('../node_modules/esm-env/LICENSE'),
  'QR encoder\n' + read('vendor/LICENSE'),
  ...['OFL', 'Inter-OFL', 'BigShoulders-OFL', 'SpaceMono-OFL'].map((f) => read('fonts/' + f + '.txt')),
].join('\n\n');
const data = (name, type) => 'data:' + type + ';base64,' + file(name).toString('base64');
const plan = ['Stations', 'Engine circuit', 60, 20, 2, 10, ['SkiErg', 'Row', 'Sled push', 'Wall balls']];
const bundles = await build({
  configFile: false,
  root: process.cwd(),
  plugins: [svelte()],
  logLevel: 'warn',
  publicDir: false,
  build: {
    target: 'es2022',
    write: false,
    minify: true,
    lib: { entry: 'main.ts', name: 'ProggTimer', formats: ['iife'] },
  },
});
const files = (Array.isArray(bundles) ? bundles : [bundles]).flatMap((b) => b.output);
if (files.length !== 1 || files[0].type !== 'chunk' || files[0].imports.length)
  throw Error('The offline bundle must have no external dependencies');
const code = files[0].code;
if (/<\/script/i.test(code)) throw Error('Unsafe inline script terminator');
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
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'\">\n<title>",
  )
  .replace('@icon', () => data('brand/icon.svg', 'image/svg+xml'))
  .replace('@plan', encodeURIComponent(JSON.stringify(plan)))
  .replace('/*@css*/', () => styles)
  .replace('/*@code*/', () => code)
  .replaceAll('@version', version)
  .replace('@notices', () =>
    notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  );
if (/@(DISPLAY|MONO|FONT|WORK|ROTATE|BASE|icon|plan|version|notices)\b/.test(output))
  throw Error('Missing local asset');

mkdirSync('../dist', { recursive: true });
write('../dist/index.html', output);
