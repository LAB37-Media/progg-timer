import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { chromium, webkit, firefox } from 'playwright';
import { readPlan } from '../source/workout.ts';

const url = new URL('../dist/index.html', import.meta.url).href;
const sizes = [
  [320, 568],
  [375, 600],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
  [844, 390],
  [568, 320],
];
async function fits(page) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const issues = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const errors = [];
      if (
        document.documentElement.scrollWidth > innerWidth + 1 ||
        document.documentElement.scrollHeight > innerHeight + 1
      )
        errors.push('Viewport overflow');
      const nodes = document.querySelectorAll(
        'main button,#intervals small,#phase,#ink,#context,.row strong,#detail,#rail',
      );
      for (const node of nodes) {
        const b = node.getBoundingClientRect();
        if (!b.width || !b.height) continue;
        if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1)
          errors.push(node.id + ' off screen');
        if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1)
          errors.push(node.id + ' clipped');
        const board = node.closest('#board')?.getBoundingClientRect();
        if (board && (b.top < board.top - 1 || b.bottom > board.bottom + 1))
          errors.push(node.id + ' outside clock');
      }
      return errors;
    });
    assert.deepEqual(issues, [], width + ' x ' + height + ' ' + issues.join(', '));
  }
  await page.setViewportSize({ width: 390, height: 844 });
}
for (const engine of [chromium, webkit, firefox]) {
  test(engine.name() + ' workout, preview, offline card and live rotation', async (t) => {
    const browser = await engine.launch(
      engine === chromium ? { channel: 'chromium', args: ['--mute-audio'] } : {},
    );
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) errors.push(request.url());
    });
    await page.addInitScript(() => {
      window.tones = [];
      window.AudioContext = class {
        state = 'suspended';
        constructor() {
          window.contexts++;
          window.ctx = this;
        }
        currentTime = 0;
        async resume() {
          if (window.denyAudio) throw Error('Audio unavailable');
          await Promise.resolve();
          this.state = 'running';
        }
        createOscillator() {
          const frequency = { value: 0 };
          return {
            frequency,
            connect() {},
            stop() {},
            start() {
              window.tones.push(frequency.value);
            },
          };
        }
        createGain() {
          return {
            connect() {},
            gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          };
        }
      };
      window.contexts = 0;
      let ms = 0;
      Object.defineProperty(performance, 'now', { value: () => ms });
      window.advance = (delta) => {
        ms += delta;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const click = (id) => page.click('#' + id);
    const text = (id) => page.textContent('#' + id);
    const advance = (ms) => page.evaluate((delta) => window.advance(delta), ms);
    await page.goto(url);
    await fits(page);
    await click('edit');
    await click('addStation');
    assert.equal(await page.isDisabled('#apply'), true);
    await page.fill('#stationE', 'Jump rope');
    assert.equal(await text('estimate'), '13:10 total · No final rest');
    await click('cancel');
    await click('second');
    await page.locator('#scrub button').nth(1).click();
    assert.equal(await text('phase'), 'Rest & rotate');
    assert.equal(await page.textContent('.row strong'), 'Row');
    await fits(page);
    await t.test('The rotation and its source stay accessible on a short screen', async () => {
      await page.setViewportSize({ width: 568, height: 320 });
      await click('inspect');
      assert.equal(JSON.parse(await text('payload')).atMs, 70000);
      assert.equal(await page.getAttribute('.cueFiles a', 'href'),
        'https://github.com/LAB37-Media/progg-timer/blob/main/source/events.ts');
      assert.ok(await page.locator('#inspector').evaluate((d) => d.scrollHeight <= d.clientHeight + 1));
      await click('closeInspector');
      await page.setViewportSize({ width: 390, height: 844 });
    });
    await click('second');
    assert.equal(await page.evaluate(() => window.contexts), 0);
    assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'true');
    await click('exchange');
    await t.test('Offline copies include the GPL, credits and matching source link without an install prompt', async () => {
      assert.equal(await page.isVisible('#install'), false);
      assert.equal(await page.getAttribute('.credits > a', 'href'), 'https://github.com/LAB37-Media/progg-timer');
      await click('license');
      const terms = await page.textContent('#notices');
      for (const name of ['LICENSE', 'source/vendor/LICENSE', 'source/fonts/Inter-OFL.txt']) {
        assert.ok(terms.includes(readFileSync(new URL('../' + name, import.meta.url), 'utf8')));
      }
      const { version, license } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      assert.ok(terms.includes('SPDX-License-Identifier: ' + license));
      assert.equal(await page.getAttribute('#legal a', 'href'),
        'https://github.com/LAB37-Media/progg-timer/archive/refs/tags/v' + version + '.zip');
      await click('closeLegal');
      const [copy] = await Promise.all([page.waitForEvent('download'), click('share')]);
      const savedHTML = readFileSync(await copy.path(), 'utf8');
      assert.ok(savedHTML.includes('SPDX-License-Identifier: GPL-3.0-only'));
      assert.ok(savedHTML.includes('id="notices"'));
      assert.ok(!savedHTML.includes('<link rel="manifest"'));
    });
    await t.test('Sharing keeps the workout card readable in landscape', async () => {
      await page.setViewportSize({ width: 568, height: 320 });
      assert.ok((await page.locator('#card').boundingBox()).height > 180);
      assert.ok(await page.locator('#transfer').evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
      await page.setViewportSize({ width: 390, height: 844 });
    });
    const [download] = await Promise.all([page.waitForEvent('download'), click('saveCard')]);
    const image = readFileSync(await download.path());
    const saved = readPlan(new Uint8Array(image).buffer);
    assert.deepEqual(saved[6], ['SkiErg', 'Row', 'Sled push', 'Wall balls']);
    await click('closeCard');
    const choose = (mode) => page.click('[data-mode="' + mode + '"]');
    const selected = (selector) => page.getAttribute(selector, 'aria-pressed');
    await t.test('Timer keeps each format and the chosen length', async () => {
      assert.deepEqual(await page.locator('#quick button').allTextContents(), [
        'Timer',
        'Rounds',
        'Stations',
      ]);
      await choose('Timer');
      assert.equal(await text('seconds'), '5:00');
      assert.deepEqual(await page.locator('#timerOptions button').allTextContents(), [
        'Count down AMRAP',
        'Count up For time',
      ]);
      assert.equal(await selected('[data-mode="Countdown"]'), 'true');
      await page.click('#durations [value="180"]');
      await choose('For time');
      assert.equal(await text('seconds'), '0:00');
      assert.equal(await text('detail'), 'No cap');
      assert.equal(await selected('#caps [value="0"]'), 'true');
      await page.click('#caps .custom');
      assert.match(await text('estimate'), /No cap/);
      await page.fill('#mins', '12');
      await page.fill('#secs', '30');
      await click('apply');
      assert.equal(await text('summary'), '12:30 cap · 10s count-in');
      await page.click('#caps [value="0"]');
      await click('second');
      await page.locator('#scrub button').last().click();
      assert.equal(await text('seconds'), '1:00');
      assert.ok(!/Infinity|NaN/.test(await page.textContent('main')));
      await click('second');
      await choose('Countdown');
      assert.equal(await text('seconds'), '3:00');
    });
    await t.test('legacy AMRAP links retain their duration and title under Count down', async () => {
      const legacy = ['AMRAP', 'Pull-ups', 600, 0, 1, 5, []];
      await page.evaluate(
        (plan) => (location.hash = 'gym1=' + encodeURIComponent(JSON.stringify(plan))),
        legacy,
      );
      await page.waitForFunction(() => document.getElementById('name').textContent === 'Pull-ups');
      assert.equal(await selected('[data-mode="Countdown"]'), 'true');
      assert.equal(await text('seconds'), '10:00');
      await choose('For time');
      await choose('Countdown');
      assert.deepEqual(JSON.parse(decodeURIComponent(new URL(page.url()).hash.slice(6))), legacy);
    });
    await click('editTime');
    await page.fill('#mins', '7');
    await page.fill('#secs', '65');
    assert.equal(await page.isDisabled('#apply'), true);
    await page.fill('#secs', '30');
    await page.selectOption('#lead', '5');
    await click('apply');
    assert.equal(await text('summary'), '7:35 total · 5s count-in');
    await fits(page);
    await t.test('Every adjusts EMOM, keeps the count and cues each 90-second boundary', async () => {
      await choose('Rounds');
      assert.equal(await selected('[data-mode=Every]'), 'true');
      assert.equal(await text('name'), 'EMOM');
      await fits(page);
      await page.click('#intervals .custom');
      assert.equal(await text('workTitle'), 'Start every');
      assert.equal(await page.isVisible('#restLabel'), false);
      await page.fill('#rounds', '6');
      await page.fill('#titleInput', 'Front squats');
      await page.selectOption('#lead', '5');
      await click('apply');
      await page.click('#intervals [value="90"]');
      assert.equal(await text('name'), 'Front squats');
      assert.equal(await text('summary'), '9:05 total · 5s count-in');
      assert.equal(await text('detail'), '6 rounds');
      await click('extra');
      assert.equal(await text('detail'), '7 rounds');
      await click('fewer');
      await click('primary');
      assert.equal(await page.evaluate(() => window.contexts), 1);
      await advance(2000);
      await advance(1000);
      await advance(1000);
      await advance(1000);
      assert.deepEqual(await page.evaluate(() => window.tones), [600, 600, 600, 880]);
      assert.equal(await page.isVisible('#choices'), false);
      assert.equal(await page.isVisible('#extra'), false);
      for (let i = 1; i <= 6; i++) {
        assert.equal(await text('phase'), 'Work');
        assert.equal(await text('detail'), 'Round ' + i + ' / 6');
        assert.equal(await text('seconds'), '1:30');
        await advance(90000);
      }
      assert.equal(await text('phase'), 'Time');
      await click('primary');
    });
    await t.test('Tabata and Every retain separate settings across switches', async () => {
      await choose('Work + rest');
      await page.click('#splits [value="45"]');
      assert.equal(await text('detail'), '5 rounds');
      assert.equal(await text('summary'), '4:55 total · 10s count-in');
      await click('extra');
      await page.click('#splits [value="40"]');
      assert.equal(await text('detail'), '6 rounds');
      assert.equal(await text('context'), '0:20 rest between rounds');
      await click('tabata');
      assert.equal(await text('summary'), '4:00 total · 10s count-in');
      assert.equal(await text('detail'), '8 rounds');
      assert.equal(await text('context'), '0:10 rest between rounds');
      await fits(page);
      await click('extra');
      assert.equal(await selected('#tabata'), 'false');
      await page.click('#splits .custom');
      assert.equal(await page.isVisible('#restLabel'), true);
      await page.fill('#secs', '40');
      await page.fill('#restSecs', '20');
      await click('apply');
      await choose('Every');
      assert.equal(await selected('#intervals [value="90"]'), 'true');
      assert.equal(await text('name'), 'Front squats');
      await choose('Timer');
      assert.equal(await text('seconds'), '7:30');
      await choose('Rounds');
      assert.equal(await text('detail'), '6 rounds');
      await choose('Work + rest');
      assert.equal(await text('summary'), '8:50 total · 10s count-in');
      assert.equal(await text('seconds'), '0:40');
    });
    await t.test('Saved setups round-trip through the library on narrow and landscape displays', async () => {
      await click('libraryButton');
      await click('saveWorkout');
      await page.keyboard.press('Escape');
      await choose('Timer');
      await page.click('#durations .custom');
      assert.equal(await page.isVisible('#editor'), true);
      await page.fill('#mins', '17');
      await page.fill('#secs', '15');
      await click('apply');
      assert.equal(await selected('#durations .custom'), 'true');
      await click('libraryButton');
      for (const [width, height] of [[320, 568], [568, 320], [390, 844]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.locator('#library').evaluate((d) =>
          d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 1 &&
          d.querySelector('.shelf').clientHeight >= 80));
      }
      await page.locator('.loadWorkout').filter({ hasText: '0:40 / 0:20' }).click();
      assert.equal(await text('summary'), '8:50 total · 10s count-in');
      assert.equal(await text('phase'), 'Ready');
    });
    await page.setInputFiles('#cardFile', { name: 'workout.png', mimeType: 'image/png', buffer: image });
    await page.waitForFunction(() => document.getElementById('name').textContent === 'Engine circuit');
    assert.equal(await text('summary'), '10:30 total · 10s count-in');
    await click('primary');
    await advance(10000);
    assert.equal(await text('phase'), 'Work');
    await advance(60000);
    assert.equal(await text('seconds'), '0:20');
    assert.equal(await text('phase'), 'Rest & rotate');
    assert.equal(await page.textContent('.row strong'), 'Row');
    await advance(20000);
    assert.equal(await text('phase'), 'Work');
    assert.equal(await page.textContent('.row strong'), 'Row');
    await advance(540000);
    assert.equal(await text('phase'), 'Time');
    await t.test('For time finishes early or reaches its cap without including the count-in', async () => {
      await click('primary');
      await choose('Timer');
      await choose('For time');
      await click('primary');
      await advance(10000);
      assert.equal(await text('seconds'), '0:00');
      await advance(5412300);
      assert.equal(await text('seconds'), '90:12');
      await click('primary');
      assert.ok(!/Infinity|NaN/.test(await page.textContent('main')));
      await click('second');
      assert.equal(await text('phase'), 'Finished');
      assert.equal(await text('seconds'), '90:12');
      await click('primary');
      await page.click('#caps [value="600"]');
      assert.equal(await text('summary'), '10:00 cap · 10s count-in');
      await click('primary');
      assert.equal((await text('second')).trim(), 'Skip count-in');
      await advance(10000);
      assert.equal(await text('seconds'), '0:00');
      await advance(462700);
      assert.equal(await text('seconds'), '7:42');
      assert.equal((await text('second')).trim(), 'Finish');
      await click('second');
      await advance(60000);
      assert.equal(await text('phase'), 'Finished');
      assert.equal(await text('seconds'), '7:42');
      assert.equal(await page.evaluate(() => window.tones.at(-1)), 330);
      await click('primary');
      assert.equal(await text('seconds'), '0:00');
      assert.equal(await selected('#caps [value="600"]'), 'true');
      await click('primary');
      await click('second');
      await advance(600000);
      assert.equal(await text('phase'), 'Time cap');
      assert.equal(await text('seconds'), '10:00');
      await click('primary');
      await choose('Countdown');
      await page.click('#durations [value="600"]');
      await click('primary');
      await click('second');
      await advance(17000);
      assert.equal(await text('seconds'), '9:43');
      assert.equal((await text('second')).trim(), '15 sec');
      await advance(583000);
      assert.equal(await text('seconds'), '0:00');
      assert.equal(await text('context'), '10:00 complete');
    });
    await t.test('a delayed image cannot replace a newer workout link', async () => {
      await page.evaluate(() => {
        const original = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
          File.prototype.arrayBuffer = original;
          return original.call(this).then(
            (bytes) =>
              new Promise((resolve) => {
                window.finishRead = () => resolve(bytes);
              }),
          );
        };
      });
      await page.setInputFiles('#cardFile', { name: 'slow.png', mimeType: 'image/png', buffer: image });
      await page.waitForFunction(() => typeof window.finishRead === 'function');
      const hash = '#gym1=' + encodeURIComponent(JSON.stringify(['Countdown', 'Warm-up', 120, 0, 1, 0, []]));
      await page.evaluate((next) => (location.hash = next), hash);
      await page.waitForFunction(() => document.getElementById('name').textContent === 'Warm-up');
      await page.evaluate(async () => {
        window.finishRead();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      assert.equal(await text('name'), 'Warm-up');
      assert.equal(await page.evaluate(() => location.hash), hash);
    });

    await t.test('one second of rest gets exactly one tone even when the digits stay the same', async () => {
      await page.evaluate(() => {
        location.hash = 'gym1=' + encodeURIComponent(JSON.stringify(['Rounds', 'Short', 12, 1, 2, 0, []]));
      });
      await page.waitForFunction(() => document.getElementById('name').textContent === 'Short');
      await page.evaluate(() => {
        window.tones.length = 0;
        window.ctx.state = 'interrupted';
      });
      await click('primary');
      await advance(11000);
      assert.equal(await text('seconds'), '0:01');
      await advance(1000);
      assert.equal(await text('phase'), 'Rest');
      assert.equal(await text('seconds'), '0:01');
      await advance(100);
      await advance(900);
      assert.equal(await text('phase'), 'Work');
      assert.deepEqual(await page.evaluate(() => window.tones), [880, 440, 880]);
    });
    await t.test(
      'mute persists across reloads, a blocked speaker retries without stopping the clock',
      async () => {
        await advance(12000);
        assert.equal(await text('phase'), 'Time');
        assert.equal(await page.evaluate(() => window.tones.at(-1)), 330);
        await click('sound');
        assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false');
        await page.reload();
        assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false');
        await click('primary');
        await advance(5000);
        assert.equal(await page.evaluate(() => window.contexts), 0);
        await page.evaluate(() => {
          window.denyAudio = true;
        });
        await click('sound');
        assert.match(await text('info'), /retry sound/i);
        assert.equal(await text('seconds'), '0:07');
        await page.evaluate(() => {
          window.denyAudio = false;
        });
        await click('sound');
        assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'true');
        await advance(7000);
        assert.deepEqual(await page.evaluate(() => window.tones), [600, 440]);
      },
    );
    assert.deepEqual(errors, []);
  });
}
