// String Catalog (.xcstrings) lookups for previews.
import type { Arg, Expr } from './ast';

/** A translation: plain text, or one per plural category. */
export type Translation = string | Record<string, string>;
/** Translations by key, then by language. Keys are stored in the form `canonical` returns. */
export type Strings = Record<string, Record<string, Translation>>;

const SPECIFIER = /%%|%(?:\d+\$)?[-+ 0#]*\d*(?:\.\d+)?(?:ll|l|h|q|z)?[@dDiuUxXoOfFeEgGcCsSaA]/g;
/** `%lld` and `%@` depend on types the parser does not know, so every placeholder counts as the same one. */
export const canonical = (key: string) => key.replace(SPECIFIER, (m) => (m === '%%' ? m : '%@'));

/** Languages written from right to left. */
export const isRTL = (locale: string) => /^(ar|he|iw|fa|ur|ps|sd|ug|yi|dv|ku-Arab)\b/i.test(locale);
/** Xcode's pseudolanguage for testing mirrored layout without translations. */
export const RTL_PSEUDO = 'rtl-pseudo';

export function translate(strings: Strings, key: string, locale: string, values: { text: string; number?: number }[]): string | null {
  const entry = strings[canonical(key)];
  if (!entry) return null;
  // `pt-BR` falls back to `pt`.
  const t = entry[locale] ?? entry[locale.split('-')[0]] ?? entry[Object.keys(entry).find((l) => l.split('-')[0] === locale.split('-')[0]) ?? ''];
  if (t === undefined) return null;
  let text: string;
  if (typeof t === 'string') text = t;
  else {
    const n = values.find((v) => v.number !== undefined)?.number ?? 0;
    let rule = 'other';
    try { rule = new Intl.PluralRules(locale).select(n); } catch { /* Unknown language codes use "other". */ }
    text = (n === 0 ? t.zero : undefined) ?? t[rule] ?? t.other ?? Object.values(t)[0] ?? '';
  }
  if (!values.length) return text;
  let next = 0;
  return text.replace(SPECIFIER, (m) => { if (m === '%%') return '%'; const at = /^%(\d+)\$/.exec(m); return values[at ? Number(at[1]) - 1 : next++]?.text ?? m; });
}

/** Views and modifiers whose first unlabelled string is looked up. */
export const LOCALIZED = new Set([
  'Text', 'Button', 'Label', 'Toggle', 'Section', 'Picker', 'NavigationLink', 'TextField', 'SecureField', 'Tab', 'GroupBox', 'LabeledContent', 'Stepper', 'ProgressView', 'Menu', 'Link', 'ContentUnavailableView', 'ColorPicker', 'DatePicker', 'DisclosureGroup', 'ShareLink',
  'navigationTitle', 'accessibilityLabel', 'accessibilityHint', 'accessibilityValue', 'alert', 'confirmationDialog', 'help', 'LocalizedStringKey', 'LocalizedStringResource', 'NSLocalizedString',
]);
/** Labelled arguments that are looked up as well. */
export const LOCALIZED_LABELS = new Set(['prompt', 'localized', 'titleKey']);

/** The catalog key for a string literal, as Xcode would extract it. */
export function keyOf(e: Expr & { k: 'str' }): string {
  // Percent signs are only escaped next to interpolations.
  const plain = e.parts.every((p) => typeof p === 'string');
  return e.parts.map((p) => {
    if (typeof p === 'string') return plain ? p : p.replace(/%/g, '%%');
    const spec = p.format?.find((a) => a.label === 'specifier')?.value;
    if (spec?.k === 'str') return spec.parts.join('');
    const x = p.e;
    const integer = x.k === 'int' || (x.k === 'call' && x.fn.k === 'id' && x.fn.name === 'Int') || (x.k === 'member' && x.name === 'count');
    return integer ? '%lld' : '%@';
  }).join('');
}

/** Every literal in a file that SwiftUI would localize. */
export function extractKeys(node: unknown, out = new Set<string>()): Set<string> {
  if (!node || typeof node !== 'object') return out;
  const n = node as any;
  if (n.k === 'call') {
    const name = n.fn.k === 'id' || n.fn.k === 'member' ? n.fn.name : '';
    (n.args as Arg[]).forEach((a, i) => {
      const literal = a.value.k === 'cond' ? [a.value.a, a.value.b] : [a.value];
      if ((i === 0 && !a.label && LOCALIZED.has(name)) || (a.label && LOCALIZED_LABELS.has(a.label))) for (const l of literal) if (l.k === 'str') { const key = keyOf(l); if (/\p{L}/u.test(key.replace(SPECIFIER, ''))) out.add(key); }
    });
  }
  for (const v of Object.values(n)) if (typeof v === 'object') extractKeys(v, out);
  return out;
}
