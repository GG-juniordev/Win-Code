// Reads Swift Testing's event stream and LLVM coverage reports.
import type { FileCoverage, Issue, TestCase } from '@shared/types';

export interface TestEvent { id: string; status?: TestCase['status']; duration?: number; file?: string; line?: number; issue?: Issue }

/** Turns event stream records into updates. `started` remembers when each test began. */
export function readEvents(text: string, started: Map<string, number>): TestEvent[] {
  const out: TestEvent[] = [];
  for (const row of text.split(/\r?\n/)) {
    if (!row.trim()) continue;
    let r: any;
    try { r = JSON.parse(row); } catch { continue; }
    const p = r.payload ?? {};
    const at = (l: any): { file?: string; line?: number; column?: number } => (l ? { file: l._filePath ?? l.filePath, line: l.line, column: l.column } : {});
    // "Target.Suite/name()/File.swift:9:6" becomes the name `swift test list` prints.
    const id = String(r.kind === 'test' ? p.id : p.testID ?? '').replace(/\/[^/]+\.swift:\d+:\d+$/, '');
    if (r.kind === 'test') { if (p.kind === 'function') out.push({ id, file: at(p.sourceLocation).file, line: p.sourceLocation?.line }); continue; }
    if (p.kind === 'testStarted') { started.set(id, p.instant?.absolute ?? 0); out.push({ id, status: 'running' }); }
    else if (p.kind === 'testSkipped') out.push({ id, status: 'skipped' });
    else if (p.kind === 'testEnded') out.push({ id, status: p.messages?.some((m: any) => m.symbol === 'fail') ? 'failed' : 'passed', duration: Math.max(0, (p.instant?.absolute ?? 0) - (started.get(id) ?? p.instant?.absolute ?? 0)) });
    else if (p.kind === 'issueRecorded' && !p.issue?.isKnown) {
      const [head, ...details] = (p.messages ?? []).map((m: any) => String(m.text));
      // The details start by repeating the expression; what follows are the values inside it.
      const code = String(head ?? '').replace(/^Expectation failed: /, '');
      const values = details.filter((d: string) => d !== `${code} → false`);
      out.push({ id, issue: { severity: p.issue?.severity === 'warning' ? 'warning' : 'error', message: `${head ?? 'Issue recorded'}${values.length ? ` (${values.join(', ')})` : ''}`, ...at(p.issue?.sourceLocation), source: 'test' } });
    }
  }
  return out;
}

/** Times each line ran, from coverage segments: `[line, column, count, hasCount, isRegionEntry, isGap]`. */
export function lineCounts(segments: [number, number, number, boolean, boolean, boolean][]): Record<number, number> {
  const out: Record<number, number> = {};
  let wrapped: (typeof segments)[number] | null = null;
  for (let i = 0; i < segments.length;) {
    const line = segments[i][0];
    const here = [];
    while (i < segments.length && segments[i][0] === line) here.push(segments[i++]);
    const entries = here.filter((s) => s[3] && s[4] && !s[5]);
    const counts = [...(wrapped?.[3] ? [wrapped[2]] : []), ...entries.map((s) => s[2])];
    if (counts.length) out[line] = Math.max(...counts);
    wrapped = here.at(-1)!;
    if (wrapped[3] && i < segments.length) for (let n = line + 1; n < segments[i][0]; n++) out[n] = wrapped[2];
  }
  return out;
}

/** Coverage of the project's own sources, without tests, dependencies and generated code. */
export function readCoverage(json: string, root: string): FileCoverage[] {
  const out = new Map<string, FileCoverage>();
  const base = `${root.toLowerCase()}\\`;
  for (const f of JSON.parse(json).data?.[0]?.files ?? []) {
    const path = String(f.filename).replace(/\//g, '\\');
    if (!path.toLowerCase().startsWith(base) || /^(\.build|tests)\\/i.test(path.slice(base.length))) continue;
    out.set(path.toLowerCase(), { path, covered: f.summary.lines.covered, total: f.summary.lines.count, lines: lineCounts(f.segments) });
  }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}
