// Messages between the IDE, the preview server and preview runtimes (canvas or phone).
import type { SourceFile } from '@preview/ast';
import type { A11yInfo, A11yIssue, Place } from '@preview/a11y';
import type { Strings } from '@preview/localize';
import type { Timing } from '@preview/profiler';
import type { StoreConfig } from '@preview/storekit';

/** iOS releases the preview can imitate, newest first. */
export const IOS_VERSIONS = [26, 18, 17] as const;
export type IOSVersion = (typeof IOS_VERSIONS)[number];
export const iosLabel = (v: IOSVersion) => (v === 26 ? 'iOS 26 (Liquid Glass)' : `iOS ${v}`);

export interface PreviewConfig {
  ios: IOSVersion;
  /** Index into the list of previews, or 'app' to run the @main scene. */
  selected: number | 'app';
  colorScheme: 'light' | 'dark';
  dynamicType: number;
  /** Click selects views instead of interacting. */
  selectable: boolean;
  syncState: boolean;
  /** Language code, the right-to-left pseudolanguage, or empty for the app's own language. */
  language: string;
  /** Hovering shows what VoiceOver would say. */
  accessibility: boolean;
}

export interface PreviewAssets {
  colors: Record<string, { light: string; dark: string }>;
  images: Record<string, string>;
  strings?: Strings;
  sourceLanguage?: string;
  store?: StoreConfig;
  /**
   * Files the app ships, such as videos or JSON. The IDE gives their paths on disk; the preview server serves them
   * and hands phones and the canvas their addresses instead.
   */
  bundle?: Record<string, string>;
}

export type IdeToServer =
  | { type: 'reset'; files: SourceFile[]; config: PreviewConfig; assets: PreviewAssets }
  | { type: 'file'; file: SourceFile; sentAt: number }
  | { type: 'removeFile'; path: string }
  | { type: 'config'; config: PreviewConfig }
  | { type: 'strings'; strings: Strings; sourceLanguage: string }
  | { type: 'store'; store: StoreConfig }
  | { type: 'resetPurchases' }
  | { type: 'audit' }
  | { type: 'monitor'; on: boolean }
  | { type: 'profile'; on: boolean }
  | { type: 'restart' };

export interface StateChange {
  /** Structural path of the view that owns the state. */
  path: string;
  name: string;
  value: unknown;
}

/** Sent by a runtime. Phones are untrusted, so the server validates every field. */
export type RuntimeToServer =
  | { type: 'hello'; name: string; desktop: boolean }
  | { type: 'log'; level: 'print' | 'error' | 'event'; text: string }
  | { type: 'state'; change: StateChange }
  | { type: 'a11y'; info: A11yInfo }
  | { type: 'audit'; issues: A11yIssue[]; checked: number; manual: number }
  | { type: 'perf'; fps: number; render: number }
  | { type: 'profile'; seconds: number; renders: number; root: Timing }
  | { type: 'select'; file: string; start: number; end: number; kind: string }
  | { type: 'rendered'; sentAt: number; previews: { name: string; file: string }[]; unsupported: string[]; error?: string };

export type ServerToIde = RuntimeToServer & { client: string; clientName: string; desktop: boolean };

export type ServerToRuntime = IdeToServer | { type: 'state'; change: StateChange };

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length < 50 && v.every((s) => str(s, 1000));
const isPlace = (p: any): p is Place => Boolean(p) && str(p.file, 1000) && num(p.start) && num(p.end) && str(p.kind, 100);

function timing(t: any, depth: number): Timing | null {
  if (!t || depth > 125 || !str(t.name, 500) || !num(t.weight) || !Array.isArray(t.children)) return null;
  return { name: t.name, weight: t.weight, file: str(t.file, 1000) ? t.file : undefined, offset: num(t.offset) ? t.offset : undefined, children: t.children.slice(0, 500).flatMap((c: unknown) => timing(c, depth + 1) ?? []) };
}

/** Validates a message from a runtime, returning null when it is malformed. */
export function parseRuntimeMessage(raw: string): RuntimeToServer | null {
  if (raw.length > 1_000_000) return null;
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  switch (m.type) {
    case 'hello':
      return str(m.name, 80) ? { type: 'hello', name: m.name, desktop: m.desktop === true } : null;
    case 'log':
      return ['print', 'error', 'event'].includes(m.level) && str(m.text, 20_000) ? { type: 'log', level: m.level, text: m.text } : null;
    case 'state':
      return m.change && str(m.change.path, 2000) && str(m.change.name, 200)
        ? { type: 'state', change: { path: m.change.path, name: m.change.name, value: m.change.value } }
        : null;
    case 'select':
      return str(m.file, 1000) && num(m.start) && num(m.end) && str(m.kind, 100)
        ? { type: 'select', file: m.file, start: m.start, end: m.end, kind: m.kind }
        : null;
    case 'a11y': {
      const i = m.info;
      const c = i?.contrast;
      return i && str(i.label, 5000) && str(i.value, 5000) && str(i.hint, 5000) && num(i.width) && num(i.height) && strings(i.traits) && strings(i.problems) && (!c || (num(c.needed) && (c.ratio === null || num(c.ratio))))
        ? { type: 'a11y', info: { label: i.label, value: i.value, hint: i.hint, width: i.width, height: i.height, traits: i.traits, problems: i.problems, guessed: i.guessed === 'symbol' || i.guessed === 'file' ? i.guessed : undefined, contrast: c ? { ratio: c.ratio, needed: c.needed } : undefined } }
        : null;
    }
    case 'audit':
      return Array.isArray(m.issues) && num(m.checked) && num(m.manual)
        ? { type: 'audit', checked: m.checked, manual: m.manual, issues: m.issues.slice(0, 300).flatMap((i: any) => (i && str(i.message, 1000) && isPlace(i.at) ? [{ message: i.message, at: i.at }] : [])) }
        : null;
    case 'perf': return num(m.fps) && num(m.render) ? { type: 'perf', fps: m.fps, render: m.render } : null;
    case 'profile': { const root = timing(m.root, 0); return num(m.seconds) && num(m.renders) && root ? { type: 'profile', seconds: m.seconds, renders: m.renders, root } : null; }
    case 'rendered':
      return num(m.sentAt) && Array.isArray(m.previews) && Array.isArray(m.unsupported)
        ? {
            type: 'rendered',
            sentAt: m.sentAt,
            previews: m.previews.filter((p: any) => p && str(p.name, 200) && str(p.file, 1000)).slice(0, 200).map((p: any) => ({ name: p.name, file: p.file })),
            unsupported: m.unsupported.filter((p: unknown) => str(p, 200)).slice(0, 100),
            error: str(m.error, 4000) ? m.error : undefined,
          }
        : null;
    default:
      return null;
  }
}
