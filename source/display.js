function alignDigits() {
  const board = el('board');
  const center = app.classList.contains('solo') || board.clientWidth < 1.18 * board.clientHeight;
  const align = center ? 'xMidYMid meet' : 'xMinYMid meet';
  if (el('ink').getAttribute('preserveAspectRatio') !== align)
    el('ink').setAttribute('preserveAspectRatio', align);
}
new ResizeObserver(alignDigits).observe(el('board'));
for (const m of [1, 3, 5, 10, 15]) {
  const b = document.createElement('button');
  b.value = String(m * 60);
  b.textContent = m + 'm';
  b.onclick = () => {
    const change = data.slice();
    change[2] = m * 60;
    startPlan(change, true);
  };
  el('durations').append(b);
}
function defaults(mode) {
  const p = modes[mode];
  return mode === 'Stations'
    ? ['Stations', 'Engine circuit', 60, 20, 2, 10, names.slice()]
    : [mode, mode, p.work, p.rest || 0, p.rounds || 1, 10, []];
}
const firstChoice = { Timer: 'Countdown', Rounds: 'EMOM', Every: 'EMOM', 'Work + rest': 'Rounds' };
for (const button of el('choices').querySelectorAll('button')) {
  const key = button.dataset.mode;
  button.onclick = () => {
    if (key === familyOf(data) || key === formatOf(data)) return;
    startPlan(drafts.get(key) || defaults(firstChoice[key] || key), true);
  };
}
function setRounds(work, rest, count) {
  const name = data[1] === data[0] ? '' : data[1];
  startPlan(roundWorkout(work, rest, count, plan.lead, name), true);
}
el('fewer').onclick = () => setRounds(data[2], data[3], data[4] - 1);
el('extra').onclick = () => setRounds(data[2], data[3], data[4] + 1);
for (const button of el('caps').querySelectorAll('button')) {
  button.onclick = () => {
    if (button.classList.contains('custom')) return el('editTime').click();
    const next = data.slice();
    next[2] = Number(button.value);
    startPlan(next, true);
  };
}
for (const row of [el('intervals'), el('splits')]) {
  for (const b of row.querySelectorAll('button')) {
    if (b.value) b.onclick = () => setRounds(Number(b.value), 0, data[4]);
    else if (b.classList.contains('custom')) b.onclick = () => el('editTime').click();
  }
}
el('tabata').onclick = () => setRounds(modes.Tabata.work, modes.Tabata.rest, modes.Tabata.rounds);

