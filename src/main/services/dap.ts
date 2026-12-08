// Content-Length framed JSON, shared by the language server and debug adapter.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { killTree } from './toolchain';

export class Framed {
  private buffer: Buffer = Buffer.alloc(0);
  onMessage: (m: any) => void = () => {};

  constructor(readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.on('data', (d: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, d]);
      for (;;) {
        const end = this.buffer.indexOf('\r\n\r\n');
        if (end < 0) return;
        const length = Number(/Content-Length: *(\d+)/i.exec(this.buffer.subarray(0, end).toString())?.[1] ?? 0);
        if (this.buffer.length < end + 4 + length) return;
        const body = this.buffer.subarray(end + 4, end + 4 + length).toString('utf8');
        this.buffer = this.buffer.subarray(end + 4 + length);
        if (length) this.onMessage(JSON.parse(body));
      }
    });
    child.stdin.on('error', () => {});
    child.stderr.resume();
  }
  send(message: object) {
    const body = JSON.stringify(message);
    if (this.child.stdin.writable) this.child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  }
}

/** Minimal Debug Adapter Protocol client for lldb-dap. */
export class Dap {
  private io: Framed;
  private seq = 1;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  onEvent: (event: string, body: any) => void = () => {};
  onExit: () => void = () => {};

  constructor(private child: ChildProcessWithoutNullStreams) {
    this.io = new Framed(child);
    this.io.onMessage = (m) => {
      if (m.type === 'event') this.onEvent(m.event, m.body ?? {});
      if (m.type !== 'response') return;
      const w = this.waiting.get(m.request_seq);
      this.waiting.delete(m.request_seq);
      if (m.success) w?.resolve(m.body ?? {});
      else w?.reject(new Error(m.body?.error?.format ?? m.message ?? `${m.command} failed`));
    };
    const closed = () => {
      for (const w of this.waiting.values()) w.reject(new Error('The debugger closed'));
      this.waiting.clear();
      this.onExit();
      this.onExit = () => {};
    };
    child.on('exit', closed);
    child.on('error', closed);
  }
  request(command: string, args: unknown): Promise<any> {
    const seq = this.seq++;
    return new Promise((resolve, reject) => {
      this.waiting.set(seq, { resolve, reject });
      this.io.send({ seq, type: 'request', command, arguments: args });
    });
  }
  kill() { if (this.child.exitCode === null) killTree(this.child.pid); }
}
