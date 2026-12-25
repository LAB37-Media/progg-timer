import { wasm } from '../dist/kernel.ts';

export const LEADS = [0, 5, 10, 15, 20, 30, 60];
export const modes = {
  Countdown: { work: 300 },
  Rounds: { rounds: 5, work: 180, rest: 60 },
  EMOM: { rounds: 10, work: 60 },
  Tabata: { rounds: 8, work: 20, rest: 10 },
  AMRAP: { work: 600 },
  'For time': { work: 0 },
};
export type Mode = keyof typeof modes;
export type Plan = {
  work: number;
  rest: number;
  lead: number;
  rounds: number;
  up: boolean;
  open: boolean;
  unit: 'Minute' | 'Round';
};
export type Block = {
  kind: 'ready' | 'work' | 'rest' | 'done';
  sec: number;
  round: number;
  up: boolean;
  open: boolean;
};
export type Position = Block & { i: number; start: number; left: number; done: number; display: number };

// Numeric ABI of crates/clock/src/wasm.rs. Compile once. Preview and live
// sessions have their own timelines, so editing one never alters another.
interface Kernel extends WebAssembly.Exports {
  load(work: number, rest: number, rounds: number, lead: number, up: number): number;
  start(i: number): number;
  kind(i: number): number;
  round(i: number): number;
  seconds(i: number): number;
  ticks(i: number): number;
  hold(i: number): number;
  duration(): number;
  lengthen(i: number, sec: number): number;
  index_at(ms: number): number;
  digits(i: number, ms: number): number;
  destination(group: number, round: number, n: number): number;
}
const module = new WebAssembly.Module(Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)));
const instance = () => new WebAssembly.Instance(module).exports as Kernel;
const rules = instance();
export type Timeline = ReadonlyArray<Block> & { clock: Kernel };
const kinds = ['ready', 'work', 'rest', 'done'] as const;

export function customPlan(input: {
  mode: Mode;
  work: number;
  rest: number;
  rounds: number;
  lead: number;
}): Plan | undefined {
  const { mode, work, rounds, rest, lead } = input;
  const preset = modes[mode];
  const up = mode === 'For time';
  // Reject fractions, negatives and overflow before crossing the i32 ABI.
  if (![work, rest, rounds, lead].every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff)) return;
  if (!preset || (!('rounds' in preset) && rounds !== 1) || (!('rest' in preset) && rest !== 0)) return;
  if (mode === 'EMOM' && work !== 60) return;
  if (!rules.load(work, rest, rounds, lead, Number(up))) return;
  return {
    lead,
    rounds,
    work,
    rest: rounds === 1 ? 0 : rest,
    unit: mode === 'EMOM' ? 'Minute' : 'Round',
    up,
    open: up && work === 0,
  };
}

export function blocksOf(p: Plan): Timeline {
  const clock = instance();
  const length = clock.load(p.work, p.rest, p.rounds, p.lead, Number(p.up));
  if (!length) throw Error('Invalid timeline');
  const blocks = Array.from({ length }, (_, i) => {
    const kind = kinds[clock.kind(i)];
    return {
      kind,
      sec: clock.seconds(i),
      round: clock.round(i),
      up: p.up && kind === 'work',
      open: p.open && kind === 'work',
    };
  });
  return Object.assign(blocks, { clock });
}
export function lengthen(b: Timeline, i: number, sec: number) {
  if (!Number.isInteger(sec) || sec < 0 || sec > 5400 || !b[i] || !b.clock.lengthen(i, sec)) return false;
  b[i].sec = sec;
  return true;
}
export function restoreTimes(plan: Plan, times: number[]) {
  const b = blocksOf(plan);
  if (!Array.isArray(times) || times.length !== b.length || !times.every((n, i) => lengthen(b, i, n))) return;
  return b;
}
export const total = (b: Timeline) => (b.clock.duration() < 0 ? Infinity : b.clock.duration() / 1000);
export const startOf = (b: Timeline, i: number) => b.clock.start(i) / 1000;
export const destination = (i: number, round: number, n: number) => rules.destination(i, round, n);
export const fmt = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
export const digits = (n: Position) => fmt(n.display);
export const finished: Position = {
  kind: 'done',
  i: -1,
  round: 0,
  start: 0,
  sec: 1,
  left: 0,
  done: 0,
  display: 0,
  up: false,
  open: false,
};

export function at(b: Timeline, time: number): Position {
  const ms = Math.max(0, Math.floor(time * 1000 + 1e-6));
  const i = b.clock.index_at(ms);
  const block = b[i];
  if (!block) return { ...finished, i, start: total(b) };
  const start = startOf(b, i);
  return {
    ...block,
    i,
    start,
    done: time - start,
    left: block.open ? Infinity : start + block.sec - time,
    display: b.clock.digits(i, ms),
  };
}
