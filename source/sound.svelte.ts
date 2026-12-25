import type { Cue } from './events.ts';

const lookAhead = 0.65; // seconds on the audio clock
const staleAfter = 0.25;
const frequencies = { go: 880, rest: 440, tick: 600, finish: 330 };
type Tone = keyof typeof frequencies;
const key = 'progg.timer.sound';

// The animation loop never fires tones. Queue only the next fraction of a
// second, so the audio thread can cross a busy frame and Pause can cancel it.
export class Sound {
  enabled = $state(true);
  blocked = $state(false);
  on = $derived(this.enabled && !this.blocked);
  title = $derived((this.on ? 'Mute' : this.blocked ? 'Retry' : 'Enable') + ' tones on this device');
  private audio?: AudioContext;
  private unlocking?: Promise<void>;
  private voices = new Set<OscillatorNode>();
  private timer?: number;
  // The final tone can already be queued when the polling interval has ended.
  private scheduled = false;
  private sheet: Cue[] = [];
  private index = 0;
  private epoch = 0;
  private generation = 0;
  private playing = false;

  constructor() {
    try {
      this.enabled = localStorage.getItem(key) !== 'off';
    } catch {
      /* private browsing */
    }
  }

  private cancel() {
    this.generation++;
    this.scheduled = false;
    window.clearInterval(this.timer);
    this.timer = undefined;
    for (const voice of this.voices) {
      try {
        voice.stop();
      } catch {
        /* ended between callbacks */
      }
      voice.disconnect?.();
    }
    this.voices.clear();
  }

  private ring(tone: Tone, when: number) {
    const ctx = this.audio!;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    const length = tone === 'tick' ? 0.09 : tone === 'finish' ? 0.55 : 0.28;
    osc.frequency.value = frequencies[tone];
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.17, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(gain);
    gain.connect(ctx.destination);
    this.voices.add(osc);
    osc.onended = () => {
      this.voices.delete(osc);
      gain.disconnect();
    };
    osc.start(when);
    osc.stop(when + length + 0.02);
  }

  prime() {
    if (this.enabled) return this.unlock();
  }

  private unlock() {
    if (this.audio?.state === 'running') return Promise.resolve();
    if (this.unlocking) return this.unlocking;
    try {
      if (!this.audio || this.audio.state === 'closed') {
        try {
          const session = Reflect.get(navigator, 'audioSession');
          if (session) session.type = 'transient';
        } catch {
          /* optional audio mixing hint */
        }
        this.audio = new AudioContext();
        this.audio.onstatechange = () => {
          if (!this.enabled || document.hidden) return;
          if (this.audio?.state === 'running') {
            this.blocked = false;
            if (this.playing && !this.unlocking) this.restart();
          } else if (this.playing) {
            this.cancel();
            this.restart();
          }
        };
      }
      const ctx = this.audio;
      let timeout: number;
      this.unlocking = Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          timeout = window.setTimeout(resolve, 1200);
        }),
      ])
        .catch(() => {})
        .then(() => {
          clearTimeout(timeout);
          this.unlocking = undefined;
          this.blocked = ctx.state !== 'running';
        });
      return this.unlocking;
    } catch {
      this.blocked = true;
      return Promise.resolve();
    }
  }

  private restart(includeBoundary = false) {
    if (this.scheduled || !this.enabled || document.hidden) return;
    const generation = this.generation;
    const from = performance.now() - this.epoch - (includeBoundary ? staleAfter * 1000 : 0);
    this.index = this.sheet.findIndex((cue) => cue.atMs >= from);
    if (this.index === -1) this.index = this.sheet.length;
    const start = () => {
      if (this.scheduled || generation !== this.generation || !this.playing || !this.on || document.hidden)
        return;
      this.scheduled = true;
      this.pump();
      if (this.index < this.sheet.length && !this.timer) this.timer = window.setInterval(this.pump, 90);
    };
    if (this.audio?.state === 'running') start();
    else void this.unlock().then(start);
  }

  private pump = () => {
    const ctx = this.audio;
    if (!this.playing || !this.on || document.hidden || ctx?.state !== 'running') return;
    const elapsed = performance.now() - this.epoch;
    const current = ctx.currentTime;
    while (this.index < this.sheet.length) {
      const cue = this.sheet[this.index];
      const wait = (cue.atMs - elapsed) / 1000;
      if (wait > lookAhead) break;
      this.index++;
      if (wait < -staleAfter || !cue.tone) continue;
      try {
        this.ring(cue.tone, current + Math.max(0, wait));
      } catch {
        this.blocked = true;
        this.cancel();
        return;
      }
    }
    if (this.index === this.sheet.length) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  };

  play(cues: Cue[], epoch: number, includeBoundary: boolean) {
    this.cancel();
    this.sheet = cues;
    this.epoch = epoch;
    this.playing = true;
    this.restart(includeBoundary);
  }

  stop(naturalEnd = false) {
    if (naturalEnd) this.pump(); // leave the already scheduled finish cue intact
    this.playing = false;
    if (!naturalEnd) this.cancel();
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async sample(tone: Tone) {
    if (!this.enabled || document.hidden) return;
    const generation = this.generation;
    const start = performance.now();
    await this.unlock();
    if (!this.on || document.hidden || this.generation !== generation || performance.now() - start > 350)
      return;
    try {
      this.ring(tone, this.audio!.currentTime);
    } catch {
      this.blocked = true;
    }
  }

  toggle() {
    this.cancel();
    this.enabled = !this.on;
    this.blocked = false;
    try {
      localStorage.setItem(key, this.enabled ? 'on' : 'off');
    } catch {
      /* storage disabled */
    }
    if (this.enabled) {
      if (this.playing) this.restart();
      void this.sample('tick');
    }
  }

  visibility() {
    if (document.hidden) return this.cancel();
    if (!this.playing) return;
    if (this.timer && this.audio?.state === 'running') this.pump();
    else if (!this.unlocking) this.restart();
  }
}
