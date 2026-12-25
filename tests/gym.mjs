import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

async function waitFor(condition, limit = 3000) {
  const expiry = Date.now() + limit;
  while (!condition()) {
    if (Date.now() > expiry) throw Error('Timed out waiting for ' + condition);
    await delay(25);
  }
}

// All traffic stays on this machine. A fake device records the HTTP contract.
// No device discovery or real tokens, including on a fully configured gym host.
async function fixture(t, hardware) {
  const token = randomUUID();
  const calls = [];
  const outputs = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({
      url: req.url,
      body: JSON.parse(Buffer.concat(chunks).toString()),
      authorized: req.headers.authorization === 'Bearer ' + token,
    });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  });
  outputs.listen(0, '127.0.0.1');
  await once(outputs, 'listening');
  const endpoint = 'http://127.0.0.1:' + outputs.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'progg-room-'));
  const config = join(dir, 'gym.local.json');
  writeFileSync(
    config,
    JSON.stringify({
      listen: '127.0.0.1:0',
      ...(hardware
        ? {
            wled: { url: endpoint, base: 1, work: 2, rest: 3 },
            sonos: { home_assistant: endpoint, entity: 'media_player.test', volume: 63 },
          }
        : {}),
    }),
  );
  const bin = resolve(
    process.env.CARGO_TARGET_DIR || 'target',
    'debug',
    process.platform === 'win32' ? 'progg-gym.exe' : 'progg-gym',
  );
  const app = spawn(bin, ['--config', config], { env: { ...process.env, PROGG_HA_TOKEN: token } });
  const errors = [];
  let output = '';
  app.stdout.on('data', (chunk) => {
    output += chunk;
  });
  app.stderr.on('data', (chunk) => errors.push(chunk.toString().slice(0, 200)));
  app.on('error', (err) => errors.push(err.message));
  t.after(async () => {
    if (app.exitCode === null && app.pid) {
      app.kill();
      await once(app, 'exit');
    }
    outputs.closeAllConnections();
    outputs.close();
    rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  await waitFor(() => output.includes('Coach http://') || errors.length);
  assert.deepEqual(errors, []);
  const url = output.match(/Coach (http:\/\/127\.0\.0\.1:\d+\/)/)[1];
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  t.after(() => browser.close());
  async function screen(display) {
    const page = await browser.newPage({
      viewport: display ? { width: 1280, height: 720 } : { width: 390, height: 844 },
    });
    page.setDefaultTimeout(5800);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 160));
    });
    page.on('request', (req) => {
      if (req.url().startsWith('http') && !req.url().startsWith(url))
        errors.push('Unexpected request outside the room');
    });
    await page.goto(url + (display ? 'display' : ''));
    await page.waitForSelector('#room i.connected', { state: 'attached' });
    return page;
  }
  const coach = await screen(false),
    tv = await screen(true);
  return { url, screen, coach, tv, calls };
}
const phase = (page, label) =>
  page.waitForFunction((value) => document.getElementById('phase').textContent === value, label);

