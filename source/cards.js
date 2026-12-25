const classLink = () => location.origin + location.pathname + '#gym1=' + pack(data);
const canChange = () => phase === 'idle' || phase === 'done' || phase === 'invalid';
const card = el('card');
function drawCard() {
  const c = card.getContext('2d', { alpha: false });
  const lime = '#d7ff3e',
    white = '#f4f3ec',
    grey = '#b3b4a9',
    black = '#080907';
  function rect(x, y, w, h, fill) {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  }
  /** @param {CanvasTextAlign} align */
  function txt(str, x, y, size, weight = 650, color = white, width = 1000, align = 'left') {
    c.font = weight + ' ' + size + 'px Instrument, Helvetica, sans-serif';
    c.fillStyle = color;
    c.textAlign = align;
    if ('letterSpacing' in c) c.letterSpacing = -size * 0.03 + 'px';
    c.fillText(str, x, y, width);
  }
  function wordmark(x, y) {
    c.save();
    c.translate(x, y);
    c.transform(1, 0, -0.105, 1, 0, 0);
    c.fillStyle = white;
    c.font = '900 72px Shoulders';
    if ('letterSpacing' in c) c.letterSpacing = '-1.3px';
    c.textAlign = 'left';
    c.fillText('PROGG', 0, 0);
    const edge = c.measureText('PROGG').width + 10;
    rect(edge, -27, 22, 22, lime);
    c.restore();
    txt('Timer', x + edge + 42, y - 1, 45, 650, white, 184);
  }
  function drawTime(str, x, y, width, maxH) {
    const tw = clockWidth(str);
    const scale = Math.min(width / tw, maxH / 160);
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.fillStyle = lime;
    for (const ch of str) {
      c.fill(new Path2D(digitPath(ch)));
      c.translate(advanceOf(ch), 0);
    }
    c.restore();
  }
  let qr = null;
  if (hosted && classLink().length <= 650) {
    try {
      qr = qrcode(0, 'M');
      qr.addData(classLink(), 'Byte');
      qr.make();
    } catch {
      qr = null;
    }
  }
  const grouped = section() > 0;
  const single = plan.rounds === 1;
  const duration = plan.open ? 'No cap' : fmt(total(blocksOf(plan)));
  card.height = qr || grouped ? 1350 : 920;
  rect(0, 0, 1080, card.height, black);
  wordmark(54, 98);
  function caption(value, x, y, align = 'left') {
    c.save();
    c.font = '400 34px Space, monospace';
    c.textAlign = align === 'right' ? 'right' : 'left';
    c.fillStyle = grey;
    if ('letterSpacing' in c) c.letterSpacing = '0.5px';
    c.fillText(value, x, y, 640);
    c.restore();
  }
  if (data[0] !== data[1]) caption(data[0].toUpperCase(), 1026, 90, 'right');
  rect(54, 139, 972, 2, '#343530');
  txt(workoutName(data), 54, 248, 86, 700, white, 972);
  caption(single ? (plan.open ? 'COUNT UP' : plan.up ? 'TIME CAP' : 'DURATION') : 'TOTAL', 54, 320);
  if (grouped) {
    const laps = data[4] + (data[4] === 1 ? ' lap' : ' laps');
    txt(section() + ' stations · ' + laps, 1026, 322, 35, 580, white, 690, 'right');
  } else if (!single) {
    txt(plan.rounds + ' ' + plan.unit.toLowerCase() + 's', 1026, 322, 35, 580, white, 690, 'right');
  }
  drawTime(single ? fmt(plan.work) : duration, 54, 362, 972, 298);
  const timings = [[plan.lead ? fmt(plan.lead) : 'Off', 'COUNT-IN']];
  if (single) timings.push([duration, plan.open ? 'TIME CAP' : 'TOTAL']);
  else {
    timings.push([fmt(plan.work), formatOf(data) === 'Every' ? 'EVERY' : 'WORK']);
    if (plan.rest) timings.push([fmt(plan.rest), grouped ? 'ROTATE' : 'REST']);
  }
  for (const [k, [time, key]] of timings.entries()) {
    const x = 54 + k * (1020 / timings.length);
    caption(key, x, 739);
    txt(time, x, 813, 63, 640, white, 297);
  }
  if (grouped) {
    const rowHeight = Math.min(111, 450 / section());
    const size = Math.min(63, rowHeight * 0.69);
    for (const [i, station] of data[6].entries()) {
      const top = 851 + rowHeight * i;
      rect(54, top, qr ? 568 : 972, 2, '#343530');
      c.save();
      c.translate(56, top + rowHeight * 0.5 + size * 0.355);
      c.font = '700 ' + Math.round(size) + 'px Instrument';
      c.fillStyle = lime;
      c.textAlign = 'left';
      c.fillText(String.fromCharCode(65 + i), 0, 0);
      c.restore();
      txt(station, 138, top + rowHeight * 0.5 + size * 0.33, size, 650, white, qr ? 493 : 884);
    }
  } else if (qr) {
    rect(54, 851, 972, 2, '#343530');
    txt('Scan to open', 54, 1076, 68, 650, white, 546);
  }
  if (qr) {
    const cells = qr.getModuleCount();
    const unit = Math.floor(350 / (cells + 8)),
      side = (cells + 8) * unit;
    const sx = 1026 - side,
      sy = 885 + Math.floor((346 - side) / 2);
    rect(sx, sy, side, side, '#ffffff');
    for (let y = 0; y < cells; y++)
      for (let x = 0; x < cells; x++)
        if (qr.isDark(y, x)) rect(sx + (x + 4) * unit, sy + (y + 4) * unit, unit, unit, '#000000');
    if (grouped) txt('Open workout', sx + side / 2, 1280, 34, 650, white, 350, 'center');
  }
}
async function cardBlob() {
  const current = data;
  const image = await new Promise((resolve) => card.toBlob(resolve, 'image/png'));
  if (!image) throw Error('PNG unavailable');
  return embedPlan(image, current);
}
let ticket = 0;
async function openCard(file) {
  if (!file || !canChange()) return;
  const seq = ++ticket;
  // Each successful selection creates a new plan, even when reusing an existing preset.
  const selectedPlan = plan;
  let proposed;
  try {
    if (file.size < 4 * 1024 * 1024) proposed = readPlan(await file.arrayBuffer());
  } catch {}
  if (seq !== ticket || plan !== selectedPlan || !canChange()) return;
  if (proposed && startPlan(proposed, true)) {
    el('legal').close();
    el('installation').close();
    el('transfer').close();
    editor.close();
    setText(el('info'), 'Workout loaded.');
    return;
  }
  const status = el('transfer').open ? 'cardStatus' : editor.open ? 'estimate' : 'info';
  setText(el(status), 'No workout found. Use an original timer PNG or the class link.');
}
el('exchange').onclick = async () => {
  if (!canChange()) return;
  setText(
    el('cardStatus'),
    hosted ? offlineHint() : 'Open the PNG here to edit the workout.',
  );
  el('manual').hidden = true;
  el('saveCard').disabled = true;
  drawCard();
  el('transfer').showModal();
  await Promise.allSettled([document.fonts.ready, document.fonts.load('400 34px Space')]);
  if (el('transfer').open) {
    drawCard();
    el('saveCard').disabled = false;
  }
};
el('closeCard').onclick = () => el('transfer').close();
el('license').onclick = () => el('legal').showModal();
el('closeLegal').onclick = () => el('legal').close();
el('saveCard').onclick = async () => {
  try {
    const blob = await cardBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      (data[1]
        .replace(/[^a-zA-Z0-9 -]/g, '')
        .trim()
        .replace(/ +/g, '-') || 'Gym') + '-workout.png';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
    setText(el('cardStatus'), 'Keep the original PNG to reopen this workout.');
  } catch {
    setText(el('cardStatus'), 'Could not save an image. Use the other sharing option.');
  }
};
el('openCard').onclick = () => el('cardFile').click();
el('cardFile').onchange = () => {
  const file = el('cardFile').files[0];
  el('cardFile').value = '';
  openCard(file);
};
for (const name of /** @type {const} */ (['dragenter', 'dragover', 'drop', 'dragleave'])) {
  window.addEventListener(name, (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    app.dataset.drop = String((name === 'dragenter' || name === 'dragover') && canChange());
    if (name === 'drop') openCard(e.dataTransfer.files[0]);
  });
}
