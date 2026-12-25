let playingPreview = false,
  previewPos = 0,
  previewLength = 0,
  previewAnchor = 0,
  previewIndex = 0,
  clips = [],
  sheet = [];
function startPreview() {
  delete el('echoRows').dataset.index;
  const inAt = plan.lead,
    mid = inAt + plan.work,
    after = mid + plan.rest;
  const group = section() > 0;
  const change = group ? 'Rotate' : 'Rest';
  const parts = plan.open
    ? [
        [Math.max(0, inAt - 3), inAt ? 3 : 2, inAt ? 'Ready' : 'Go'],
        [inAt + (inAt ? 0 : 2), 3, 'Count up'],
        [inAt + 30, 2, '30 sec'],
        [inAt + 60, 2, '1 min'],
      ]
    : plan.rounds > 1 && plan.rest >= 5
      ? [
          [mid - 3, 3, 'Work'],
          [mid, 2, change],
          [after - 2, 2, 'Last 2s'],
          [after, 3, 'Go'],
        ]
      : plan.rounds > 1
        ? [
            [mid - 3, 3, 'Work'],
            [mid, Math.min(3, plan.rest || 3), plan.rest ? 'Rest' : 'Next'],
            [countTotal() - 2, 2, 'Last 2s'],
            [countTotal(), 2, 'Finish'],
          ]
        : [
            [Math.max(0, inAt - 3), inAt ? 3 : 2, inAt ? 'Ready' : 'Go'],
            [inAt + (inAt ? 0 : 3), 3, 'Work'],
            [mid - 2, 2, 'Last 2s'],
            [mid, 2, 'Finish'],
          ];
  previewLength = 0;
  previewPos = 0;
  clips = parts.map(([time, duration, label]) => {
    const clip = { time, duration, label, offset: previewLength };
    previewLength += duration;
    return clip;
  });
  sheet = cueList(blocks, data[6]);
  el('scrub').replaceChildren(
    ...clips.map((clip, i) => {
      const b = document.createElement('button'),
        v = document.createElement('small'),
        lab = document.createElement('b');
      b.type = 'button';
      v.textContent = fmt(clip.time);
      lab.textContent = clip.label;
      b.append(v, lab);
      b.onclick = () => seekPreview(clip.offset, false);
      return b;
    }),
  );
  playingPreview = true;
  previewAnchor = performance.now();
  go('preview');
}
function previewTime() {
  if (playingPreview) {
    previewPos = Math.min(previewLength, Math.max(0, (performance.now() - previewAnchor) / 1000));
    if (previewPos >= previewLength) playingPreview = false;
  }
  let i = clips.length - 1;
  while (i > 0 && clips[i].offset > previewPos) i--;
  previewIndex = i;
  const c = clips[i];
  return Math.min(countTotal(), c.time + Math.min(c.duration - 0.001, previewPos - c.offset));
}
function seekPreview(position, play) {
  if (phase !== 'preview') return;
  previewPos = position;
  playingPreview = play;
  previewAnchor = performance.now() - position * 1000;
  lastKey = '';
  refresh();
  if (playingPreview && !drawing) {
    drawing = true;
    requestAnimationFrame(frame);
  }
}
function togglePreview() {
  if (phase !== 'preview') return;
  previewTime();
  seekPreview(previewPos >= previewLength ? 0 : previewPos, !playingPreview);
}
function paintPreview(time, n) {
  echoPreview(n);
  const scene = sceneAt(sheet, Math.floor(time * 1000 + 0.001));
  const light = scene === 'lime' ? 'work' : scene === 'coral' ? 'rotate' : 'base';
  if (app.dataset.scene !== light) app.dataset.scene = light;
  setText(el('eventName'), fmt(Math.floor(time + 1e-6)) + ' / ' + (plan.open ? 'No cap' : fmt(countTotal())));
  const bars = el('scrub').children;
  for (let i = 0; i < bars.length; i++) {
    const current = previewIndex === i;
    if (bars[i].getAttribute('aria-pressed') !== String(current))
      bars[i].setAttribute('aria-pressed', String(current));
  }
}
function selectCue(i) {
  for (const [j, button] of Array.from(el('events').children).entries())
    button.setAttribute('aria-pressed', String(i === j));
  setText(el('payload'), JSON.stringify(sheet[i], null, 2));
}
el('inspect').onclick = () => {
  if (playingPreview) togglePreview();
  const time = previewTime();
  let active = 0;
  el('events').replaceChildren(
    ...sheet.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      const when = document.createElement('span'),
        action = document.createElement('b'),
        lamp = document.createElement('small');
      when.textContent = fmt(c.atMs / 1000);
      action.textContent =
        {
          count_in: 'Count-in',
          work: 'Work',
          rest: 'Rest',
          rotate: 'Rotate',
          tick: 'Tick',
          finish: 'Finish',
        }[c.event] + (c.remaining ? ' ' + c.remaining : '');
      lamp.textContent = c.light ? c.light.scene + ' · ' + c.light.holdMs / 1000 + 's' : '';
      b.append(when, action, lamp);
      b.onclick = () => selectCue(i);
      if (c.atMs <= Math.round(time * 1000)) active = i;
      return b;
    }),
  );
  selectCue(active);
  el('inspector').showModal();
  const events = el('events');
  const rowHeight = events.children[active].getBoundingClientRect().height;
  const half = Math.floor(events.clientHeight / rowHeight / 2);
  events.scrollTop = Math.max(0, active - half) * rowHeight;
};
el('closeInspector').onclick = () => el('inspector').close();
el('saveEvents').onclick = () => {
  const text = JSON.stringify(
    { version: 1, durationMs: plan.open ? null : countTotal() * 1000, cues: sheet },
    null,
    2,
  );
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'progg-timer-cues.json';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
};
function echoPreview(n) {
  const round = n.kind === 'done' ? plan.rounds - 1 : n.kind === 'ready' ? 0 : n.round;
  setText(el('echoLabel'), labelOf(n));
  setText(el('echoClock'), el('seconds').textContent);
  const rotation = n.kind === 'rest' || round > 0;
  const from = n.kind === 'rest' ? round : Math.max(round - 1, 0),
    to = from + 1;
  const a = assignments(from),
    b = assignments(to);
  if (el('echoRows').dataset.index === String(n.i)) return;
  el('echoRows').dataset.index = String(n.i);
  const condensed = data[6].some((s) => labelWidth(s) > 11);
  el('echoRows').classList.toggle('condensed', condensed);
  el('echoRows').replaceChildren(
    ...a.map((item, k) => {
      const line = document.createElement('div'),
        id = document.createElement('i'),
        one = document.createElement('span'),
        two = document.createElement('strong'),
        dest = document.createElement('b');
      id.textContent = item.group;
      one.textContent = item.station;
      dest.textContent = condensed && !rotation ? item.station : b[k].station;
      dest.style.setProperty('--length', String(labelWidth(dest.textContent)));
      const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-arrow');
      arrow.append(use);
      two.append(arrow, dest);
      line.append(id, one, two);
      line.dataset.at = rotation ? 'new' : 'old';
      return line;
    }),
  );
}
