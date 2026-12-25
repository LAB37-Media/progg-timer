import { group, startOf, total, roomCountdown } from './clock.js';

function stationsAt(stations, round) {
  return stations
    .map((s, k) => ({ station: s, group: group(k, round, stations.length) }))
    .sort((a, b) => a.group.localeCompare(b.group));
}
function cueList(blocks, stations) {
  const cues = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i],
      next = blocks[i + 1],
      start = startOf(blocks, i);
    const event =
      block.kind === 'work'
        ? 'work'
        : block.kind === 'ready'
          ? 'count_in'
          : stations.length
            ? 'rotate'
            : 'rest';
    const round = block.kind === 'ready' ? 0 : block.round + (event === 'rotate' ? 1 : 0);
    const light = event === 'work' ? 'lime' : event === 'rotate' || event === 'rest' ? 'coral' : 'base';
    const cue = {
      atMs: start * 1000,
      event,
      durationMs: block.open ? null : block.sec * 1000,
      round: round + 1,
    };
    if (stations.length)
      cue.groups = Object.fromEntries(stationsAt(stations, round).map((x) => [x.group, x.station]));
    cue.light =
      light === 'base'
        ? null
        : { scene: light, holdMs: block.open ? 3000 : Math.min(3000, block.sec * 1000) };
    cue.tone = event === 'count_in' ? null : light === 'lime' ? 'go' : 'rest';
    cues.push(cue);
    if (roomCountdown(block, next)) {
      for (let s = 3; s >= 1; s--)
        cues.push({
          atMs: (start + block.sec - s) * 1000,
          event: 'tick',
          remaining: s,
          light: null,
          tone: 'tick',
        });
    }
  }
  if (Number.isFinite(total(blocks)))
    cues.push({
      atMs: total(blocks) * 1000,
      event: 'finish',
      light: { scene: 'coral', holdMs: 3000 },
      tone: 'finish',
    });
  return cues;
}

// Determine the visible light at an offset. A late viewer never replays old events.
function sceneAt(cues, ms) {
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i];
    if (cue.atMs > ms || cue.light === null) continue;
    return ms < cue.atMs + cue.light.holdMs ? cue.light.scene : 'base';
  }
  return 'base';
}
export { stationsAt, cueList, sceneAt };
