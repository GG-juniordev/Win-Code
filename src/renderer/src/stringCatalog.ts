// String Catalog file format.

export interface Unit { stringUnit?: { state: string; value: string } }
export interface Localization extends Unit { variations?: { plural?: Record<string, Unit>; [k: string]: unknown }; [k: string]: unknown }
export interface Entry { comment?: string; extractionState?: string; shouldTranslate?: boolean; localizations?: Record<string, Localization>; [k: string]: unknown }
export interface Catalog { sourceLanguage: string; strings: Record<string, Entry>; version: string; [k: string]: unknown }

export const languageName = (code: string) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; } };
/** Writes JSON the way Xcode does, with a space before each colon. */
export function writeCatalog(c: Catalog): string {
  const write = (v: unknown, pad: string): string => {
    if (!v || typeof v !== 'object') return JSON.stringify(v);
    const inner = `${pad}  `;
    if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => inner + write(x, inner)).join(',\n')}\n${pad}]` : '[\n\n' + pad + ']';
    const keys = Object.keys(v).filter((k) => (v as any)[k] !== undefined);
    return keys.length ? `{\n${keys.map((k) => `${inner}${JSON.stringify(k)} : ${write((v as any)[k], inner)}`).join(',\n')}\n${pad}}` : `{\n\n${pad}}`;
  };
  const strings = Object.fromEntries(Object.entries(c.strings).sort(([a], [b]) => (a < b ? -1 : 1)));
  return write({ ...c, strings }, '');
}
