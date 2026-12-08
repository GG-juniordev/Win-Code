// Finds Prettier's settings for a file. JavaScript configs are ignored, because loading one would run project code.
import { parse } from 'yaml';
import type { PrettierOptions } from '@shared/types';

export const PRETTIER_LANGUAGES: Record<string, string> = { json: 'json', jsonc: 'json', js: 'babel', mjs: 'babel', cjs: 'babel', jsx: 'babel', ts: 'typescript', tsx: 'typescript', css: 'css', scss: 'scss', less: 'less', html: 'html', htm: 'html', md: 'markdown', markdown: 'markdown', yml: 'yaml', yaml: 'yaml' };
export const CONFIG_FILES = ['.prettierrc', '.prettierrc.json', '.prettierrc.yaml', '.prettierrc.yml'];

/** Turns a glob or gitignore pattern into a test for a path relative to its folder. */
export function matcher(pattern: string, ignoreStyle = false): (path: string) => boolean {
  const anchored = pattern.replace(/\/$/, '').includes('/');
  const body = pattern.replace(/^\.?\//, '').replace(/\/$/, '');
  let re = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (body.startsWith('**/', i)) { re += '(?:.*/)?'; i += 2; }
    else if (body.startsWith('**', i)) { re += '.*'; i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') { const end = body.indexOf('}', i); if (end < 0) re += '\\{'; else { re += `(?:${body.slice(i + 1, end).split(',').map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|')})`; i = end; } }
    else re += c.replace(/[.+^$()|[\]\\}]/g, '\\$&');
  }
  const test = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}${ignoreStyle ? '(?:/.*)?' : ''}$`);
  return (path) => test.test(path);
}

export function ignored(path: string, rules: string): boolean {
  let hit = false;
  for (const line of rules.split(/\r?\n/)) {
    const rule = line.trim();
    if (!rule || rule.startsWith('#')) continue;
    if (matcher(rule.replace(/^!/, ''), true)(path)) hit = !rule.startsWith('!');
  }
  return hit;
}

/** Merges a config file over the defaults, with `overrides` for this file. */
export function applyConfig(defaults: PrettierOptions, text: string, path: string): Record<string, unknown> {
  const config = (parse(text) ?? {}) as Record<string, any>;
  if (typeof config !== 'object') return { ...defaults };
  const { overrides, plugins: _plugins, $schema: _schema, parser: _parser, ...own } = config;
  const out: Record<string, unknown> = { ...defaults, ...own };
  for (const o of Array.isArray(overrides) ? overrides : []) {
    const list = (x: unknown) => [x ?? []].flat() as string[];
    if (list(o.files).some((f) => matcher(f)(path)) && !list(o.excludeFiles).some((f) => matcher(f)(path))) Object.assign(out, o.options);
  }
  delete out.plugins;
  return out;
}

/** Looks for a config from the file's folder up to the project root. `read` returns null for missing files. */
export async function optionsFor(file: string, root: string, defaults: PrettierOptions, read: (path: string) => Promise<string | null>): Promise<Record<string, unknown> | null> {
  const relative = (dir: string) => file.slice(dir.length + 1).replace(/\\/g, '/');
  const rules = await read(`${root}\\.prettierignore`);
  if (rules && ignored(relative(root), rules)) return null;
  for (let dir = file.replace(/\\[^\\]*$/, ''); dir.length >= root.length; dir = dir.replace(/\\[^\\]*$/, '')) {
    for (const name of CONFIG_FILES) { const text = await read(`${dir}\\${name}`); if (text !== null) return applyConfig(defaults, text, relative(dir)); }
    const pkg = await read(`${dir}\\package.json`);
    if (pkg) { try { const own = JSON.parse(pkg).prettier; if (own && typeof own === 'object') return applyConfig(defaults, JSON.stringify(own), relative(dir)); } catch { /* Not valid JSON yet. */ } }
    if (dir === root) break;
  }
  return { ...defaults };
}
