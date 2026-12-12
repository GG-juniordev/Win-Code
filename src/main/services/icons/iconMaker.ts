// The icon maker for one window: the image chosen for the icon, the editor's settings, kept with the project so the
// editor opens as it was left, and writing the icons into the project or a folder.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { DEFAULT_ICON, hexColor, type IconSource, type IconSpec, type IconTarget, type IconTargetId } from '@shared/icons';
import type { Project } from '@shared/types';
import { cut, layer, loadSource, sized, type LoadedSource } from './render';
import { folderPlans, projectPlans, type PngRecipe, type TargetPlan } from './targets';

export interface IconState { spec: IconSpec; source: IconSource | null; targets: IconTarget[] }

/** Settings from a file or the renderer, with anything out of range brought back in. */
export function cleanSpec(s: Partial<IconSpec> | undefined): IconSpec {
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const color = (v: unknown, d: string) => (typeof v === 'string' && hexColor(v)) || d;
  const b = (s?.background ?? DEFAULT_ICON.background) as Record<string, unknown>;
  const background: IconSpec['background'] = b.kind === 'solid'
    ? { kind: 'solid', color: color(b.color, '#4c8bf5') }
    : b.kind === 'radial'
      ? { kind: 'radial', from: color(b.from, '#4c8bf5'), to: color(b.to, '#7b5cf5') }
      : { kind: 'linear', from: color(b.from, '#4c8bf5'), to: color(b.to, '#7b5cf5'), angle: num(b.angle, -360, 360, 160) };
  return { background, scale: num(s?.scale, 0.05, 2, DEFAULT_ICON.scale), x: num(s?.x, -1, 1, 0), y: num(s?.y, -1, 1, 0) };
}

export class IconMaker {
  private source: LoadedSource | null = null;
  /** The project the source and settings belong to. */
  private root: string | null = null;
  private spec: IconSpec = DEFAULT_ICON;

  constructor(private project: () => Project | null) {}

  private folder(root: string) { return join(root, '.wincode', 'icon'); }

  /** Loads what the editor was left with for the open project, once. */
  private async restore(p: Project) {
    if (this.root === p.root) return;
    this.root = p.root;
    this.source = null;
    this.spec = DEFAULT_ICON;
    const dir = this.folder(p.root);
    try { this.spec = cleanSpec(JSON.parse(await readFile(join(dir, 'spec.json'), 'utf8'))); } catch { /* None yet. */ }
    const file = (await readdir(dir).catch(() => [] as string[])).find((f) => f.startsWith('source.'));
    if (file) {
      const name = await readFile(join(dir, 'name.txt'), 'utf8').catch(() => file);
      this.source = await loadSource(await readFile(join(dir, file)), name.trim()).catch(() => null);
    }
  }

  private async save(p: Project, spec: IconSpec) {
    const dir = this.folder(p.root);
    await mkdir(dir, { recursive: true });
    const ignore = join(p.root, '.wincode', '.gitignore');
    if (!existsSync(ignore)) await writeFile(ignore, '*\n');
    await writeFile(join(dir, 'spec.json'), `${JSON.stringify(spec, null, 2)}\n`);
    if (!this.source) return;
    for (const f of await readdir(dir)) if (f.startsWith('source.')) await rm(join(dir, f), { force: true });
    await writeFile(join(dir, `source.${this.source.info.format === 'jpeg' ? 'jpg' : this.source.info.format}`), this.source.data);
    await writeFile(join(dir, 'name.txt'), this.source.info.name);
  }

  private open(): Project {
    const p = this.project();
    if (!p) throw new Error('Open a project first.');
    return p;
  }

  private async plans(p: Project, spec: IconSpec) { return projectPlans(p, spec, Boolean(this.source?.info.transparent)); }

  async state(): Promise<IconState> {
    const p = this.open();
    await this.restore(p);
    return { spec: this.spec, source: this.source?.info ?? null, targets: (await this.plans(p, this.spec)).map((t) => t.target) };
  }

  /** Uses an image for the icon: a file, or bytes dropped on the editor. */
  async import(data: Buffer, name: string): Promise<IconSource> {
    await this.restore(this.open());
    this.source = await loadSource(data, basename(name));
    return this.source.info;
  }

  async importFile(path: string): Promise<IconSource> { return this.import(await readFile(path), basename(path)); }

  /** The files writing `spec` would touch, by target. */
  async targets(spec: Partial<IconSpec>): Promise<IconTarget[]> {
    const p = this.open();
    await this.restore(p);
    return (await this.plans(p, cleanSpec(spec))).map((t) => t.target);
  }

  /** Writes the icons into the project's targets named in `ids`. */
  async export(spec: Partial<IconSpec>, ids: IconTargetId[]) {
    const p = this.open();
    await this.restore(p);
    if (!this.source) throw new Error('Choose an image for the icon first.');
    const clean = cleanSpec(spec);
    const plans = (await this.plans(p, clean)).filter((t) => ids.includes(t.target.id));
    if (!plans.length) throw new Error('This project has no iOS, Android or Expo app to put an icon in.');
    const result = await this.write(p.root, plans, clean);
    this.spec = clean;
    await this.save(p, clean);
    return result;
  }

  /** Writes every icon into `folder`, for projects WinCode cannot place them in. */
  async exportTo(folder: string, spec: Partial<IconSpec>) {
    if (!this.source) throw new Error('Choose an image for the icon first.');
    const clean = cleanSpec(spec);
    return this.write(folder, await folderPlans(folder, clean, this.source.info.transparent), clean);
  }

  private async write(root: string, plans: TargetPlan[], spec: IconSpec) {
    const top = resolve(root);
    const place = (rel: string) => {
      const full = resolve(top, rel);
      const r = relative(top, full);
      if (!r || r.startsWith('..') || isAbsolute(r)) throw new Error(`${rel} is outside the project.`);
      return full;
    };
    // Each layer is drawn once at full size; every size and shape is made from it.
    const masters = new Map<string, Promise<Buffer>>();
    const master = (r: PngRecipe) => {
      const key = `${r.canvas}:${r.layer}:${r.shape ?? ''}:${r.inset ?? 0}`;
      let m = masters.get(key);
      if (!m) {
        m = layer(this.source, spec, r.canvas, r.layer).then((b) => (r.shape ? cut(b, r.shape, r.inset) : b));
        masters.set(key, m);
      }
      return m;
    };
    let written = 0, removed = 0;
    for (const plan of plans) {
      for (const r of plan.recipes) {
        const file = place(r.path);
        if ('remove' in r) { await rm(file, { force: true }); removed++; continue; }
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, 'text' in r ? r.text : await sized(await master(r), r.px, r.opaque));
        written++;
      }
    }
    return { written, removed, notes: plans.flatMap((p) => p.target.notes) };
  }
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'svg', 'webp'];
export const isImage = (path: string) => IMAGE_EXTENSIONS.includes(extname(path).slice(1).toLowerCase());
