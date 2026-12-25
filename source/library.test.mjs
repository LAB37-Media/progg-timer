import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Library, recentLimit, savedLimit } from './library.ts';
import { defaults, makePlan, roundWorkout, setupSummary } from './workout.ts';

function storage(t, data = null) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const db = {
    getItem: () => data,
    setItem: (key, value) => (data = value),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: db, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  return db;
}

const create = () => new Library('workouts', (value) => (makePlan(value) ? value : undefined));
const classPlan = defaults('Stations');
const workout = (n) => roundWorkout(90, 0, n, 5);

test('a late start confirmation writes to the surviving host, preserving its favourites', () => {
  let value = JSON.stringify({ saved: [classPlan], recent: [] });
  const host = { localStorage: { getItem: () => value, setItem: (_, data) => (value = data) } };
  create().started(workout(3), host);
  assert.deepEqual(JSON.parse(value), { saved: [classPlan], recent: [workout(3)] });
});

test('Favourites survive repeated starts and clearing recent timers across tabs', (t) => {
  storage(t);
  const a = create(),
    b = create();
  a.setSaved(classPlan, true);
  b.started(workout(1));
  a.started(workout(2));
  b.started(workout(1));
  assert.deepEqual(a.read(), { saved: [classPlan], recent: [workout(1), workout(2)] });
  for (let i = 3; i <= 18; i++) a.started(workout(i));
  assert.equal(b.read().recent.length, recentLimit);
  assert.deepEqual(b.read().recent.at(-1), workout(18 - recentLimit + 1));
  b.clearRecent();
  assert.deepEqual(a.read(), { saved: [classPlan], recent: [] });
});

test('A full shelf never evicts a favourite to make room and distinct count-ins stay separate', (t) => {
  storage(t);
  const book = create();
  for (let i = 1; i <= savedLimit; i++) book.setSaved(workout(i), true);
  const original = book.read().saved;
  assert.equal(original.length, savedLimit);
  const alternate = roundWorkout(90, 0, 1, 15);
  assert.deepEqual(book.setSaved(alternate, true).saved, original);
  book.setSaved(workout(2), false);
  book.setSaved(alternate, true);
  book.setSaved(alternate, true);
  assert.equal(book.read().saved.length, savedLimit);
  assert.deepEqual(book.read().saved.at(0), alternate);
  assert.deepEqual(book.read().saved.at(-1), workout(1));
});

test('Invalid and duplicate entries cannot become a running timer', (t) => {
  const db = storage(t, 'bad data');
  const book = create();
  assert.deepEqual(book.read(), { saved: [], recent: [] });
  db.setItem(
    '',
    JSON.stringify({
      saved: [null, [], ['Bad'], classPlan, classPlan],
      recent: [['Countdown', 'Bad', -1, 0, 1, 10, []], workout(5)],
    }),
  );
  book.started(['Invalid']);
  book.setSaved({ device: 'unused' }, true);
  assert.deepEqual(book.read(), { saved: [classPlan], recent: [workout(5)] });
  db.setItem('', 'x'.repeat(100001));
  assert.deepEqual(book.read(), { saved: [], recent: [] });
});

test('When quota runs out the current tab keeps the previous favourites and the new timer', (t) => {
  const db = storage(t);
  const book = create();
  book.setSaved(classPlan, true);
  db.setItem = () => {
    throw Error('quota');
  };
  book.started(workout(5));
  assert.ok(book.temporary);
  assert.deepEqual(book.read(), { saved: [classPlan], recent: [workout(5)] });
  assert.deepEqual(create().read(), { saved: [classPlan], recent: [] });
});

test('A library row distinguishes a cap, an open timer, rest periods and station order', () => {
  assert.equal(setupSummary(defaults('For time')).timing, 'No cap');
  assert.equal(setupSummary(['For time', 'Row', 120, 0, 1, 10, []]).timing, 'Count up · 2:00 cap');
  assert.equal(setupSummary(roundWorkout(45, 15, 8, 0)).timing, '8 × 0:45 / 0:15');
  for (const name of ['', 'Push']) {
    const single = roundWorkout(45, 15, 1, 10, name);
    assert.equal(makePlan(single).rest, 0);
    assert.equal(setupSummary(single).timing, '1 × 0:45');
  }
  assert.equal(setupSummary(workout(8)).timing, '8 rounds');
  assert.deepEqual(setupSummary(classPlan).stations, classPlan[6]);
});
