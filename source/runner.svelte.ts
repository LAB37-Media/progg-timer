import {
  at,
  blocksOf,
  finished,
  lengthen,
  restoreTimes,
  startOf,
  total,
  type Timeline,
  type Position,
} from './clock.ts';
import {
  defaults,
  familyOf,
  formatOf,
  makePlan,
  pack,
  every90,
  unpack,
  workouts,
  type Workout,
} from './workout.ts';
import { cueList } from './events.ts';
import { clipsFor } from './preview.ts';
import { Sound } from './sound.svelte.ts';
import { hosted, original, keepAwake } from './support.ts';
import { openRoom, type Action, type Snapshot } from './room.svelte.ts';

export type Phase = 'idle' | 'invalid' | 'playing' | 'paused' | 'confirm' | 'done' | 'preview';
const storageKey = 'progg.timer.run.v1';
export class Runner {
  data = $state.raw<Workout>(defaults('Countdown'));
  plan = $derived(makePlan(this.data)!);
  blocks = $state.raw<Timeline>(blocksOf(makePlan(this.data)!));
  limit = $derived(total(this.blocks));
  cues = $derived(cueList(this.blocks, this.data[6]));
  phase = $state<Phase>('idle');
  active = $derived(this.phase === 'playing');
  paused = $derived(this.phase === 'paused' || this.phase === 'confirm');
  idle = $derived(this.phase === 'idle' || this.phase === 'invalid');
  editable = $derived(this.idle || this.phase === 'done');
  n = $state.raw<Position>(finished);
  position = $state(0);
  progress = $state(0);
  message = $state('');
  sound = new Sound();
  room = openRoom((snap, delay, changed) => this.receive(snap, delay, changed));
  silent = $derived(!!this.room && (this.room.viewer || this.room.sonos));
  drafts = new Map<string, Workout>();
  version = 0;
  clips = $derived(clipsFor(this.plan, !!this.data[6].length, this.limit));
  clip = $state(0);
  previewing = $state(false);
  previewPos = $state(0);
  previewLength = $derived(this.clips.reduce((n, c) => n + c.duration, 0));
  private anchor = 0;
  private drawing = false;
  private lastFrame = -Infinity;
  private previewAnchor = 0;

  constructor() {
    if (this.room) {
      this.select(defaults('Stations'), false);
    } else {
      this.loadLink();
      this.recover();
    }
  }
  private readTime(now = performance.now()) {
    return this.active ? Math.max(0, (now - this.anchor) / 1000) : this.position;
  }

  private animate() {
    if (!this.drawing && (this.active || this.previewing)) {
      this.drawing = true;
      requestAnimationFrame(this.frame);
    }
  }
  private frame = () => {
    this.drawing = false;
    const now = performance.now();
    if (this.active || this.previewing) {
      // Only repaint the progress rail at 30 Hz. Always check the next boundary.
      if (now - this.lastFrame >= 32 || (this.active && this.readTime(now) >= this.n.start + this.n.sec)) {
        this.refresh(now);
      }
      this.animate();
    }
  };
  private refresh(now = performance.now(), force = false) {
    this.lastFrame = now;
    let atTime = this.readTime(now);
    if (this.active && atTime >= this.limit) {
      this.change('done', this.limit, true);
      return;
    }
    if (this.phase === 'preview') {
      if (this.previewing) {
        this.previewPos = Math.min(this.previewLength, Math.max(0, (now - this.previewAnchor) / 1000));
        if (this.previewPos >= this.previewLength) this.previewing = false;
      }
      this.clip = this.clips.findLastIndex((c) => this.previewPos >= c.offset);
      const c = this.clips[this.clip];
      atTime = Math.min(this.limit, c.time + Math.min(c.duration - 0.001, this.previewPos - c.offset));
    }
    const next = this.phase === 'done' ? finished : at(this.blocks, this.idle ? this.plan.lead : atTime);
    if (force || next.i !== this.n.i || next.display !== this.n.display || next.kind !== this.n.kind) {
      if (next.i !== this.n.i) this.message = '';
      this.n = next;
      this.position = atTime;
    }
    if (this.phase === 'preview') this.position = atTime;
    this.progress = next.kind === 'work' && next.sec ? Math.min(1, Math.max(0, next.done / next.sec)) : 0;
  }
  private change(phase: Phase, atPos = 0, naturalEnd = false, playBoundary = false) {
    this.phase = phase;
    this.position = atPos;
    this.message = '';
    this.anchor = performance.now() - atPos * 1000;
    if (phase !== 'preview') this.previewing = false;
    if (phase === 'idle' || phase === 'preview' || phase === 'invalid') this.blocks = blocksOf(this.plan);
    if (this.active && !this.silent) this.sound.play(this.cues, this.anchor, playBoundary);
    else this.sound.stop(naturalEnd);
    this.refresh(performance.now(), true);
    void keepAwake(this.active || !!this.room?.viewer);
    this.animate();
  }

