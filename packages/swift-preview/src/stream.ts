// AsyncStream and AsyncThrowingStream.
import { Implicit, Obj, type CallArg } from './values';

export class StreamVal {
  private queue: any[] = [];
  private waiting: ((r?: unknown) => void) | null = null;
  private ended = false;
  private error: unknown;
  readonly continuation: Obj;

  constructor(private readonly call: (fn: any, args: CallArg[]) => any) { this.continuation = new Obj('_Continuation', { onTermination: null, $: { stream: this } }); }

  push(v: any) { if (!this.ended) { this.queue.push(v); this.waiting?.(); } }
  finish(reason: 'finished' | 'cancelled' = 'finished', error?: unknown) {
    if (this.ended) return;
    this.ended = true;
    this.error = error;
    this.waiting?.();
    const done = this.continuation.f.onTermination;
    if (done) this.call(done, [{ v: new Implicit(reason) }]);
  }

  async *[Symbol.asyncIterator]() {
    try {
      for (;;) {
        while (this.queue.length) yield this.queue.shift();
        if (this.ended) { if (this.error) throw this.error; return; }
        await new Promise((r) => { this.waiting = r; });
        this.waiting = null;
      }
    } finally {
      this.finish('cancelled');
    }
  }
}
