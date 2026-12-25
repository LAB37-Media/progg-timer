import { destination, startOf, total, type Timeline } from './clock.ts';

export interface Cue {
  atMs: number;
  event: 'work' | 'rest' | 'rotate' | 'count_in' | 'finish' | 'tick';
  durationMs?: number | null;
  round?: number;
  groups?: Record<string, string>;
  remaining?: number;
  light: null | { scene: 'lime' | 'coral'; holdMs: number };
  tone: null | 'go' | 'rest' | 'finish' | 'tick';
}

function stationsAt(stations: string[], round: number) {
  return stations.map((_, i) => ({
    station: stations[destination(i, round, stations.length)],
    group: 'ABCDEF'[i],
  }));
}
function cueList(blocks: Timeline, stations: string[]) {
  const cues: Cue[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i],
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
    const cue: Cue = {
      atMs: start * 1000,
      event,
      durationMs: block.open ? null : block.sec * 1000,
      round: round + 1,
      ...(stations.length
        ? {
            groups: Object.fromEntries(stationsAt(stations, round).map((x) => [x.group, x.station])),
          }
        : {}),
      light: light === 'base' ? null : { scene: light, holdMs: blocks.clock.hold(i) },
      tone: event === 'count_in' ? null : light === 'lime' ? 'go' : 'rest',
    };
    cues.push(cue);
    if (blocks.clock.ticks(i)) {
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
function sceneAt(cues: Cue[], ms: number) {
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i];
    if (cue.atMs > ms || cue.light === null) continue;
    return ms < cue.atMs + cue.light.holdMs ? cue.light.scene : 'base';
  }
  return 'base';
}
export { stationsAt, cueList, sceneAt };
