// Publish a small allowlist. Keep offline exports independent of the hosted URL.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const host = 'https://timer.progg.app';
const description = 'Start a free gym timer in your browser. Run intervals, EMOM, AMRAP or stations. Install on your phone or tablet for offline workouts.';
const metadata = [
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Progg Timer">',
  '<link rel="canonical" href="' + host + '/">',
  '<meta name="description" content="' + description + '">',
  '<meta property="og:type" content="website">',
  '<meta property="og:url" content="' + host + '/">',
  '<meta property="og:title" content="Progg Timer">',
  '<meta property="og:description" content="' + description + '">',
  '<meta property="og:image" content="' + host + '/room.png">',
  '<meta property="og:image:width" content="1280">',
  '<meta property="og:image:height" content="640">',
  '<meta property="og:image:alt" content="Four groups rotate to their next stations on a gym display.">',
  '<meta name="twitter:card" content="summary_large_image">',
];
const template = readFileSync('dist/index.html', 'utf8');
const page = template
  .replace(/<meta name="robots" content="noindex"\s*\/?>/, metadata.join('\n    '))
  .replace('img-src data:;', "img-src data: 'self'; manifest-src 'self'; worker-src 'self';");
if (page === template || page.includes('content="noindex"')) throw Error('Missing public page metadata');

const target = 'dist/site';
mkdirSync(target, { recursive: true });
const branding = [
  'manifest.webmanifest',
  'apple-touch-icon.png',
  'timer-192.png',
  'timer-512.png',
  'timer-maskable.png',
];
const previews = ['Room', 'Phone', 'Tablet'];
const assets = new Set(['index.html', 'sw.js', '_headers', ...branding]);
for (const name of previews) assets.add(name.toLowerCase() + '.png');
for (const entry of readdirSync(target, { withFileTypes: true })) {
  if (!assets.has(entry.name) || !entry.isFile()) throw Error('Unexpected public asset ' + entry.name);
}
writeFileSync(target + '/index.html', page);
for (const name of previews) copyFileSync('examples/' + name + '.png', target + '/' + name.toLowerCase() + '.png');
for (const name of branding) copyFileSync('source/brand/' + name, target + '/' + name);
// A change to any offline file triggers a new, atomic service worker install.
const sw = readFileSync('source/sw.js', 'utf8');
const revision = createHash('sha256').update(sw).update(page);
for (const name of branding) revision.update(name).update(readFileSync(target + '/' + name));
writeFileSync(
  target + '/sw.js',
  sw.replace('@revision', revision.digest('hex').slice(0, 20))
    .replace('@assets', JSON.stringify(['/', ...branding.map((name) => '/' + name)])),
);
writeFileSync(
  target + '/_headers',
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Cache-Control: no-cache',
    '',
  ].join('\n'),
);