  private select(next: Workout, save: boolean) {
    if (!makePlan(next)) return false;
    this.version++;
    this.data = next;
    this.drafts.set(familyOf(next), next);
    this.drafts.set(formatOf(next), next);
    if (save && !this.room) this.keepLink();
    this.change('idle');
    return true;
  }
  private keepLink() {
    try {
      history.replaceState(null, '', location.pathname + location.search + '#gym1=' + pack(this.data));
    } catch {}
  }
  set(next: Workout) {
    if (!this.editable || !makePlan(next)) return false;
    if (this.room) return this.room.send('load', next);
    const ok = this.select(next, true);
    if (ok) this.persist();
    return ok;
  }
  loadLink() {
    if (this.room) return;
    if (!this.editable || document.querySelector('dialog[open]')) {
      this.keepLink();
      this.message = 'Finish this screen before opening a different workout.';
      return;
    }
    try {
      const hash = location.hash;
      if (hash === '#90') return this.select(every90, false);
      if (hash && !hash.startsWith('#gym1=')) throw Error('Unsupported workout version');
      const code = hash ? hash.slice(6) : hosted ? pack(defaults('Countdown')) : original;
      if (code.length < 4000 && this.select(unpack(code), false)) return;
    } catch {
      /* show a usable example */
    }
    this.select(unpack(original), false);
    this.change('invalid');
    this.message = 'This workout could not be opened. Edit the example or reset it first.';
  }

  primary() {
    if (this.room?.viewer) return;
    const playing = this.active;
    this.refresh();
    if (playing && !this.active) return;
    if (this.phase === 'invalid') {
      this.set(unpack(original));
      return;
    }
    if (this.phase === 'preview') {
      this.seek(this.previewPos >= this.previewLength ? 0 : this.previewPos, !this.previewing);
      return;
    }
    const action = {
      idle: 'start',
      playing: 'pause',
      paused: 'resume',
      confirm: 'reset',
      done: 'reset',
    } as const;
    this.act(action[this.phase]);
  }
  secondary(pressed?: string) {
    if (this.room?.viewer) return;
    const block = this.blockId;
    this.refresh();
    if ((pressed && pressed !== this.blockId) || block !== this.blockId) return;
    if (this.phase === 'preview') return this.change('idle');
    if (this.phase === 'idle') {
      this.previewPos = 0;
      this.previewing = true;
      this.previewAnchor = performance.now();
      this.change('preview');
      return;
    }
    if (this.phase === 'confirm') return this.change('paused', this.position);
    if (this.n.up) return this.act('finish');
    if (this.paused || this.n.kind === 'ready') return this.act('skip');
    if (this.active) this.act('extend');
  }
  get blockId() {
    return this.phase + '/' + this.n.i + '/' + this.n.sec;
  }
  confirm() {
    if (this.phase === 'paused') this.change('confirm', this.position);
  }
  private act(action: Action) {
    if (this.room) {
      // Creating an AudioContext can block the coach's main thread. Tell
      // the room first, then unlock sound within the same user gesture.
      const sent = this.room.send(action, undefined, this.n.i);
      if (sent && (action === 'start' || action === 'resume') && !this.silent) void this.sound.prime();
      return;
    }
    const time = this.readTime();
    switch (action) {
      case 'start':
        this.change('playing', 0, false, true);
        workouts.started(this.data);
        break;
      case 'pause':
        this.change('paused', time);
        break;
      case 'resume':
        this.change('playing', time, false, Math.abs(time - this.n.start) < 0.001);
        break;
      case 'reset':
        this.change('idle');
        break;
      case 'finish':
        this.change('done', time);
        void this.sound.sample('finish');
        break;
      case 'skip':
        if (this.blocks[this.n.i + 1])
          this.change(this.active ? 'playing' : 'paused', startOf(this.blocks, this.n.i + 1), false, true);
        break;
      case 'extend': {
        const n = at(this.blocks, time);
        if (n.left <= 3.25 || n.sec + 15 > 5400) {
          this.message =
            n.sec + 15 > 5400 ? 'This block has reached its limit.' : 'The next cue has already begun.';
          return;
        }
        const updated = restoreTimes(
          this.plan,
          this.blocks.map((b) => b.sec),
        );
        if (!updated || !lengthen(updated, n.i, n.sec + 15)) return;
        this.blocks = updated;
        this.change('playing', time);
        this.message = 'Added 15 seconds to this block.';
        break;
      }
    }
    this.persist();
  }
  seek(value: number, play: boolean) {
    if (this.phase !== 'preview') return;
    this.previewPos = value;
    this.previewing = play;
    this.previewAnchor = performance.now() - value * 1000;
    this.refresh(performance.now(), true);
    this.animate();
  }
  visibility() {
    if (document.hidden && this.previewing) this.seek(this.previewPos, false);
    if (document.hidden) this.persist();
    this.sound.visibility();
    this.refresh();
    this.room?.sync();
    void keepAwake(this.active || !!this.room?.viewer);
  }
  private persist() {
    if (this.room) return;
    try {
      if (!this.active && !this.paused) {
        sessionStorage.removeItem(storageKey);
        return;
      }
      sessionStorage.setItem(
        storageKey,
        JSON.stringify([
          pack(this.data),
          this.active,
          this.readTime(),
          Date.now(),
          this.blocks.map((b) => b.sec),
        ]),
      );
    } catch {}
  }
  private recover() {
    if (performance.getEntriesByType('navigation')[0]?.toJSON().type !== 'reload' || this.phase === 'invalid')
      return;
    try {
      const [signature, playing, pos, saved, times] = JSON.parse(
        sessionStorage.getItem(storageKey) || 'null',
      );
      const age = Date.now() - saved;
      if (
        signature !== pack(this.data) ||
        typeof playing !== 'boolean' ||
        !Number.isFinite(pos) ||
        pos < 0 ||
        !Number.isFinite(saved) ||
        age < 0 ||
        age > 86400000
      )
        return;
      const b = restoreTimes(this.plan, times);
      if (!b) return;
      const x = pos + (playing ? age / 1000 : 0);
      if (x >= total(b)) return;
      this.blocks = b;
      this.change(playing ? 'playing' : 'paused', x);
    } catch {
      /* no running session */
    }
  }

