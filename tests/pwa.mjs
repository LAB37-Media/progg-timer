import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { chromium } from 'playwright';

// Service workers require a trustworthy origin. Only serve the built, public files.
async function fixture(t, options = {}) {
  const root = new URL('../dist/site/', import.meta.url);
  const files = new Map(readdirSync(root).map((name) => [name, readFileSync(new URL(name, root))]));
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
  };
  const server = createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
    const mime = types[extname(name)];
    if (!mime || !files.has(name)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' }).end(files.get(name));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const home = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    server.closeAllConnections();
    server.close();
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  context.setDefaultTimeout(7500);
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  t.after(() => assert.deepEqual(errors, []));
  return { files, home, context };
}

test('A web link works immediately and can reopen offline without storing any class URLs', async (t) => {
  const { home, context, files } = await fixture(t);
  const page = await context.newPage();
  await page.goto(home + '#90');
  assert.equal(await page.textContent('#name'), 'Every 1:30');
  assert.equal(await page.textContent('#summary'), '9:10 total · 10s count-in');
  assert.equal(await page.textContent('#phase'), 'Ready');
  const cdp = await context.newCDPSession(page);
  const { errors } = await cdp.send('Page.getAppManifest');
  assert.deepEqual(errors, []);
  const manifest = JSON.parse(files.get('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  for (const asset of [...manifest.icons, ...manifest.screenshots]) {
    const png = files.get(asset.src.slice(1));
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), asset.sizes);
  }
  await page.click('#install');
  await page.waitForSelector('#offlineStatus[data-ready="true"]');
  await page.keyboard.press('Escape');
  const saved = await page.evaluate(async () => {
    const name = (await caches.keys()).find((n) => n.startsWith('progg-timer-'));
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => request.url);
  });
  assert.ok(saved.includes(home));
  assert.ok(saved.includes(home + 'manifest.webmanifest'));
  assert.ok(!saved.includes(home + 'tablet.png'));
  assert.ok(!saved.includes(home + 'phone.png'));
  assert.ok(saved.every((url) => url.startsWith(home) && !url.includes('#') && !url.includes('?')));
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  const response = await reopened.goto(home + '?ref=test#90');
  assert.ok(response.fromServiceWorker());
  assert.equal(await reopened.textContent('#detail'), '6 rounds');
  await reopened.click('#primary');
  assert.equal(await reopened.textContent('#phase'), 'Get ready');
  assert.equal(await reopened.isVisible('#install'), false);
  await reopened.click('#second');
  assert.equal(await reopened.textContent('#phase'), 'Work');
  await reopened.click('#primary');
  await reopened.reload();
  assert.equal(await reopened.textContent('#phase'), 'Paused');
  const fresh = await context.newPage();
  await fresh.goto(home);
  assert.equal(await fresh.textContent('#phase'), 'Ready');
  assert.equal(await fresh.textContent('#name'), 'Countdown');
  await fresh.setInputFiles('#cardFile', 'examples/Miami-circuit.png');
  await fresh.waitForFunction(() => document.getElementById('name').textContent === 'Miami circuit');
  await fresh.click('#second');
  await fresh.getByRole('button', { name: /Rotate/ }).click();
  await fresh.click('#inspect');
  assert.equal(JSON.parse(await fresh.textContent('#payload')).atMs, 220000);
});

