import type { Workout } from './workout.ts';

export type Action = 'start' | 'pause' | 'resume' | 'reset' | 'skip' | 'extend' | 'finish' | 'load';
export type Snapshot = {
  revision: number;
  phase: 'idle' | 'playing' | 'paused' | 'done';
  workout: Workout;
  durations: number[];
  positionMs: number;
  nowMs: number;
  sentMs?: number;
  sonos: boolean;
  wled: boolean;
  displayUrl: string;
  problem?: string;
  warning?: string;
};
type Receive = (snap: Snapshot, ageMs: number, changed: boolean) => void;

export function openRoom(receive: Receive) {
  // Only progg-gym inserts this marker. A public link or workout card can
  // never select a controller, discover a network, or send device commands.
  const role = document.querySelector<HTMLMetaElement>('meta[name=progg-room]')?.content;
  if (role === 'coach' || role === 'display') return new Room(role === 'display', receive);
}

class Room {
  viewer: boolean;
  online = $state(false);
  pending = $state(false);
  error = $state('');
  warning = $state('');
  sonos = $state(false);
  wled = $state(false);
  displayURL = $state('');
  latency = $state(0);
  private revision = -1;
  private socket?: WebSocket;
  private heartbeat?: number;
  private lastReply = 0;
  private best = Infinity;
  private offset?: number;
  private receive: Receive;

  constructor(viewer: boolean, receive: Receive) {
    this.viewer = viewer;
    this.receive = receive;
    this.connect();
  }
  private connect() {
    this.offset = undefined;
    this.best = Infinity;
    this.revision = -1;
    const url = new URL(this.viewer ? '/room/display' : '/room/coach', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = (this.socket = new WebSocket(url));
    socket.onopen = () => {
      this.lastReply = performance.now();
      this.sync();
      this.heartbeat = window.setInterval(() => {
        if (performance.now() - this.lastReply > 12000) socket.close();
        else this.sync();
      }, 4000);
    };
    socket.onmessage = (event) => {
      const now = (this.lastReply = performance.now());
      const state: Snapshot = JSON.parse(event.data);
      const changed = this.revision !== state.revision;
      if (state.sentMs !== undefined) {
        const rtt = now - state.sentMs;
        this.latency = Math.round(rtt);
        // Prefer short round trips. Ignore a late reply from a sleeping tab.
        if (rtt <= this.best + 2 && rtt < 2000) {
          this.best = Math.min(this.best, rtt);
          this.offset = state.nowMs - now + rtt / 2;
        }
      }
      this.revision = state.revision;
      this.sonos = state.sonos;
      this.wled = state.wled;
      this.displayURL = state.displayUrl;
      this.warning = state.warning || '';
      this.online = true;
      if (changed || state.problem) {
        this.error = state.problem || '';
        this.pending = false;
      }
      const age = this.offset === undefined ? 0 : Math.max(0, now + this.offset - state.nowMs);
      this.receive(state, age, changed);
    };
    socket.onclose = () => {
      this.online = false;
      this.pending = false;
      clearInterval(this.heartbeat);
      window.setTimeout(() => this.connect(), 1200);
    };
  }
  sync() {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ action: 'sync', sentMs: performance.now() }));
    }
  }
  send(action: Action, workout?: Workout, block?: number) {
    if (this.viewer || this.pending || !this.online || this.socket?.readyState !== WebSocket.OPEN)
      return false;
    this.pending = true;
    this.error = '';
    this.socket.send(JSON.stringify({ action, workout, block, revision: this.revision }));
    return true;
  }
}
