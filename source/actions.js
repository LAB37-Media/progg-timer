function nextOf(n) {
  return n.i + 1 < blocks.length ? startOf(blocks, n.i + 1) : null;
}
function toggle() {
  const wasRunning = run;
  refresh();
  if (wasRunning && !run) return;
  if (phase === 'invalid') {
    startPlan(unpack(original), true);
    return;
  }
  if (phase === 'idle') {
    unlockSound();
    go('playing');
    return;
  }
  if (run) {
    go('paused', elapsed());
    return;
  }
  if (phase === 'paused') {
    unlockSound();
    go('playing', pos);
    return;
  }
  if (phase === 'preview') {
    togglePreview();
    return;
  }
  if (phase === 'confirm' || phase === 'done') go('idle');
}
function alternate() {
  const wasRunning = run,
    before = lastKey;
  refresh();
  if (wasRunning && (!run || before !== lastKey)) return;
  const n = at(blocks, elapsed());
  if (phase === 'preview') return go('idle');
  if (phase === 'idle') return startPreview();
  if (phase === 'confirm') return go('paused', pos);
  if (n.up && (run || phase === 'paused')) {
    tone('end');
    go('done', n.start + n.done);
    return;
  }
  const next = nextOf(n);
  if (phase === 'paused' && next !== null) return go('paused', next);
  if (!run) return;
  if (n.kind === 'ready') return go('playing', next);
  if (n.left <= 3.25 || n.sec + 15 > 5400) {
    notice = n.sec + 15 > 5400 ? 'This block has reached its limit.' : 'The next cue has already begun.';
    setText(el('info'), notice);
    notice = '';
    return;
  }
  blocks[n.i].sec += 15;
  lastKey = '';
  notice = 'Added 15 seconds to this block.';
  refresh();
  persist();
}
el('primary').onclick = toggle;
// Releasing Skip just as the count-in ends must not finish the workout.
let pressedBlock;
el('second').onpointerdown = () => {
  pressedBlock = lastKey;
};
el('second').onclick = (event) => {
  if (!event.detail || !pressedBlock || pressedBlock === lastKey) alternate();
  pressedBlock = undefined;
};
el('third').onclick = () => go('confirm', pos);
async function syncWake() {
  if (!run || document.hidden) {
    if (wake) {
      const w = wake;
      wake = null;
      await w.release().catch(() => {});
    }
    return;
  }
  if (wake || lockPending || !navigator.wakeLock) return;
  lockPending = true;
  try {
    const w = await navigator.wakeLock.request('screen');
    if (!run || document.hidden) await w.release();
    else {
      wake = w;
      w.addEventListener('release', () => {
        if (wake === w) wake = null;
      });
    }
  } catch {
  } finally {
    lockPending = false;
  }
}
function persist() {
  try {
    if (phase === 'idle' || phase === 'done' || phase === 'invalid') {
      sessionStorage.removeItem('progg.timer.run.v1');
      return;
    }
    sessionStorage.setItem(
      'progg.timer.run.v1',
      JSON.stringify([pack(data), run, elapsed(), Date.now(), blocks.map((x) => x.sec)]),
    );
  } catch {}
}
function recover() {
  const navigation = /** @type {PerformanceNavigationTiming} */ (
    performance.getEntriesByType('navigation')[0]
  );
  if (navigation?.type !== 'reload') return;
  try {
    const snapshot = JSON.parse(sessionStorage.getItem('progg.timer.run.v1'));
    if (!Array.isArray(snapshot)) return;
    const [signature, playing, position, saved, times] = snapshot;
    if (
      signature !== pack(data) ||
      typeof playing !== 'boolean' ||
      !Number.isFinite(position) ||
      position < 0 ||
      !Number.isFinite(saved) ||
      saved > Date.now() ||
      Date.now() - saved > 86400000
    )
      return;
    if (
      !Array.isArray(times) ||
      times.length !== blocks.length ||
      !times.every(
        (n, i) => Number.isInteger(n) && n >= blocks[i].sec && n < 5415 && (n - blocks[i].sec) % 15 === 0,
      )
    )
      return;
    const x = position + (playing ? (Date.now() - saved) / 1000 : 0);
    if (!plan.open && x >= times.reduce((a, b) => a + b, 0)) return;
    times.forEach((s, i) => (blocks[i].sec = s));
    if (playing) unlockSound();
    go(playing ? 'playing' : 'paused', x);
  } catch {}
}
const share = el('share');
if (hosted) {
  btn('share', 'Copy link', 'share');
  share.title = 'Copy a ready workout link';
}
share.onclick = async () => {
  if (phase !== 'idle' && phase !== 'done') return;
  if (hosted) {
    const link = classLink();
    try {
      await navigator.clipboard.writeText(link);
      setText(el('cardStatus'), 'Copied a link to this workout.');
    } catch {
      el('manual').hidden = false;
      el('address').value = link;
      el('address').select();
    }
  } else {
    const blob = new Blob(
      [
        fileTemplate.replace(
          'name="workout" content="' + original + '"',
          () => 'name="workout" content="' + pack(data) + '"',
        ),
      ],
      { type: 'text/html;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download =
      (data[1]
        .replace(/[^a-zA-Z0-9 -]/g, '')
        .trim()
        .replace(/ +/g, '-') || 'Gym') + '-timer.html';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
    setText(el('cardStatus'), 'Offline timer saved.');
  }
};
function exitWall() {
  document.body.classList.remove('wall');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
el('wall').onclick = () => {
  document.body.classList.add('wall');
  setText(el('info'), '');
  if (document.fullscreenEnabled) document.documentElement.requestFullscreen().catch(() => {});
};
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) exitWall();
});
el('board').onclick = () => {
  if (document.body.classList.contains('wall')) exitWall();
};
document.addEventListener('keydown', (e) => {
  if (
    editor.open ||
    el('transfer').open ||
    el('inspector').open ||
    e.repeat ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  )
    return;
  if (e.key === 'Escape') {
    if (document.body.classList.contains('wall')) exitWall();
    else if (phase === 'preview') go('idle');
  }
  if (e.code === 'Space' && (document.body.classList.contains('wall') || e.target === document.body)) {
    e.preventDefault();
    toggle();
  }
});
document.addEventListener('visibilitychange', () => {
  if (run && document.hidden) persist();
  if (document.hidden && playingPreview) togglePreview();
  syncWake();
  refresh();
});
