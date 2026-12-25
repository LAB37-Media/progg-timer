import { fmt, blocksOf, total, type Plan } from './clock.ts';
import { formatOf, workoutName, embedPlan, type Workout } from './workout.ts';
import { clockWidth, digitPath, advanceOf } from './numerals.ts';
import { classLink, hosted } from './support.ts';
import qrcode from './vendor/qrcode.js';

export function drawCard(card: HTMLCanvasElement, data: Workout, plan: Plan) {
  const link = classLink(data);
  const c = card.getContext('2d', { alpha: false })!;
  const lime = '#d7ff3e',
    white = '#f4f3ec',
    grey = '#b3b4a9',
    black = '#080907';
  function rect(x: number, y: number, w: number, h: number, fill: string) {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  }
  function txt(
    str: string,
    x: number,
    y: number,
    size: number,
    weight = 650,
    color = white,
    width = 1000,
    align: CanvasTextAlign = 'left',
  ) {
    c.font = weight + ' ' + size + 'px Instrument, Helvetica, sans-serif';
    c.fillStyle = color;
    c.textAlign = align;
    if ('letterSpacing' in c) c.letterSpacing = -size * 0.03 + 'px';
    c.fillText(str, x, y, width);
  }
  function wordmark(x: number, y: number) {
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
  function drawTime(str: string, x: number, y: number, width: number, maxH: number) {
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
  if (hosted && link.length <= 650) {
    try {
      qr = qrcode(0, 'M');
      qr.addData(link, 'Byte');
      qr.make();
    } catch {
      qr = null;
    }
  }
  const grouped = data[6].length > 0;
  const single = plan.rounds === 1;
  const duration = plan.open ? 'No cap' : fmt(total(blocksOf(plan)));
  card.height = qr || grouped ? 1350 : 920;
  rect(0, 0, 1080, card.height, black);
  wordmark(54, 98);
  function caption(value: string, x: number, y: number, align = 'left') {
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
    txt(data[6].length + ' stations · ' + laps, 1026, 322, 35, 580, white, 690, 'right');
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
    const rowHeight = Math.min(111, 450 / data[6].length);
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
export async function cardBlob(card: HTMLCanvasElement, data: Workout) {
  const current = data;
  const image = await new Promise<Blob | null>((resolve) => card.toBlob(resolve, 'image/png'));
  if (!image) throw Error('PNG unavailable');
  return embedPlan(image, current);
}
