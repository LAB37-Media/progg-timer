const LEAD = 10;
const LEADS = [0, 5, 10, 15, 20, 30, 60];

// plan: {rounds, work, easy, rest, restKind, up, open} in seconds
function blocksOf(p) {
  const lead = p.lead === undefined ? LEAD : p.lead;
  const b = lead ? [{ kind: 'ready', sec: lead }] : [];
  for (let r = 0; r < p.rounds; r++) {
    b.push({ kind: 'work', sec: p.work, round: r, up: !!p.up, open: !!p.open });
    if (p.easy) b.push({ kind: 'easy', sec: p.easy, round: r });
    if (p.rest && r < p.rounds - 1) b.push({ kind: p.restKind || 'rest', sec: p.rest, round: r });
  }
  return b;
}
const total = (b) => b.reduce((a, x) => (x.open ? Infinity : a + x.sec), 0);
const startOf = (b, i) => total(b.slice(0, i));
const posAt = (t, now) => Math.max(0, t.run ? (now - t.t0) / 1000 : t.pos);

function at(b, x) {
  let a = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i].open) return Object.assign({}, b[i], { i, start: a, left: Infinity, done: x - a });
    if (x < a + b[i].sec - 1e-6)
      return Object.assign({}, b[i], { i, start: a, left: a + b[i].sec - x, done: x - a });
    a += b[i].sec;
  }
  return { i: b.length, kind: 'done', sec: 1, start: a, left: 0, done: 0, round: 0 };
}
// The TV shows short block changes. The room only counts in longer ones.
const countsIn = (n) => !n.open && n.kind !== 'done' && (n.kind === 'ready' || n.sec > 5);
const roomCountdown = (n, next) => countsIn(n) && (n.kind === 'ready' || !next || n.sec >= 30);
const fmt = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
// Counting down rounds up, counting up rounds down, so both change exactly on the second
const digits = (n) => fmt(n.up ? Math.floor(n.done + 1e-6) : Math.ceil(n.left - 1e-6));
const group = (k, r, n) => 'ABCDEFGH'[(((k - r) % n) + n) % n];

const modes = {
  Countdown: { work: 300 },
  Rounds: { rounds: 5, work: 180, rest: 60 },
  EMOM: { rounds: 10, work: 60 },
  Tabata: { rounds: 8, work: 20, rest: 10 },
  AMRAP: { work: 600 },
  'For time': { work: 0 },
};

function customPlan(input) {
  const { mode, work, rounds = 1, rest = 0, lead = LEAD } = input || {};
  if (!LEADS.includes(lead)) return null;
  if (typeof mode !== 'string' || !Object.prototype.hasOwnProperty.call(modes, mode)) return null;
  const preset = modes[mode];
  // Zero is a deliberately uncapped count-up. Timed formats still require a duration.
  const open = mode === 'For time' && work === 0;
  if (!open && (!Number.isInteger(work) || work < 10 || work > 5400)) return null;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 60 || (!preset.rounds && rounds !== 1)) return null;
  if (!Number.isInteger(rest) || rest < 0 || rest > 1800 || (!preset.rest && rest)) return null;
  if (mode === 'EMOM' && work !== 60) return null;
  return {
    lead,
    rounds,
    work,
    rest: rounds === 1 ? 0 : rest,
    restKind: 'rest',
    easy: 0,
    found: true,
    unit: mode === 'EMOM' ? 'Minute' : 'Round',
    up: mode === 'For time',
    open,
  };
}

export {
  LEAD,
  LEADS,
  blocksOf,
  total,
  startOf,
  posAt,
  at,
  roomCountdown,
  fmt,
  digits,
  group,
  modes,
  customPlan,
};
