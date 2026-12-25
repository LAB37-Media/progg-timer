import { customPlan, fmt, modes } from './clock.js';

const unpack = (code) => JSON.parse(decodeURIComponent(code));
const pack = (plan) => encodeURIComponent(JSON.stringify(plan));
const presets = ['Stations', 'Countdown', 'Rounds', 'EMOM', 'Tabata', 'AMRAP', 'For time'];
const names = ['SkiErg', 'Row', 'Sled push', 'Wall balls'];

// The navigation groups existing workout formats without changing saved URLs or cards.
function familyOf([mode]) {
  return mode === 'Stations' ? 'Stations' : modes[mode].rounds ? 'Rounds' : 'Timer';
}
function formatOf(data) {
  if (data[0] === 'AMRAP') return 'Countdown';
  if (familyOf(data) !== 'Rounds') return data[0];
  return data[3] ? 'Work + rest' : 'Every';
}
function workoutName(data) {
  const [mode, title, work] = data;
  if (title !== mode || formatOf(data) !== 'Every') return title;
  return work === modes.EMOM.work ? 'EMOM' : 'Every ' + fmt(work);
}
function roundMode(work, rest, rounds) {
  if (work === modes.EMOM.work && rest === 0) return 'EMOM';
  const tabata = modes.Tabata;
  return work === tabata.work && rest === tabata.rest && rounds === tabata.rounds ? 'Tabata' : 'Rounds';
}
function roundWorkout(work, rest, rounds, lead, name = '') {
  const mode = roundMode(work, rest, rounds);
  return [mode, name || mode, work, rest, rounds, lead, []];
}
const unsafeText = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
function makePlan(data) {
  if (!Array.isArray(data) || data.length !== 7) return;
  const [mode, title, work, rest, rounds, lead, stations] = data;
  if (
    !presets.includes(mode) ||
    typeof title !== 'string' ||
    unsafeText.test(title) ||
    title.length > 38 ||
    !title.trim() ||
    !Array.isArray(stations)
  )
    return;
  const grouped = mode === 'Stations';
  if (grouped) {
    if (stations.length < 2 || stations.length > 6 || !Number.isInteger(rounds) || rounds < 1 || rest < 5)
      return;
    if (stations.some((s) => typeof s !== 'string' || !s.trim() || s.length > 22 || unsafeText.test(s)))
      return;
  } else if (stations.length) return;
  return customPlan({
    mode: grouped ? 'Rounds' : mode,
    rounds: grouped ? rounds * stations.length : rounds,
    work,
    rest,
    lead,
  });
}
function crc32(bytes) {
  let n = 0xffffffff;
  for (const byte of bytes) {
    n ^= byte;
    for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  }
  return (n ^ 0xffffffff) >>> 0;
}
const tag = 'GymTimer\0gym1=';
const encoded = new TextEncoder(),
  decoded = new TextDecoder();
function embedPlan(image, plan) {
  if (!makePlan(plan)) throw Error('Invalid workout');
  const value = pack(plan);
  const bytes = encoded.encode('tEXt' + tag + value);
  const t = new Uint8Array(bytes.length + 8),
    view = new DataView(t.buffer);
  view.setUint32(0, bytes.length - 4);
  t.set(bytes, 4);
  view.setUint32(t.length - 4, crc32(bytes));
  return new Blob([image.slice(0, -12), t, image.slice(-12)], { type: 'image/png' });
}
function readPlan(buffer) {
  const view = new DataView(buffer),
    a = new Uint8Array(buffer);
  if (
    a.length < 45 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(12) !== 0x49484452
  )
    return;
  let workout;
  for (let i = 8; i + 12 <= a.length;) {
    const n = view.getUint32(i);
    if (i + n + 12 > a.length) return;
    const type = view.getUint32(i + 4);
    if (type === 0x49454e44) return i + 12 === a.length && n === 0 ? workout : undefined;
    if (type === 0x74455874 && n <= 4200) {
      const text = decoded.decode(a.subarray(i + 8, i + 8 + n));
      if (text.startsWith(tag)) {
        if (workout || crc32(a.subarray(i + 4, i + 8 + n)) !== view.getUint32(i + 8 + n)) return;
        const candidate = unpack(text.slice(tag.length));
        if (!makePlan(candidate)) return;
        workout = candidate;
      }
    }
    i += n + 12;
  }
}

export {
  pack,
  unpack,
  presets,
  names,
  familyOf,
  formatOf,
  workoutName,
  roundWorkout,
  makePlan,
  embedPlan,
  readPlan,
};