  private receive(snap: Snapshot, ageMs: number, changed: boolean) {
    const elapsed = snap.positionMs / 1000 + (snap.phase === 'playing' ? ageMs / 1000 : 0);
    if (!changed) {
      if (this.active && snap.phase === 'playing' && Math.abs(elapsed - this.readTime()) > 0.04)
        this.change('playing', elapsed);
      return;
    }
    const plan = makePlan(snap.workout);
    const b = plan && restoreTimes(plan, snap.durations);
    if (!b) return;
    const sameWorkout = pack(snap.workout) === pack(this.data);
    // The local animation may have crossed the finish just before the room
    // confirmed it. Let the already playing tone finish.
    if (sameWorkout && this.phase === 'done' && snap.phase === 'done' && this.position === elapsed) return;
    const runningHere = sameWorkout && (this.active || this.paused);
    const newRun = !this.room?.viewer && snap.phase === 'playing' && !runningHere;
    const manualFinish = snap.phase === 'done' && runningHere && elapsed < total(b);
    // Test the controller's position before adding transit time. A slow
    // audio device can delay receipt of a real start. Resuming just after
    // a cue must never play that cue a second time.
    const playBoundary =
      snap.phase === 'playing' &&
      (!this.active || this.n.kind === 'ready') &&
      snap.positionMs === at(b, snap.positionMs / 1000).start * 1000;
    const naturalEnd = snap.phase === 'done' && this.active && !manualFinish;
    if (!sameWorkout) this.select(snap.workout, false);
    this.blocks = b;
    // A second coach can replace the workout while an editor or share card
    // still shows the old one. Never apply or export that stale view.
    if (!sameWorkout || snap.phase !== 'idle')
      document.querySelectorAll('dialog[open]').forEach((dialog) => (dialog as HTMLDialogElement).close());
    this.change(snap.phase, elapsed, naturalEnd, playBoundary);
    if (newRun) workouts.started(snap.workout);
    if (manualFinish && !this.silent) void this.sound.sample('finish');
  }
}