test('Favourites reopen offline with their stations and count-in. Only starts enter Recent', async (t) => {
  const { home, context } = await fixture(t);
  const page = await context.newPage();
  await page.goto(home);
  await page.click('#install');
  await page.waitForSelector('#offlineStatus[data-ready="true"]');
  await page.keyboard.press('Escape');
  await page.setInputFiles('#cardFile', 'examples/Miami-circuit.png');
  await page.waitForFunction(() => document.getElementById('name').textContent === 'Miami circuit');
  await page.click('#libraryButton');
  await page.click('#saveWorkout');
  assert.equal(await page.getAttribute('#saveWorkout', 'aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await page.click('#second');
  await page.click('#second');
  await page.close();

  await context.setOffline(true);
  const phone = await context.newPage();
  const click = (selector) => phone.click(selector);
  await phone.goto(home + '#90');
  await click('#libraryButton');
  assert.equal(await phone.isVisible('#clearRecent'), false);
  assert.match(await phone.innerText('.loadWorkout'), /Miami circuit/);
  assert.match(await phone.innerText('.loadWorkout'), /RowErg · SkiErg · Air runner · Sled push · Wall balls/);
  await phone.keyboard.press('Escape');
  await click('#primary');
  await click('#primary');
  await click('#third');
  await click('#primary');
  await click('#libraryButton');
  await click('.loadWorkout');
  assert.equal(await phone.textContent('#phase'), 'Ready');
  assert.equal(await phone.textContent('#summary'), '39:40 total · 10s count-in');
  assert.equal(await phone.textContent('#detail'), '5 stations · 2 laps');
  assert.equal(await phone.locator('#stations .row').count(), 5);
  await click('#libraryButton');
  assert.match(await phone.textContent('.loadWorkout'), /Every 1:30/);
  await click('.markWorkout');
  assert.equal(await phone.textContent('.shelfTitle'), 'Favourites');
  await click('#clearRecent');
  await click('.markWorkout');
  await phone.getByRole('button', { name: 'Undo' }).click();
  await click('.loadWorkout');
  assert.equal(await phone.textContent('#phase'), 'Ready');
  assert.equal(await phone.textContent('#detail'), '6 rounds');
  assert.equal(await phone.textContent('#summary'), '9:10 total · 10s count-in');
  await click('#libraryButton');
  assert.equal(await phone.isVisible('#clearRecent'), false);
  assert.match(await phone.innerText('.loadWorkout'), /Miami circuit/);
});

test('Blocked storage leaves a usable library and a startable timer', async (t) => {
  const { home, context } = await fixture(t);
  const page = await context.newPage();
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Denied', 'SecurityError'); },
  }));
  await page.goto(home);
  await page.click('#libraryButton');
  await page.click('#saveWorkout');
  assert.match(await page.textContent('.libraryNote'), /this tab/);
  await page.keyboard.press('Escape');
  await page.click('[data-mode=Rounds]');
  await page.click('#libraryButton');
  await page.click('.loadWorkout');
  assert.equal(await page.textContent('#seconds'), '5:00');
  await page.click('#primary');
  assert.equal(await page.textContent('#phase'), 'Get ready');
  assert.equal(await page.isVisible('#libraryButton'), false);
});

