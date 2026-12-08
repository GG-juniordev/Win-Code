// Measures how long Swift functions and view bodies take in the preview engine.
export interface Timing { name: string; file?: string; offset?: number; weight: number; children: Timing[] }

export class Profiler {
  readonly root: Timing = { name: '', weight: 0, children: [] };
  readonly startedAt = performance.now();
  renders = 0;
  private stack: Timing[] = [this.root];
  private last = performance.now();

  measure<T>(name: string, file: string | undefined, offset: number | undefined, work: () => T): T {
    this.tick();
    const parent = this.stack.at(-1)!;
    let node = parent.children.find((c) => c.name === name && c.file === file);
    if (!node) parent.children.push((node = { name, file, offset, weight: 0, children: [] }));
    this.stack.push(node);
    try { return work(); } finally { this.tick(); this.stack.pop(); }
  }
  /** Adds the time since the last change to whatever was running. */
  private tick() { const now = performance.now(); this.stack.at(-1)!.weight += now - this.last; this.last = now; }

  /** The busiest part of the tree, small enough to send. Time outside any function is idle and not counted. */
  result(limit = 1500): Timing {
    let left = limit;
    const total = (t: Timing): number => t.weight + t.children.reduce((n, c) => n + total(c), 0);
    const trim = (t: Timing, depth: number): Timing => {
      const keep = depth > 120 ? [] : [...t.children].sort((a, b) => total(b) - total(a)).filter(() => left-- > 0);
      const rest = t.children.filter((c) => !keep.includes(c)).reduce((n, c) => n + total(c), 0);
      return { ...t, weight: Math.round((t.weight + rest) * 1000) / 1000, children: keep.map((c) => trim(c, depth + 1)) };
    };
    return { ...trim(this.root, 0), weight: 0 };
  }
}