function showChoices(idle) {
  const family = familyOf(data),
    format = formatOf(data);
  const rounds = idle && family === 'Rounds';
  el('choices').hidden = !idle;
  el('timerOptions').hidden = family !== 'Timer';
  el('roundOptions').hidden = !rounds;
  el('fewer').hidden = el('extra').hidden = !rounds;
  el('fewer').disabled = data[4] <= 1;
  el('extra').disabled = data[4] >= 60;
  el('durations').hidden = !idle || family !== 'Timer' || plan.up;
  el('caps').hidden = !idle || !plan.up;
  el('intervals').hidden = !idle || format !== 'Every';
  el('splits').hidden = !idle || format !== 'Work + rest';
  el('context').hidden = idle && (family === 'Timer' || format === 'Every');
  if (!idle) return;
  for (const b of el('choices').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String([family, format].includes(b.dataset.mode)));
  for (const row of [el('durations'), el('caps'), el('intervals'), el('splits')]) {
    if (row.hidden) continue;
    for (const b of row.querySelectorAll('button')) {
      if (b.classList.contains('custom')) {
        if (row === el('caps'))
          b.setAttribute('aria-pressed', String(!row.querySelector('button[value="' + plan.work + '"]')));
        continue;
      }
      const selected =
        b.id === 'tabata'
          ? roundMode(plan.work, plan.rest, plan.rounds) === 'Tabata'
          : Number(b.value) === plan.work;
      b.setAttribute('aria-pressed', String(selected));
    }
  }
}
const theme = el('theme');
function setTheme(value) {
  document.documentElement.dataset.theme = value;
  document
    .querySelector('meta[name=theme-color]')
    .setAttribute('content', value === 'light' ? '#f4f3ec' : '#080907');
  theme.setAttribute(
    'aria-label',
    (theme.title = value === 'light' ? 'Use dark controls' : 'Use light controls'),
  );
}
function initialTheme() {
  try {
    const choice = localStorage.getItem('progg.timer.theme');
    if (choice === 'dark' || choice === 'light') return choice;
  } catch {}
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
setTheme(initialTheme());
theme.onclick = () => {
  const value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(value);
  try {
    localStorage.setItem('progg.timer.theme', value);
  } catch {}
};
const assignments = (round) => stationsAt(data[6], round);
function labelOf(n) {
  if (n.kind === 'ready') return 'Get ready';
  if (n.kind === 'done') return 'Time';
  if (n.kind === 'rest') return section() ? 'Rest & rotate' : 'Rest';
  return plan.rounds > 1
    ? 'Work'
    : data[0] === 'For time'
      ? 'For time'
      : data[0] === 'AMRAP'
        ? 'AMRAP'
        : 'Go';
}
function render(n, ms) {
  const multi = section(),
    end = phase === 'done' || n.kind === 'done',
    idle = phase === 'idle' || phase === 'invalid';
  const rest = n.kind === 'rest',
    countdown = n.kind === 'ready',
    preview = phase === 'preview';
  const paused = phase === 'paused' || phase === 'confirm',
    limit = countTotal();
  const round = idle || countdown ? 0 : end ? plan.rounds - 1 : n.round;
  const assigned = multi && rest ? round + 1 : round;
  const result = end && plan.up && !preview;
  const label = idle
    ? 'Ready'
    : paused
      ? 'Paused'
      : result
        ? ms < limit
          ? 'Finished'
          : 'Time cap'
        : labelOf(n);
  const next = blocks[n.i + 1];
  app.dataset.kind = paused ? 'paused' : idle ? 'idle' : n.kind;
  app.dataset.state = phase;
  const summary =
    (plan.open ? 'No cap' : plan.up ? fmt(plan.work) + ' cap' : fmt(limit) + ' total') +
    (plan.lead ? ' · ' + plan.lead + 's count-in' : ' · No count-in');
  const timing = idle
    ? multi
      ? multi + ' stations · ' + data[4] + (data[4] === 1 ? ' lap' : ' laps')
      : familyOf(data) === 'Rounds'
        ? plan.rounds + (plan.rounds === 1 ? ' round' : ' rounds')
        : plan.up
          ? plan.open
            ? 'No cap'
            : 'Cap ' + fmt(plan.work)
          : data[0] === 'AMRAP'
            ? 'Max rounds'
            : ''
    : end
      ? 'Complete'
      : multi
        ? 'Lap ' +
          step(Math.floor(assigned / multi) + 1, data[4]) +
          ' · ' +
          (rest ? 'Next round ' : 'Round ') +
          step(assigned + 1, plan.rounds)
        : plan.rounds > 1
          ? plan.unit + ' ' + step(round + 1, plan.rounds)
          : plan.up
            ? plan.open
              ? 'No cap'
              : 'Time cap ' + fmt(plan.work)
            : fmt(plan.work) + ' total';
  app.classList.toggle('simple', data[1] === data[0] && (data[0] === 'Countdown' || plan.up));
  app.classList.toggle('moving', !!multi && rest);
  setText(el('phase'), label);
  setText(el('detail'), timing);
  setText(el('summary'), summary);
  el('phase').classList.toggle('long', label.length > 9);
  el('rehearsal').hidden = !preview;
  showChoices(idle);
  el('meta').hidden = !(idle || (end && !preview));
  el('exchange').hidden = !(idle || end) || preview || phase === 'invalid';
  el('install').hidden = el('exchange').hidden || !canInstall();
  el('wall').hidden = phase === 'invalid' || preview;
  el('sound').hidden = preview;
  if (multi) {
    const cards = assignments(assigned);
    setText(
      el('task'),
      end ? 'Last station' : idle || countdown ? 'Start at' : rest ? 'Move to' : 'Working at',
    );
    el('stations').replaceChildren(...cards.map((x) => row(x.station, x.group)));
    el('stations').classList.toggle('moved', rest && !paused);
    el('stations').style.setProperty('--count', String(multi));
  }
  const unit = taskName(data[0]);
  el('primary').classList.toggle('danger', phase === 'confirm');
  const context = idle
    ? multi
      ? 'Work per station · ' + fmt(plan.rest) + ' rest'
      : plan.rest
        ? fmt(plan.rest) + ' rest between rounds'
        : 'No rest after the final round'
    : end
      ? result
        ? 'Elapsed time'
        : familyOf(data) === 'Timer'
          ? fmt(plan.work) + ' complete'
          : 'Workout time'
      : paused
        ? countdown
          ? 'Count-in'
          : rest
            ? multi
              ? 'Rest & rotate'
              : 'Rest'
            : plan.up
              ? 'Elapsed time'
              : 'Work remaining'
        : countdown
          ? next.open
            ? 'Count up · No cap'
            : (multi ? 'First station · ' : 'Up next · ') + fmt(next.sec)
          : rest
            ? 'Next · ' + fmt(next.sec) + ' work'
            : next
              ? next.kind === 'work'
                ? 'Next ' + plan.unit.toLowerCase() + ' · ' + fmt(next.sec)
                : 'Next · ' + fmt(next.sec) + (multi ? ' to rotate' : ' rest')
              : plan.up
                ? 'Count up'
                : plan.rounds === 1
                  ? 'Time remaining'
                  : 'Final round';
  setText(el('context'), context);
  let help = '';
  if (phase === 'invalid') {
    btn('primary', 'Reset to example', 'rotate');
    btn('second');
    btn('third');
  } else if (preview) {
    btn(
      'primary',
      playingPreview ? 'Pause' : previewPos >= previewLength ? 'Replay' : 'Play',
      playingPreview ? 'pause' : previewPos >= previewLength ? 'rotate' : 'play',
    );
    btn('second', 'Exit', 'back');
    btn('third');
  } else if (idle) {
    btn('primary', 'Start', 'play');
    btn('second', 'Preview', 'rehearse');
    btn('third');
  } else if (end) {
    btn('primary', 'Back to ready', 'rotate');
    btn('second');
    btn('third');
  } else if (phase === 'confirm') {
    btn('primary', 'End ' + unit, 'end');
    btn('second', 'Go back', 'back');
    btn('third');
    help = 'End this run and return to Ready?';
  } else if (paused) {
    btn('primary', 'Resume', 'play');
    if (n.up) btn('second', 'Finish', 'finish');
    else btn('second', next ? 'Skip block' : '', 'next');
    btn('third', 'End', 'end');
    if (!plan.open)
      help = fmt(Math.ceil(Math.max(0, limit - ms))) + ' left in ' + (multi ? 'class' : 'workout');
  } else {
    btn('primary', 'Pause', 'pause');
    if (n.up) btn('second', 'Finish', 'finish');
    else btn('second', countdown ? 'Skip count-in' : '15 sec', countdown ? 'next' : 'add');
    btn('third');
  }
  setText(el('info'), notice || help || (blocked ? soundHint : ''));
  notice = '';
  const graphic = el('rail').children;
  for (let a = 0; a < graphic.length; a++) {
    const c = graphic[a];
    c.className = a < round || end || (rest && a === round) ? 'past' : a === round && !rest ? 'current' : '';
    c.querySelector('i').style.removeProperty('transform');
  }
  el('rail').hidden = idle || countdown || plan.open;
}
function refresh() {
  const time = elapsed();
  if (run && time >= countTotal() - 1e-6) {
    tone('end');
    go('done', countTotal());
    return;
  }
  const ready = phase === 'idle' || phase === 'invalid';
  // Finish can end a count-up with no scheduled final block.
  const n = phase === 'done' ? at([], 0) : at(blocks, ready ? plan.lead : time);
  const end = n.kind === 'done';
  const seconds = end
    ? !plan.up && familyOf(data) === 'Timer'
      ? '0:00'
      : fmt(Math.floor(Math.min(time, countTotal()) - plan.lead + 1e-6))
    : digits(n);
  const key = phase + '|' + n.i + '|' + n.sec + '|' + playingPreview;
  const blockChanged = lastKey !== key;
  if (blockChanged) {
    lastKey = key;
    render(n, time);
  }
  const digitsChanged = seconds !== lastSecond;
  if (digitsChanged) {
    setText(el('seconds'), seconds);
    alignDigits();
    drawDigits(seconds);
    lastSecond = seconds;
  }
  // Work and a one-second rest can both show 0:01 at the transition.
  if (run && (blockChanged || digitsChanged)) {
    const second = Math.ceil(n.left - 1e-6);
    const token = n.i + '-' + second;
    if (lastTone !== token) {
      lastTone = token;
      if (n.kind !== 'ready' && n.done < 0.4) tone(n.kind);
      else if (roomCountdown(n, blocks[n.i + 1]) && second <= 3) tone('count');
    }
  }
  if (!ready && !end && !n.open && n.kind === 'work') {
    const bar = el('rail').children[n.round].querySelector('i');
    bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, n.done / n.sec)) + ')';
  }
  if (phase === 'preview') paintPreview(time, n);
}
