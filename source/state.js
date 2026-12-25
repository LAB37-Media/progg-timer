/** @template {keyof TimerNodes} K
 * @param {K} id
 * @returns {TimerNodes[K]}
 */
const el = (id) => /** @type {TimerNodes[K]} */ (document.getElementById(id));
const app = el('timer'),
  editor = el('editor');
const hosted = ['http:', 'https:'].includes(location.protocol);
const fileTemplate = !hosted ? '<!doctype html>\n' + document.documentElement.outerHTML : '';
const original = document.querySelector('meta[name="workout"]').getAttribute('content');
const setText = (node, str) => {
  if (node.textContent !== str) node.textContent = str;
};
const drafts = new Map();
let data,
  plan,
  blocks,
  phase = 'idle',
  run = false,
  pos = 0,
  t0 = 0,
  lastTone = '',
  lastKey = '',
  notice = '',
  wake = null,
  lastSecond = '',
  lockPending = false;
const elapsed = () => (phase === 'preview' ? previewTime() : posAt({ run, pos, t0 }, performance.now()));
const taskName = (mode) => (mode === 'Stations' ? 'class' : 'timer');
const section = () => data[6].length;
const step = (a, m) => (m === 1 ? String(a) : a + ' / ' + m);
const countTotal = () => total(blocks);
function btn(id, label, icon) {
  const b = el(id);
  b.hidden = !label;
  if (!label) return;
  b.querySelector('use').setAttribute('href', '#i-' + icon);
  setText(b.querySelector('span'), label);
}
const measurer = document.createElement('canvas').getContext('2d');
function labelWidth(text) {
  measurer.font = '670 100px Instrument, Helvetica, sans-serif';
  return Math.max(8, measurer.measureText(text).width * 0.0155);
}
function row(item, letter) {
  const r = document.createElement('div'),
    token = document.createElement('i'),
    text = document.createElement('strong');
  r.className = 'row';
  token.textContent = letter;
  text.textContent = item;
  text.dir = 'auto';
  text.style.setProperty('--chars', String(labelWidth(item)));
  r.append(token, text);
  return r;
}
function makeRail() {
  el('rail').replaceChildren(
    ...Array.from({ length: plan.rounds }, () => {
      const r = document.createElement('span');
      r.append(document.createElement('i'));
      return r;
    }),
  );
}
function startPlan(next, save = false) {
  const config = makePlan(next);
  if (!config) return false;
  plan = config;
  data = next;
  drafts.set(familyOf(next), next);
  drafts.set(formatOf(next), next);
  blocks = blocksOf(plan);
  if (save) {
    try {
      history.replaceState(null, '', location.pathname + location.search + '#gym1=' + pack(data));
    } catch {}
  }
  lastKey = '';
  lastSecond = '';
  lastTone = '';
  app.classList.toggle('solo', !section());
  app.classList.toggle('large', section() > 4);
  const name = workoutName(data);
  el('name').textContent = name;
  document.title = name + ' · Progg Timer';
  makeRail();
  go('idle');
  return true;
}
function go(next, atPos = 0) {
  if (next !== 'preview') playingPreview = false;
  run = next === 'playing';
  phase = next;
  pos = atPos;
  t0 = performance.now() - 1000 * pos;
  notice = '';
  lastKey = '';
  lastSecond = '';
  el('manual').hidden = true;
  if (next === 'idle' || next === 'done' || next === 'preview') lastTone = '';
  if (next === 'idle' || next === 'preview') blocks = blocksOf(plan);
  if (next !== 'preview' && !booting) persist();
  refresh();
  syncWake();
  if ((run || playingPreview) && !drawing) {
    drawing = true;
    requestAnimationFrame(frame);
  }
}
function loadLink() {
  try {
    const path = location.hash;
    // A short entry point for the phone demo. Edits still generate full, portable class links.
    if (path === '#90') return startPlan(roundWorkout(90, 0, 6, 10));
    if (path && !path.startsWith('#gym1=')) throw Error('Unsupported workout version');
    const code = path.startsWith('#gym1=')
      ? path.slice(6)
      : hosted && !path
        ? pack(defaults('Countdown'))
        : original;
    if (code.length < 4000 && startPlan(unpack(code))) return true;
  } catch {}
  startPlan(unpack(original));
  phase = 'invalid';
  notice = 'This workout could not be opened. Edit the example or reset it first.';
  lastKey = '';
  refresh();
  return false;
}
