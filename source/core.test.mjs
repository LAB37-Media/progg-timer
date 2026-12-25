import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync as file } from 'node:fs';
import { blocksOf, at, digits, startOf, total } from './clock.ts';
import {
  pack,
  unpack,
  makePlan,
  readPlan,
  embedPlan,
  familyOf,
  formatOf,
  workoutName,
  roundWorkout,
} from './workout.ts';
import { stationsAt, cueList, sceneAt } from './events.ts';

const vector = ['Stations', 'Engine circuit', 60, 20, 2, 10, ['SkiErg', 'Row', 'Sled push', 'Wall balls']];
const blocks = blocksOf(makePlan(vector)),
  cues = cueList(blocks, vector[6]);
const testImage = file(new URL('../examples/Engine-circuit.png', import.meta.url));
test('Old timer links and cards pick the matching controls without changing their timing', () => {
  for (const [data, family, format] of [
    [vector, 'Stations', 'Stations'],
    [['Countdown', 'Warm-up', 240, 0, 1, 0, []], 'Timer', 'Countdown'],
    [['AMRAP', 'Sprint', 600, 0, 1, 5, []], 'Timer', 'Countdown'],
    [['For time', 'Chip', 900, 0, 1, 5, []], 'Timer', 'For time'],
    [['EMOM', 'EMOM', 60, 0, 10, 5, []], 'Rounds', 'Every'],
    [['Rounds', 'Every 90 seconds', 90, 0, 6, 10, []], 'Rounds', 'Every'],
    [['Rounds', 'Work', 60, 30, 6, 5, []], 'Rounds', 'Work + rest'],
    [['Tabata', 'Tabata', 20, 10, 8, 10, []], 'Rounds', 'Work + rest'],
  ]) {
    const saved = unpack(pack(data));
    assert.equal(familyOf(saved), family);
    assert.equal(formatOf(saved), format);
    assert.deepEqual(saved, data);
    assert.ok(makePlan(saved));
  }
});
test('Every and Work + rest have the same possible starts but distinct rest cues and endings', () => {
  const every = roundWorkout(90, 0, 6, 10);
  assert.equal(workoutName(every), 'Every 1:30');
  assert.equal(roundWorkout(60, 0, 10, 10)[0], 'EMOM');
  assert.equal(roundWorkout(20, 10, 8, 10)[0], 'Tabata');
  assert.equal(roundWorkout(20, 10, 9, 10)[0], 'Rounds');
  for (const data of [every, roundWorkout(60, 30, 6, 10)]) {
    const timeline = blocksOf(makePlan(data));
    const events = cueList(timeline, []);
    assert.deepEqual(
      events.filter((x) => x.event === 'work').map((x) => x.atMs),
      [10000, 100000, 190000, 280000, 370000, 460000],
    );
    assert.equal(events.filter((x) => x.event === 'rest').length, data === every ? 0 : 5);
    assert.equal(total(timeline), data === every ? 550 : 520);
  }
});
test('A portable image, a URL payload and an event sheet describe the same class', () => {
  const plan = readPlan(new Uint8Array(testImage).buffer);
  assert.deepEqual(plan, vector);
  assert.deepEqual(unpack(pack(plan)), plan);
  const reference = JSON.parse(
    file(new URL('../examples/Engine-circuit-cues.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual({ version: 1, durationMs: total(blocks) * 1000, cues }, reference);
});
test('The Miami photo card and its README link load the rotation on the gym screen', () => {
  const png = file(new URL('../examples/Miami-circuit.png', import.meta.url));
  assert.ok(png.length < 4 * 1024 * 1024);
  const data = readPlan(new Uint8Array(png).buffer);
  assert.ok(data);
  const readme = file(new URL('../README.md', import.meta.url), 'utf8');
  const link = `https://timer.progg.app/#gym1=${pack(data)}`;
  assert.ok(readme.includes(`](examples/Miami-circuit.png)](${link})`));
  const workout = blocksOf(makePlan(data));
  assert.equal(total(workout), 2380);
  const events = cueList(workout, data[6]);
  assert.equal(events.length, 81);
  const rotate = events.find((cue) => cue.event === 'rotate');
  assert.ok(rotate);
  assert.equal(rotate.atMs, 220000);
  assert.equal(rotate.durationMs, 30000);
  assert.deepEqual(rotate.groups, {
    A: 'SkiErg',
    B: 'Air runner',
    C: 'Sled push',
    D: 'Wall balls',
    E: 'RowErg',
  });
  assert.equal(sceneAt(events, 220000), 'coral');
  assert.equal(sceneAt(events, 223000), 'base');
});
test('Every timed boundary resolves on the correct side', () => {
  assert.equal(total(blocks), 630);
  assert.equal(blocks.filter((x) => x.kind === 'rest').length, 7);
  assert.equal(blocks.at(-1).kind, 'work');
  for (let i = 1; i <= blocks.length; i++) {
    const t = startOf(blocks, i);
    assert.equal(at(blocks, t - 0.001).i, i - 1);
    assert.equal(digits(at(blocks, t - 0.001)), '0:01');
    assert.equal(at(blocks, t).i, i);
  }
  assert.equal(at(blocks, 630).kind, 'done');
});
test('Two through six groups rotate once per recovery and stay at their destination', () => {
  for (let n = 2; n <= 6; n++) {
    const stations = Array.from({ length: n }, (_, i) => 'Station ' + (i + 1));
    const setup = makePlan(['Stations', 'Circuit', 60, 20, 2, 10, stations]);
    const events = cueList(blocksOf(setup), stations);
    const w = events.filter((x) => x.event === 'work');
    const r = events.filter((x) => x.event === 'rotate');
    assert.equal(w.length, 2 * n);
    assert.equal(r.length, 2 * n - 1);
    for (let i = 0; i < 2 * n; i++) {
      const expected = stations.map((_, k) => stations[(i + k) % n]);
      assert.deepEqual(Object.values(w[i].groups), expected);
      assert.deepEqual(
        stationsAt(stations, i).map((x) => x.station),
        expected,
      );
      if (i) assert.deepEqual(r[i - 1].groups, w[i].groups);
    }
  }
});
test('Only boundary cues change the light. The simulation restores the base scene after 3s', () => {
  assert.equal(cues.filter((x) => x.event === 'tick').length, 27);
  assert.ok(cues.filter((x) => x.event === 'tick').every((c) => c.light === null));
  assert.equal(sceneAt(cues, 9999), 'base');
  assert.equal(sceneAt(cues, 10000), 'lime');
  assert.equal(sceneAt(cues, 13000), 'base');
  assert.equal(sceneAt(cues, 69999), 'base');
  assert.equal(sceneAt(cues, 70000), 'coral');
  assert.equal(sceneAt(cues, 72999), 'coral');
  assert.equal(sceneAt(cues, 73000), 'base');
  assert.equal(sceneAt(cues, 90000), 'lime');
  assert.equal(sceneAt(cues, 630000), 'coral');
  assert.equal(sceneAt(cues, 633000), 'base');
  assert.equal(cues.filter((x) => x.atMs > 70000 && x.atMs < 90000).length, 0);
});
test('Short intervals cap the light hold at the next boundary', () => {
  const short = blocksOf(makePlan(['Rounds', 'Short', 12, 1, 2, 0, []]));
  const events = cueList(short, []);
  assert.equal(events.find((x) => x.event === 'rest').light.holdMs, 1000);
  assert.equal(sceneAt(events, 13000), 'lime');
});
test('Count up, count down, minute boundaries and the last rest', () => {
  const view = (mode) => blocksOf(makePlan([mode, mode, 600, 0, 1, 0, []]));
  assert.equal(digits(at(view('For time'), 2.1)), '0:02');
  assert.equal(digits(at(view('AMRAP'), 2.1)), '9:58');
  const emom = blocksOf(makePlan(['EMOM', 'Minute', 60, 0, 10, 0, []]));
  assert.equal(at(emom, 60).round, 1);
  assert.equal(digits(at(emom, 60)), '1:00');
  assert.equal(total(blocksOf(makePlan(['Tabata', 'Short', 20, 10, 8, 10, []]))), 240);
});
test('Only Count up can run without a cap and it has no scheduled finish', () => {
  const saved = ['For time', 'No cap', 0, 0, 1, 10, []];
  const open = blocksOf(makePlan(unpack(pack(saved))));
  assert.equal(total(open), Infinity);
  assert.equal(digits(at(open, 10)), '0:00');
  assert.equal(digits(at(open, 7212.35)), '120:02');
  const sheet = cueList(open, []);
  assert.deepEqual(
    sheet.map((x) => x.event),
    ['count_in', 'tick', 'tick', 'tick', 'work'],
  );
  assert.equal(sheet.at(-1).durationMs, null);
  assert.equal(sceneAt(sheet, 10000), 'lime');
  assert.equal(sceneAt(sheet, 13000), 'base');
  for (const mode of ['Rounds', 'Countdown', 'AMRAP', 'EMOM', 'Tabata'])
    assert.ok(!makePlan([mode, mode, 0, 0, 1, 10, []]));
});
test('Invalid fields, unsupported plans and damaged metadata are refused', () => {
  for (const bad of [
    null,
    [],
    [...vector, {}],
    ['Stations', 'Blank', 10, 5, 1, 10, ['', 'B']],
    ['Stations', 'Names', 10, 4, 1, 5, ['A', 'B']],
    ['Countdown', 'Timing', -1, 0, 1, 0, []],
    ['EMOM', 'Wrong interval', 59, 0, 1, 0, []],
    ['Rounds', 'Too long', 90, 20, 61, 0, []],
    ['Rounds', 'Unknown count-in', 20, 10, 2, 9, []],
    ['Stations', 'Control', 20, 5, 1, 0, ['A', 'X\u202d']],
  ])
    assert.ok(!makePlan(bad));
  const a = new Uint8Array(testImage);
  a[testImage.indexOf('GymTimer') + 30] ^= 1;
  assert.ok(!readPlan(a.buffer));
  assert.ok(!readPlan(a.buffer.slice(0, 40)));
});
test('A new card round-trips UTF-8 workout details and carries no running state', async () => {
  const png = new Blob(
    [
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==',
        'base64',
      ),
    ],
    { type: 'image/png' },
  );
  const plan = ['Stations', 'Intervals × 2', 60, 15, 2, 0, ['Rower', 'Björk', '🚲']];
  const saved = embedPlan(png, plan);
  assert.deepEqual(readPlan(await saved.arrayBuffer()), plan);
});
