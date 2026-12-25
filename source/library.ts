// The library contains reusable setups only. Each run keeps its own clock,
// recovery data and hardware state. A blocked or full browser store must
// never prevent a workout from starting.
export const recentLimit = 6;
export const savedLimit = 40;

type Shelf<T> = { saved: T[]; recent: T[] };
type StorageOwner = Pick<Window, 'localStorage'>;
export const sameSetup = <T>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);

export class Library<T> {
  private memory?: Shelf<T>;
  private readonly key: string;
  private readonly parse: (value: unknown) => T | undefined;

  constructor(key: string, parse: (value: unknown) => T | undefined) {
    this.key = key;
    this.parse = parse;
  }
  get temporary() {
    return !!this.memory;
  }
  private readList(input: unknown, limit: number): T[] {
    const list: T[] = [];
    if (!Array.isArray(input)) return list;
    for (const raw of input.slice(0, limit)) {
      const setup = this.parse(raw);
      if (setup && !list.some((item) => sameSetup(setup, item))) list.push(setup);
    }
    return list;
  }
  read(owner: StorageOwner = globalThis): Shelf<T> {
    if (this.memory) return this.memory;
    let raw: string | null;
    try {
      raw = owner.localStorage.getItem(this.key);
    } catch {
      return (this.memory = { saved: [], recent: [] });
    }
    if (raw && raw.length <= 100000) {
      try {
        const data = JSON.parse(raw);
        return {
          saved: this.readList(data?.saved, savedLimit),
          recent: this.readList(data?.recent, recentLimit),
        };
      } catch {
        // Ignore broken or obsolete data. Do not write during a read.
      }
    }
    return { saved: [], recent: [] };
  }
  private write(shelf: Shelf<T>, owner: StorageOwner = globalThis) {
    if (!this.memory) {
      try {
        owner.localStorage.setItem(this.key, JSON.stringify(shelf));
        return shelf;
      } catch {
        // Keep this tab usable when the storage quota runs out.
      }
    }
    this.memory = shelf;
    return shelf;
  }

  // Read before changing either list so a second tab's edits are retained.
  setSaved(data: T, keep: boolean) {
    const shelf = this.read();
    const item = this.parse(data);
    if (!item) return shelf;
    const saved = shelf.saved.filter((x) => !sameSetup(item, x));
    if (keep && saved.length >= savedLimit) return shelf;
    if (keep) saved.unshift(item);
    return this.write({ ...shelf, saved });
  }
  // An embedded editor can be detached before the host acknowledges Start.
  // In that case the host owns storage for both the read and the write.
  started(data: T, owner?: StorageOwner) {
    const item = this.parse(data);
    if (!item) return;
    const shelf = this.read(owner);
    const recent = [item, ...shelf.recent.filter((x) => !sameSetup(item, x))].slice(0, recentLimit);
    this.write({ ...shelf, recent }, owner);
  }
  clearRecent() {
    return this.write({ ...this.read(), recent: [] });
  }
}
