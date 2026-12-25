import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';

const url = new URL('../dist/index.html#90', import.meta.url).href;

// Use a separate audio clock. A callback records when the tone was queued and
// when the audio engine would play it, including cancellation before playback.
test('Tones are queued ahead and a pause, mute or skipped count-in cancels the future cue', async (t) => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4500);
  await page.addInitScript(() => {
    let ms = 0;
    window.events = [];
    Object.defineProperty(performance, 'now', { value: () => ms });
    window.to = (next) => {
      ms = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    window.AudioContext = class {
      state = 'running';
      constructor() {
        window.context = this;
      }
      get currentTime() {
        return ms / 1000;
      }
      async resume() {}
      createGain() {
        return {
          connect() {},
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        };
      }
      createOscillator() {
        const frequency = { value: 0 };
        let cue;
        return {
          frequency,
          connect() {},
          start(when) {
            cue = { hz: frequency.value, queued: ms, when: Math.round(when * 1000), cancelled: false };
            window.events.push(cue);
          },
          stop(end) {
            if (end === undefined && cue.when > ms) cue.cancelled = true;
          },
        };
      }
    };
  });
  const to = (ms) => page.evaluate((n) => window.to(n), ms);
  const events = () => page.evaluate(() => window.events);
  await page.goto(url);
  await page.click('#primary');
  await to(6500);
  assert.deepEqual(await events(), [{ hz: 600, queued: 6500, when: 7000, cancelled: false }]);
  await page.click('#primary');
  assert.equal((await events())[0].cancelled, true);
  await to(7600);
  assert.equal((await events()).length, 1);
  await page.click('#primary');
  assert.equal((await events())[1].when, 8100);
  await page.click('#sound');
  assert.equal((await events())[1].cancelled, true);
  await to(8500);
  await page.click('#sound');
  await page.click('#second');
  const played = (await events()).filter((x) => !x.cancelled);
  assert.ok(played.every((x) => x.when <= 8500));
  assert.equal(played.filter((x) => x.hz === 880).length, 1);
  await to(98000); // 500 ms before the next 90-second boundary
  const next = (await events()).at(-1);
  assert.deepEqual(next, { hz: 880, queued: 98000, when: 98500, cancelled: false });
  await to(98800);
  assert.equal(await page.textContent('#detail'), 'Round 2 / 6');
  assert.equal((await events()).filter((x) => x.when === 98500).length, 1);
  // The queued finish has no polling interval left. A resume notification
  // or visibility update arriving before it plays must not queue it again.
  const finishMs = 8500 + 6 * 90 * 1000;
  await to(finishMs - 500);
  await page.evaluate(() => window.context.onstatechange());
  await to(finishMs - 490);
  await to(finishMs);
  assert.equal(await page.textContent('#phase'), 'Time');
  assert.deepEqual(
    (await events()).filter((x) => x.hz === 330),
    [{ hz: 330, queued: finishMs - 500, when: finishMs, cancelled: false }],
  );
});
