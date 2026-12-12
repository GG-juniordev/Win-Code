// The icon maker for one window: the image chosen for the icon, the editor's settings, kept with the project so the
// editor opens as it was left, and writing the icons into the project or a folder.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { DEFAULT_ICON, hexColor, type ComposedArt, type ComposerState, type IconSource, type IconSpec, type IconTarget, type IconTargetId } from '@shared/icons';
import type { Project } from '@shared/types';
import { composedLayer, cut, layer, loadComposed, loadSource, sized, type Canvas, type Layer, type LoadedSource } from './render';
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
    const result = await this.write(p.root, plans, (c, l) => layer(this.source, clean, c, l));
    this.spec = clean;
    await this.save(p, clean);
    return result;
  }

  /** Writes every icon into `folder`, for projects WinCode cannot place them in. */
  async exportTo(folder: string, spec: Partial<IconSpec>) {
    if (!this.source) throw new Error('Choose an image for the icon first.');
    const clean = cleanSpec(spec);
    const source = this.source;
    return this.write(folder, await folderPlans(folder, clean, source.info.transparent), (c, l) => layer(source, clean, c, l));
  }

  // MARK: The Icon Composer

  private composerFile(root: string) { return join(this.folder(root), 'AppIcon.icon.zip'); }

  /** Where composed icons go: a background that is a picture, and a monochrome layer from the artwork's outline. */
  private composedSpec(color = '#000000'): IconSpec {
    const c = hexColor(color) ?? '#000000';
    return { ...DEFAULT_ICON, background: { kind: 'linear', from: c, to: c, angle: 180 } };
  }

  /** The open project's Icon Composer document and the places its icon would go. */
  async composer(): Promise<ComposerState> {
    const p = this.project();
    if (!p) return { project: null, document: null, targets: [] };
    const document = await readFile(this.composerFile(p.root)).catch(() => null);
    return { project: p.root, document: document && new Uint8Array(document), targets: (await projectPlans(p, this.composedSpec(), true)).map((t) => t.target) };
  }

  /** Keeps the Icon Composer's document with the project, so it opens as it was left. */
  async saveComposer(root: string, data: Uint8Array) {
    const p = this.open();
    // A save that arrives after another project was opened belongs to the one before: it is dropped.
    if (resolve(root) !== resolve(p.root)) return;
    if (data.length > 200 * 1024 * 1024) throw new Error('This icon document is too large to keep.');
    await mkdir(this.folder(p.root), { recursive: true });
    const ignore = join(p.root, '.wincode', '.gitignore');
    if (!existsSync(ignore)) await writeFile(ignore, '*\n');
    await writeFile(this.composerFile(p.root), data);
  }

  /** Writes a composed icon into the project's targets named in `ids`. */
  async exportComposed(art: ComposedArt, ids: IconTargetId[]) {
    const p = this.open();
    const layers = await loadComposed(art);
    const plans = (await projectPlans(p, this.composedSpec(art.color), true)).filter((t) => ids.includes(t.target.id));
    if (!plans.length) throw new Error('This project has no iOS, Android or Expo app to put an icon in.');
    return this.write(p.root, plans, (c, l) => composedLayer(layers, c, l));
  }

  /** Writes every size of a composed icon into `folder`. */
  async exportComposedTo(folder: string, art: ComposedArt) {
    const layers = await loadComposed(art);
    return this.write(folder, await folderPlans(folder, this.composedSpec(art.color), true), (c, l) => composedLayer(layers, c, l));
  }

  private async write(root: string, plans: TargetPlan[], draw: (canvas: Canvas, layer: Layer) => Promise<Buffer>) {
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
        m = draw(r.canvas, r.layer).then((b) => (r.shape ? cut(b, r.shape, r.inset) : b));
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