test('Two clients share the native clock. Rejoining a class needs no replay or reset', async (t) => {
  const { url, screen, coach, tv, calls } = await fixture(t, false);
  assert.equal(await coach.isVisible('#install'), false);
  assert.equal(await tv.isVisible('#primary'), false);
  assert.equal(await coach.textContent('#summary'), '10:30 total · 10s count-in');
  await coach.click('#sound');
  await coach.click('#primary');
  await phase(tv, 'Get ready');
  await coach.click('#second');
  await phase(tv, 'Work');
  await coach.click('#second');
  await tv.waitForFunction(() => document.getElementById('seconds').textContent === '1:15');
  const late = await screen(true);
  await phase(late, 'Work');
  assert.equal(await late.textContent('#detail'), await coach.textContent('#detail'));
  await coach.click('#primary');
  await phase(tv, 'Paused');
  await phase(late, 'Paused');
  await phase(coach, 'Paused');
  assert.equal(await tv.textContent('#seconds'), await coach.textContent('#seconds'));
  await coach.click('#second');
  await tv.waitForFunction(() => document.querySelector('.row strong').textContent === 'Row');
  await late.waitForFunction(() => document.querySelector('.row strong').textContent === 'Row');
  assert.equal(await late.textContent('#seconds'), '0:20');
  await coach.click('#primary');
  await phase(tv, 'Rest & rotate');
  await tv.reload();
  await phase(tv, 'Rest & rotate');
  assert.equal(await tv.textContent('.row strong'), 'Row');
  await coach.click('#primary');
  await phase(tv, 'Paused');
  await phase(coach, 'Paused');
  // A wall socket never gains control, even on the coach machine.
  const rejected = await tv.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket('/room/display');
        let sent = false;
        ws.onerror = () => reject(Error('WebSocket failure'));
        ws.onmessage = (e) => {
          const state = JSON.parse(e.data);
          if (!sent) {
            sent = true;
            ws.send(JSON.stringify({ action: 'resume', revision: state.revision }));
          } else {
            ws.close();
            resolve(state.problem);
          }
        };
      }),
  );
  assert.match(rejected, /read-only/);
  assert.equal(await coach.textContent('#phase'), 'Paused');
  await coach.click('#third');
  await coach.click('#primary');
  await phase(tv, 'Ready');
  assert.equal(await tv.textContent('#seconds'), '1:00');
  const badOrigin = await fetch(url + 'room/coach', { headers: { Origin: 'https://external.invalid' } });
  assert.equal(badOrigin.status, 403);
  assert.deepEqual(calls, []);
});

test('Preview is silent. Real boundaries drive WLED playlists and Sonos announcements once each', async (t) => {
  const { coach, tv, url, calls } = await fixture(t, true);
  assert.equal(await coach.isVisible('#sound'), false);
  await coach.click('#second');
  await coach.locator('#scrub button').nth(1).click();
  await phase(coach, 'Rest & rotate');
  assert.equal(await tv.textContent('#phase'), 'Ready');
  await coach.click('#second');
  assert.deepEqual(calls, []);
  await coach.click('[data-mode="Rounds"]');
  await coach.waitForSelector('#roundOptions');
  await coach.click('[data-mode="Work + rest"]');
  await coach.waitForSelector('#splits');
  await coach.click('#edit');
  await coach.fill('#mins', '0');
  await coach.fill('#secs', '10');
  await coach.fill('#restMins', '0');
  await coach.fill('#restSecs', '1');
  await coach.fill('#rounds', '2');
  await coach.selectOption('#lead', '0');
  await coach.click('#apply');
  await coach.waitForFunction(
    () => document.getElementById('summary').textContent === '0:21 total · No count-in',
  );
  await coach.click('#primary');
  await phase(tv, 'Work');
  await waitFor(() => calls.length >= 2);
  await tv.waitForFunction(() => document.getElementById('phase').textContent === 'Time', null, {
    timeout: 24500,
  });
  await waitFor(() => calls.length >= 8);
  const lights = calls.filter((x) => x.url === '/json/state');
  assert.deepEqual(
    lights.map((x) => x.body.playlist.ps[0]),
    [2, 3, 2, 3],
  );
  assert.ok(lights.every((x) => x.body.playlist.end === 1 && x.body.playlist.repeat === 1 && !x.authorized));
  assert.ok(lights[1].body.playlist.dur[0] <= 10);
  const alerts = calls.filter((x) => x.url === '/api/services/media_player/play_media');
  assert.deepEqual(
    alerts.map((x) => x.body.media_content_id),
    ['go', 'rest', 'go', 'finish'].map((name) => url + 'cues/' + name + '.mp3'),
  );
  assert.ok(alerts.every((x) => x.authorized && x.body.announce === true && x.body.extra.volume === 63));
  assert.equal(calls.length, 8);
  for (const x of alerts) {
    const res = await fetch(x.body.media_content_id, { headers: { Range: 'bytes=0-63' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal((await res.arrayBuffer()).byteLength, 64);
  }
});
