let booting = true,
  drawing = false;
if (loadLink()) recover();
booting = false;
function frame() {
  if (run || playingPreview) refresh();
  if (run || playingPreview) requestAnimationFrame(frame);
  else drawing = false;
}
window.addEventListener('hashchange', () => {
  if (!canChange() || document.querySelector('dialog[open]')) {
    try {
      history.replaceState(null, '', location.pathname + location.search + '#gym1=' + pack(data));
    } catch {}
    setText(el('info'), 'Finish this screen before opening a different workout.');
    return;
  }
  loadLink();
});

document.fonts.ready.then(() => {
  for (const t of el('stations').querySelectorAll('strong'))
    t.style.setProperty('--chars', String(labelWidth(t.textContent)));
});
