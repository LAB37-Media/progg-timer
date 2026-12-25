// Only a user gesture can reliably start Web Audio. Never wait for it to start the clock.
const soundKey = 'progg.timer.sound';
let audio,
  unlocking,
  blocked = false,
  enabled = true;
try {
  enabled = localStorage.getItem(soundKey) !== 'off';
} catch {}
const sound = el('sound');
const soundHint = 'Tap the speaker to retry sound.';
function showSound() {
  const on = enabled && !blocked;
  sound.setAttribute('aria-pressed', String(on));
  sound.querySelector('use').setAttribute('href', on ? '#i-sound' : '#i-muted');
  sound.title = (on ? 'Mute' : blocked ? 'Retry' : 'Enable') + ' tones on this device';
  sound.setAttribute('aria-label', sound.title);
  if (blocked) setText(el('info'), soundHint);
  else if (el('info').textContent === soundHint) setText(el('info'), '');
}
function soundAvailable(ok) {
  blocked = enabled && !ok;
  showSound();
}
function unlockSound() {
  if (!enabled || document.hidden || phase === 'preview') return;
  if (audio?.state === 'running') {
    if (blocked) soundAvailable(true);
    return;
  }
  if (unlocking) return unlocking;
  try {
    if (!audio || audio.state === 'closed') {
      // Short notification cues should coexist with music on the same device.
      try {
        const session = Reflect.get(navigator, 'audioSession');
        if (session) session.type = 'transient';
      } catch {}
      const Context = window.AudioContext || Reflect.get(window, 'webkitAudioContext');
      const ctx = (audio = new Context());
      ctx.onstatechange = () => {
        if (ctx !== audio || !enabled) return;
        if (ctx.state === 'running') soundAvailable(true);
        else if (run && !document.hidden && !blocked) unlockSound();
      };
    }
    const ctx = audio;
    const resume = ctx.resume();
    // Some browsers leave resume() pending until the next tap.
    let timeout;
    unlocking = Promise.race([
      resume,
      new Promise((resolve) => {
        timeout = setTimeout(resolve, 1200);
      }),
    ])
      .catch(() => {})
      .then(() => {
        clearTimeout(timeout);
        unlocking = null;
        soundAvailable(ctx.state === 'running');
      });
    return unlocking;
  } catch {
    soundAvailable(false);
  }
}
async function tone(kind) {
  if (phase === 'preview' || !enabled || blocked || document.hidden) return;
  try {
    if (audio?.state !== 'running') {
      const token = lastTone,
        start = performance.now(),
        before = phase;
      await unlockSound();
      // A late unlock must never replay a skipped or paused cue.
      if (
        !enabled ||
        document.hidden ||
        phase !== before ||
        lastTone !== token ||
        performance.now() - start > 350 ||
        audio?.state !== 'running'
      )
        return;
    }
    const osc = audio.createOscillator(),
      gain = audio.createGain(),
      t = audio.currentTime;
    osc.frequency.value = { work: 880, rest: 440, count: 600, end: 330 }[kind] || 440;
    const length = kind === 'count' ? 0.09 : kind === 'end' ? 0.55 : 0.28;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.17, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  } catch {
    soundAvailable(false);
  }
}
sound.onclick = () => {
  enabled = !enabled || blocked;
  blocked = false;
  showSound();
  try {
    localStorage.setItem(soundKey, enabled ? 'on' : 'off');
  } catch {}
  if (enabled) tone('count');
};
function restoreSound() {
  if (run && !document.hidden) unlockSound();
}
window.addEventListener('pageshow', restoreSound);
document.addEventListener('visibilitychange', restoreSound);
showSound();
