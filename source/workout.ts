import { customPlan, fmt, modes, type Mode } from './clock.ts';
import { Library } from './library.ts';

type WorkoutMode = Mode | 'Stations';
export type Workout = [WorkoutMode, string, number, number, number, number, string[]];
export type Family = 'Timer' | 'Rounds' | 'Stations';

const unpack = (code: string): Workout => JSON.parse(decodeURIComponent(code));
const pack = (plan: Workout) => encodeURIComponent(JSON.stringify(plan));
const presets = ['Stations', 'Countdown', 'Rounds', 'EMOM', 'Tabata', 'AMRAP', 'For time'];
const names = ['SkiErg', 'Row', 'Sled push', 'Wall balls'];

// The navigation groups existing workout formats without changing saved URLs or cards.
function familyOf([mode]: Workout): Family {
  return mode === 'Stations' ? 'Stations' : 'rounds' in modes[mode] ? 'Rounds' : 'Timer';
}
function formatOf(data: Workout) {
  if (data[0] === 'AMRAP') return 'Countdown';
  if (familyOf(data) !== 'Rounds') return data[0];
  return data[3] ? 'Work + rest' : 'Every';
}
function workoutName(data: Workout) {
  const [mode, title, work] = data;
  if (title !== mode || formatOf(data) !== 'Every') return title;
  return work === modes.EMOM.work ? 'EMOM' : 'Every ' + fmt(work);
}
function roundMode(work: number, rest: number, rounds: number) {
  if (work === modes.EMOM.work && rest === 0) return 'EMOM';
  const tabata = modes.Tabata;
  return work === tabata.work && rest === tabata.rest && rounds === tabata.rounds ? 'Tabata' : 'Rounds';
}
function roundWorkout(work: number, rest: number, rounds: number, lead: number, name = ''): Workout {
  const mode = roundMode(work, rest, rounds);
  return [mode, name || mode, work, rest, rounds, lead, []];
}
const unsafeText = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
function makePlan(data: unknown) {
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
    mode: grouped ? 'Rounds' : (mode as Mode),
    rounds: grouped ? rounds * stations.length : rounds,
    work,
    rest,
    lead,
  });
}
function crc32(bytes: Uint8Array) {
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
function embedPlan(image: Blob, plan: Workout) {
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
function readPlan(buffer: ArrayBuffer) {
  const view = new DataView(buffer),
    a = new Uint8Array(buffer);
  if (
    a.length < 45 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(12) !== 0x49484452
  )
    return;
  let workout: Workout | undefined;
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
  roundMode,
  makePlan,
  embedPlan,
  readPlan,
};

export const every90 = roundWorkout(90, 0, 6, 10);

export const workouts = new Library<Workout>('progg.timer.library.v1', (value) =>
  makePlan(value) ? (value as Workout) : undefined,
);

export function setupSummary(data: Workout) {
  const [mode, title, work, rest, count, lead, stations] = data;
  const named = mode !== title;
  const time = fmt(work);
  const start = lead ? lead + 's count-in' : 'No count-in';
  const heading = named
    ? title
    : mode === 'Countdown'
      ? 'Count down'
      : mode === 'For time'
        ? 'Count up'
        : workoutName(data);
  let timing: string;
  if (stations.length) {
    timing =
      stations.length +
      ' stations × ' +
      count +
      (count === 1 ? ' lap' : ' laps') +
      ' · ' +
      time +
      ' / ' +
      fmt(rest);
  } else if (familyOf(data) === 'Rounds') {
    timing =
      !named && !rest
        ? count + (count === 1 ? ' round' : ' rounds')
        : count + ' × ' + time + (rest && count > 1 ? ' / ' + fmt(rest) : '');
  } else if (mode === 'For time') {
    timing = (named ? 'Count up · ' : '') + (work ? time + ' cap' : 'No cap');
  } else {
    timing = (named ? 'Count down · ' : '') + time;
  }
  return { heading, timing, start, stations };
}

export function defaults(mode: WorkoutMode): Workout {
  if (mode === 'Stations') return ['Stations', 'Engine circuit', 60, 20, 2, 10, names.slice()];
  const p = modes[mode];
  return [mode, mode, p.work, 'rest' in p ? p.rest : 0, 'rounds' in p ? p.rounds : 1, 10, []];
}
