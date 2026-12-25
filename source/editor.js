for (const v of LEADS) el('lead').add(new Option(v ? v + 's' : 'Off', String(v)));

const stationNames = () => Array.from(el('names').querySelectorAll('input'), (n) => n.value.trim());
function renderFields(stations) {
  const fields = stations.map((name, i) => {
    const letter = String.fromCharCode(65 + i);
    const field = document.createElement('div');
    const label = document.createElement('label');
    const input = document.createElement('input');
    const remove = document.createElement('button');
    label.htmlFor = input.id = 'station' + letter;
    label.textContent = letter;
    input.setAttribute('aria-label', 'Station ' + letter);
    input.value = name;
    input.placeholder = 'Station ' + letter;
    input.dir = 'auto';
    input.maxLength = 22;
    input.spellcheck = false;
    input.enterKeyHint = i === 5 ? 'done' : 'next';
    input.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing || i === 5) return;
      e.preventDefault();
      if (i + 1 < stations.length) el('names').children[i + 1].querySelector('input').focus();
      else el('addStation').click();
    };
    input.onpaste = (e) => {
      const pasted = e.clipboardData?.getData('text/plain') || '';
      if (!/[\r\n]/.test(pasted)) return;
      e.preventDefault();
      const chunk = pasted
        .split(/[\r\n]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!chunk.length) return;
      if (chunk.length + i > 6 || chunk.some((x) => x.length > 22)) {
        draftMessage('Paste up to ' + (6 - i) + ' stations here, 22 characters each.', true);
        return;
      }
      const updated = stationNames();
      updated.splice(i, chunk.length, ...chunk);
      renderFields(updated);
      draft();
      el('names').children[i + chunk.length - 1].querySelector('input').focus();
    };
    remove.type = 'button';
    remove.className = 'square';
    remove.setAttribute('aria-label', 'Remove station ' + letter);
    remove.hidden = stations.length <= 2;
    remove.append(el('closeCard').querySelector('svg').cloneNode(true));
    remove.onclick = () => {
      renderFields(stationNames().filter((_, k) => k !== i));
      draft();
    };
    field.append(label, input, remove);
    return field;
  });
  setText(el('stationTitle'), 'Starting stations (' + stations.length + ')');
  el('names').replaceChildren(...fields);
  el('addStation').hidden = stations.length >= 6;
}
el('addStation').onclick = () => {
  if (el('names').children.length >= 6) return;
  renderFields([...stationNames(), '']);
  el('names').lastElementChild.querySelector('input').focus();
  draft();
};