test('Install is optional, uses a single prompt per request and stays out of standalone mode', async (t) => {
  const { home, context } = await fixture(t);
  const page = await context.newPage();
  await page.goto(home);
  for (const width of [320, 360, 375, 390, 402, 412, 430, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await page.evaluate(async () => {
      await document.fonts.ready;
      const tools = document.querySelector('.tools').getBoundingClientRect();
      const brand = document.querySelector('h1').getBoundingClientRect();
      return brand.right <= tools.left && tools.right <= innerWidth && document.body.scrollWidth <= innerWidth;
    });
    assert.ok(fits, 'Header width ' + width);
  }
  await page.evaluate(() => {
    window.prompts = 0;
    const offer = new Event('beforeinstallprompt', { cancelable: true });
    offer.prompt = async () => { window.prompts++; };
    window.dispatchEvent(offer);
  });
  await page.click('#install');
  assert.equal(await page.evaluate(() => window.prompts), 0);
  await page.click('#installNow');
  assert.equal(await page.evaluate(() => window.prompts), 1);
  assert.equal(await page.isVisible('#installNow'), false);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  assert.equal(await page.isVisible('#installation'), false);
  assert.equal(await page.isVisible('#install'), false);
  const standalone = await context.newPage();
  await standalone.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await standalone.goto(home);
  assert.equal(await standalone.isVisible('#install'), false);
  await standalone.click('#exchange');
  await standalone.getByText('Offline ready.', { exact: false }).first().waitFor();
});

test('A phone shares a ready workout only on request, and keeps edits in the link', async (t) => {
  const { home, context } = await fixture(t, { hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.sent = [];
    Object.defineProperty(navigator, 'share', { value: async (data) => {
      window.sent.push(data.url);
      if (window.sent.length === 1) throw new DOMException('Cancel', 'AbortError');
    } });
  });
  await page.goto(home + '#90');
  await page.click('#exchange');
  assert.deepEqual(await page.evaluate(() => window.sent), []);
  await page.click('#share');
  assert.deepEqual(await page.evaluate(() => window.sent), [home + '#90']);
  await page.click('#closeCard');
  await page.click('#extra');
  await page.click('#exchange');
  await page.click('#share');
  const link = await page.evaluate(() => window.sent[1]);
  assert.ok(link.startsWith(home + '#gym1='));
  const partner = await context.newPage();
  await partner.goto(link);
  assert.equal(await partner.textContent('#detail'), '7 rounds');
  assert.equal(await partner.textContent('#phase'), 'Ready');
});

test('The focused field and Save stay above a phone keyboard', async (t) => {
  const { home, context } = await fixture(t);
  const page = await context.newPage();
  await page.goto(home + '#90');
  await page.click('#editTime');
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { value: 460 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  for (const id of ['#mins', '#rounds', '#apply']) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.y > 0 && box.y + box.height <= 460, id);
  }
  await page.fill('#rounds', '8');
  await page.click('#apply');
  assert.equal(await page.textContent('#detail'), '8 rounds');
});

test('An incomplete cache never claims offline readiness and the online timer still runs', async (t) => {
  const { home, files, context } = await fixture(t);
  files.delete('timer-512.png');
  const page = await context.newPage();
  await page.goto(home);
  await page.click('#install');
  await page.waitForSelector('#offlineStatus[data-ready="false"]');
  assert.equal(await page.evaluate(async () => !!(await caches.match('/'))), false);
  await page.click('#closeInstall');
  await page.click('#exchange');
  assert.match(await page.textContent('#cardStatus'), /Offline access unavailable/);
  await page.click('#closeCard');
  await page.click('#primary');
  assert.equal(await page.textContent('#phase'), 'Get ready');
});

test('A new version is ready on the next launch without interrupting the current workout', async (t) => {
  const { home, files, context } = await fixture(t);
  const page = await context.newPage();
  await page.goto(home + '#90');
  await page.waitForSelector('#offlineStatus[data-ready="true"]', { state: 'attached' });
  await page.click('#primary');
  await page.click('#second');
  assert.equal(await page.textContent('#phase'), 'Work');

  const sw = files.get('sw.js').toString();
  const oldName = sw.match(/progg-timer-[a-f0-9]{20}/)[0];
  const newName = 'progg-timer-updated';
  files.set('sw.js', Buffer.from(sw.replace(oldName, newName)));
  files.set('index.html', Buffer.from(files.get('index.html').toString()
    .replace('<head>', '<head><meta name="new-version">')));
  await page.evaluate(async () => {
    await caches.open('another-app');
    await (await navigator.serviceWorker.getRegistration('/')).update();
  });
  await page.waitForFunction(async ([oldName, newName]) =>
    await caches.has(newName) && !(await caches.has(oldName)), [oldName, newName]);
  assert.ok(await page.evaluate(() => caches.has('another-app')));
  assert.equal(await page.locator('meta[name="new-version"]').count(), 0);
  assert.equal(await page.textContent('#phase'), 'Work');
  await context.setOffline(true);
  const next = await context.newPage();
  const response = await next.goto(home);
  assert.ok(response.fromServiceWorker());
  assert.equal(await next.locator('meta[name="new-version"]').count(), 1);
});
