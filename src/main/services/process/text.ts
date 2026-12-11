// Cleans up terminal output from command line tools.

/** Colour codes, cursor movement and window titles. */
export const ANSI = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Z0-9]|[=>])/g;

/** Removes colour codes and normalises line endings. */
export const clean = (text: string) => text.replace(ANSI, '').replace(/\r+\n/g, '\n');

/**
 * Splits a stream into lines as it arrives. A carriage return on its own redraws the line, as progress bars do, so only
 * the text after the last one is kept.
 */
export class LineSplitter {
  private rest = '';
  push(text: string): string[] {
    const lines = (this.rest + clean(text)).split('\n');
    this.rest = lines.pop()!;
    return lines.map(redraw);
  }
  /** Returns what is left when the stream ends. */
  end(): string[] { const r = this.rest; this.rest = ''; return r ? [redraw(r)] : []; }
}
const redraw = (line: string) => { const i = line.lastIndexOf('\r'); return i < 0 ? line : line.slice(i + 1); };