function fillTime(min, sec, duration) {
  el(min).value = String(Math.floor(duration / 60));
  el(sec).value = String(duration % 60).padStart(2, '0');
}
function readTime(min, sec) {
  const m = el(min).value,
    s = el(sec).value;
  if (!/^\d{0,2}$/.test(m) || !/^\d{0,2}$/.test(s) || Number(s) > 59 || !(m || s)) return NaN;
  return Number(m) * 60 + Number(s);
}
for (const [min, sec] of /** @type {const} */ ([
  ['mins', 'secs'],
  ['restMins', 'restSecs'],
])) {
  for (const part of [el(min), el(sec)]) {
    part.onpaste = (e) => {
      const clipboard = e.clipboardData?.getData('text/plain').trim() || '';
      const match = /^(\d{1,2}):([0-5]\d)$/.exec(clipboard);
      if (!match) return;
      e.preventDefault();
      fillTime(min, sec, Number(match[1]) * 60 + Number(match[2]));
      draft();
    };
    part.onblur = () => {
      const time = readTime(min, sec);
      if (Number.isFinite(time)) fillTime(min, sec, time);
    };
  }
}
for (const input of el('settings').querySelectorAll('input')) {
  if (input.inputMode !== 'numeric') continue;
  input.addEventListener('focus', () => input.select());
  input.addEventListener('click', () => input.select());
}
function draftMessage(text, invalid) {
  el('estimate').classList.toggle('bad', invalid);
  setText(el('estimate'), text);
}
function draft() {
  const m = data[0],
    station = m === 'Stations',
    rounds = familyOf(data) === 'Rounds',
    split = formatOf(data) === 'Work + rest';
  const title = el('titleInput').value.trim();
  const found = station ? stationNames() : [];
  const count = rounds || station ? Number(el('rounds').value) : 1;
  const work = readTime('mins', 'secs');
  const rest = station || split ? readTime('restMins', 'restSecs') : 0;
  const lead = Number(el('lead').value);
  const next = rounds
    ? roundWorkout(work, rest, count, lead, title)
    : [m, title || m, work, rest, count, lead, found];
  const valid = makePlan(next);
  el('less').disabled = count <= 1;
  el('moreRounds').disabled = count >= Math.floor(60 / Math.max(1, found.length));
  el('restLabel').hidden = !station && !split;
  let reason = '';
  if (found.some((x) => !x)) reason = 'Name each station or remove the empty row.';
  else if (!Number.isInteger(count) || count < 1 || count * Math.max(1, found.length) > 60)
    reason = station
      ? 'Choose 1 to ' + Math.floor(60 / found.length) + ' laps.'
      : 'Enter a whole number from 1 to 60.';
  else if (!(m === 'For time' && work === 0) && (!Number.isInteger(work) || work < 10 || work > 5400))
    reason =
      m === 'For time' ? 'Use 0:00 for no cap or set 0:10 to 90:00.' : 'Set the time between 0:10 and 90:00.';
  else if (!Number.isInteger(rest) || rest < (station ? 5 : 0) || rest > 1800)
    reason = station ? 'Set the rotation between 0:05 and 30:00.' : 'Set the rest between 0:00 and 30:00.';
  else if (!valid) reason = 'Check the workout name and times.';
  el('apply').disabled = !!reason;
  if (reason) {
    draftMessage(reason, true);
    return null;
  }
  const note = split && !rest ? ' · Every ' + fmt(work) : valid.rest || split ? ' · No final rest' : '';
  draftMessage(
    valid.open ? 'No cap · Tap Finish to stop' : fmt(total(blocksOf(valid))) + ' total' + note,
    false,
  );
  return next;
}
function stepRounds(delta) {
  const current = Number(el('rounds').value);
  el('rounds').value = String(Math.max(1, (Number.isInteger(current) ? current : 1) + delta));
  draft();
}
el('less').onclick = () => stepRounds(-1);
el('moreRounds').onclick = () => stepRounds(1);
el('edit').onclick = () => {
  const [m, title, work, rest, rounds, lead, stations] = data;
  const roundsMode = familyOf(data) === 'Rounds';
  const every = formatOf(data) === 'Every';
  el('editorName').textContent = 'Edit ' + (roundsMode ? 'rounds' : m === 'AMRAP' ? m : m.toLowerCase());
  el('titleInput').placeholder = roundsMode ? 'Rounds' : m;
  el('titleInput').value = title === m ? '' : title;
  fillTime('mins', 'secs', work);
  fillTime('restMins', 'restSecs', rest);
  el('rounds').value = rounds;
  el('lead').value = lead;
  el('lapLabel').hidden = !(roundsMode || m === 'Stations');
  el('lapTitle').textContent = m === 'Stations' ? 'Laps' : 'Rounds';
  el('workTitle').textContent = every
    ? 'Start every'
    : roundsMode || m === 'Stations'
      ? 'Work'
      : m === 'For time'
        ? 'Time cap · 0:00 for none'
        : 'Duration';
  el('restTitle').textContent = m === 'Stations' ? 'Rest & rotate' : 'Rest';
  el('stationFields').hidden = m !== 'Stations';
  renderFields(stations);
  draft();
  editor.showModal();
  editor.scrollTop = 0;
  el('settingsBody').scrollTop = 0;
};
el('editTime').onclick = () => {
  el('edit').click();
  el('mins').focus();
};
el('cancel').onclick = () => editor.close();
el('settings').oninput = draft;
el('settings').onsubmit = (e) => {
  e.preventDefault();
  const workout = draft();
  if (workout && startPlan(workout, true)) editor.close();
};
