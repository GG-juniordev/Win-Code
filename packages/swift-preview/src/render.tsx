// Turns evaluated SwiftUI nodes into HTML. Each view becomes a Box that reports which axes
// it expands along, so parents can reproduce SwiftUI's layout with flexbox and grid.
import { STOREKIT } from './storekit';
import { cloneElement, Fragment, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { describe, iterate, makeRect, phaseValues } from './builtins';
import { Drawing, makeContext } from './canvas';
import { CanvasView } from './CanvasView';
import { Bump, Enter, Exit, Masked, phaseOf, Zoom, Placed, type Frame, type Place } from './effects';
import { playback, Video } from './media';
import { Calendar, ColorWell, DatePills, DateWheels, Segments, Slider, Wheel, Wheels } from './controls';
import { GlassGroup, readGlass, Surface } from './glass';
import type { Interp } from './interp';
import { Clipped, ContextMenu, Field, TabArea, Fits, Gestures, GlassTabBar, LARGE_SHEET, Lifecycle, Measured, Phases, PickerMenu, Popup, Prefer, Pressable, Sheet, SwipeRow, Switch, tapped, Ticker, Watch, type DragInfo, type PreferenceSink } from './parts';
import { alignment, angle, color, design, edges, fill, font, isMaterial, named, nameOf, positional, side, sizeOf, systemColor, textStyle, transition, unitPoint, weight, type Align, type FontSpec, type StyleContext } from './style';
import { glyph, Symbol } from './symbols';
import { Binding, Closure, copy, DateVal, Dbl, eq, hash, Implicit, InOut, isNum, KeyPath, native, Node, num, Obj, PathVal, SetVal, Struct, TypeVal, UrlVal, type CallArg, type Env } from './values';

export interface Box {
  h: boolean;
  v: boolean;
  /** An image scaled to fit: as tall as its width allows, and shrinking only when space runs out. */
  fit?: boolean;
  el: (style: CSSProperties, key?: string) => ReactElement;
}
interface Item { node: Node; path: string }
/** A view that has left, kept while it plays its exit. */
interface Ghost { path: string; node: Node; index: number; until: number; ms: number; to: Frame | null }
/** Puts leaving views back where they were among the others. */
function withGhosts(els: ReactElement[], ghosts: { index: number; el: ReactElement }[]): ReactElement[] {
  const out = [...els];
  for (const g of [...ghosts].sort((a, b) => a.index - b.index)) out.splice(Math.min(g.index, out.length), 0, g.el);
  return out;
}
interface Nav {
  title?: string;
  inline?: boolean;
  hidden?: boolean;
  hideBack?: boolean;
  /** Contains a grouped list, which tints the whole page. */
  grouped?: boolean;
  /** `gap` separates glass groups; `own` items bring their own button style. */
  toolbar: { place: string; box: Box; gap: boolean; own: boolean }[];
  /** A scroll view shows the large title, so it scrolls with the content (iOS 26). */
  scroll?: boolean;
  search?: { text: Binding; prompt: string };
  /** The search field moved to the tab bar. */
  bottom?: boolean;
  destinations: { type: string; build: any }[];
  links: Map<string, (ctx: Ctx, path: string) => Box>;
  push: (link: string, value?: any) => void;
}
interface Ctx extends StyleContext {
  env: Env;
  font: FontSpec;
  /** Weight, design and slant set outside a `.font`, which still apply to it. */
  fontOver: Partial<FontSpec>;
  safe: { top: number; bottom: number };
  scale: number;
  disabled: boolean;
  align?: Align;
  lines?: number;
  text: CSSProperties;
  axis?: 'h' | 'v';
  /** A stack whose items are scroll targets, collecting their ids for scrollPosition. */
  snap?: any[];
  /** Set by a tab bar with a search tab, to take the search field to the bottom (iOS 26). */
  takeSearch?: (search: NonNullable<Nav['search']>) => void;
  /** Inside a scroll view along this axis, where SwiftUI offers views their ideal size instead of a share of the space. */
  free?: 'h' | 'v';
  /** Still filling the whole screen, so backgrounds extend under the safe area. */
  edge: boolean;
  inList?: boolean;
  /** A button here is a menu item. */
  menu?: boolean;
  /** A scroll view that ignores the safe area at these edges, so its content starts at the edge of the screen. */
  bleed?: { t: boolean; b: boolean };
  /** Height below a bar added with .safeAreaInset, which its background also covers. */
  dock?: number;
  nav?: Nav;
  /** Inside a tab bar, a toolbar, a glass container or a sheet. */
  tabbed?: boolean;
  bar?: boolean;
  merge?: boolean;
  /** Accessibility label waiting for the control it describes. */
  a11y?: { label: string; used: boolean };
  sheet?: { detent: string; detents: string[]; handle: boolean };
  styles: Record<string, any>;
  /** Listeners for each preference key, set with .onPreferenceChange. */
  prefs?: Record<string, PreferenceSink[]>;
  submit?: any;
  focus?: { get: () => boolean; set: (on: boolean) => void };
  imageScale: number;
}
interface Screen { overlays: ReactElement[] }

export interface RenderOptions {
  dark: boolean;
  scale: number;
  safe: { top: number; bottom: number };
  selectable: boolean;
  ios: number;
  rtl?: boolean;
  assets: { colors: StyleContext['assetColors']; images: Record<string, string> };
}

const SHAPES = new Set(['Rectangle', 'Circle', 'Ellipse', 'Capsule', 'RoundedRectangle', 'UnevenRoundedRectangle', 'Path']);
const DISTRIBUTE = new Set(['.padding', '.frame', '.font', '.foregroundStyle', '.foregroundColor', '.opacity', '.background', '.tag', '.listRowBackground', '.listRowSeparator', '.listRowInsets', '.transition', '.bold', '.lineLimit', '.disabled', '.onDelete', '.onMove', '.swipeActions', '.id', '.animation']);
const IGNORED = new Set([
  '.contentShape', '.accessibilityElement', '.submitLabel', '.autocorrectionDisabled',
  '.textInputAutocapitalization', '.onDelete', '.onMove', '.listRowBackground', '.listRowSeparator', '.listRowInsets', '.tag', '.tabItem', '.badge', '.matchedGeometryEffect', '.sensoryFeedback', '.swipeActions', '.backgroundExtensionEffect',
  '.scrollContentBackground', '.scrollIndicators', '.textSelection', '.allowsHitTesting', '.symbolRenderingMode', '.previewLayout', '.previewDisplayName', '.toolbarBackground', '.refreshable', '.renderingMode', '.navigationBarTitle', '.textContentType', '.interactiveDismissDisabled', '.glassEffectID', '.glassEffectTransition', '.drawingGroup', '.compositingGroup', '.layoutPriority', '.storeButton', '.subscriptionStoreControlStyle', '.subscriptionStoreButtonLabel', '.subscriptionStorePickerItemBackground', '.subscriptionStorePolicyDestination', '.productDescription',
]);
/** Views an accessibility label passes into; anything else gets a labelled wrapper. */
const LABELLED = new Set(['Button', 'NavigationLink', 'Link', 'Toggle', 'Slider', 'Menu', '_User', 'Group', '_Box']);
const flexAlign: Record<Align, string> = { start: 'flex-start', center: 'center', end: 'flex-end' };

export class Renderer {
  unsupported = new Set<string>();
  private screen: Screen = { overlays: [] };
  /** UI-only state such as navigation stacks and unbound tab selections. */
  private local = new Map<string, any>();
  private opts!: RenderOptions;

  constructor(readonly interp: Interp, readonly event: (text: string) => void) {}

  resetLocal() { this.local.clear(); }
  /** Scheme requested with .preferredColorScheme, which applies to the whole screen. */
  private preferred: boolean | null = null;
  dark = false;

  render(nodes: Node[], opts: RenderOptions, path: string): ReactNode {
    this.preferred = null;
    this.dark = opts.dark;
    const out = this.draw(nodes, opts, path);
    if (this.preferred === null || this.preferred === opts.dark) return out;
    this.dark = this.preferred;
    return this.draw(nodes, { ...opts, dark: this.preferred }, path);
  }
  private draw(nodes: Node[], opts: RenderOptions, path: string): ReactNode {
    this.opts = opts;
    this.unsupported.clear();
    this.screen = { overlays: [] };
    const ctx: Ctx = {
      dark: opts.dark, tint: systemColor('blue', opts.dark), assetColors: opts.assets.colors, color: systemColor('primary', opts.dark), scale: opts.scale, font: textStyle('body', opts.scale), fontOver: {}, safe: opts.safe,
      env: { values: { colorScheme: new Implicit(opts.dark ? 'dark' : 'light'), horizontalSizeClass: new Implicit('compact'), verticalSizeClass: new Implicit('regular'), isEnabled: true, scenePhase: new Implicit('active'), dynamicTypeSize: new Implicit('large'), layoutDirection: new Implicit(opts.rtl ? 'rightToLeft' : 'leftToRight'), locale: new Struct('_Locale', { identifier: this.interp.locale }), productViewStyle: 'automatic', _purchaseStart: native(() => {}), _purchaseDone: null, purchase: native((p: any) => this.interp.callMethod(p, 'purchase', [])), requestReview: native(() => this.event('Review requested')), openURL: native((u: UrlVal) => this.open(u)), dismiss: native(() => {}) }, objects: {} },
      disabled: false, text: {}, edge: true, styles: {}, imageScale: 1,
    };
    const box = this.group(nodes, ctx, path);
    const { top, bottom } = opts.safe;
    const body = (
      <div style={{ position: 'absolute', inset: 0, paddingTop: top, paddingBottom: bottom, display: 'grid', gridTemplate: 'minmax(0,1fr)/minmax(0,1fr)', color: ctx.color, ...fontCss(ctx.font) }}>
        {box.el(place(box, 'center', 'center'), 'root')}
      </div>
    );
    return <>{body}{this.screen.overlays}</>;
  }

  private open(u: UrlVal) { this.event(`Open URL ${u.s}`); }
  private act(fn: any, args: any[] = [], label?: string) {
    if (label) this.event(label);
    return this.interp.run(() => this.interp.call(fn, args.map((v) => ({ v }))));
  }
  private get ios26() { return this.opts.ios >= 26; }
  /** Reports an API that is newer than the iOS version being previewed. */
  private has(name: string, ios: number): boolean {
    if (this.opts.ios < ios) this.unsupported.add(`${name} requires iOS ${ios}`);
    return this.opts.ios >= ios;
  }
  private get changed() { return this.interp.host.changed; }

  // MARK: Tree flattening

  /** Expands groups, conditionals and ForEach into a flat list with stable paths. */
  private flat(nodes: Node[], path: string): Item[] {
    return nodes.flatMap((n, i): Item[] => {
      const p = `${path}/${n.key ?? i}`;
      if (n.kind === 'EmptyView') return [];
      if (n.kind === 'Group') return this.flat(this.content(n), p);
      if (n.kind === 'ForEach') return this.forEach(n, p);
      if (DISTRIBUTE.has(n.kind)) {
        let base = n.child;
        while (base && DISTRIBUTE.has(base.kind)) base = base.child;
        if (base && (base.kind === 'ForEach' || base.kind === 'Group')) {
          return this.flat([n.child!], p).map((it) => ({ path: it.path, node: new Node(n.kind, n.args, it.node, n.span, n.file) }));
        }
      }
      return [{ node: n, path: p }];
    });
  }
  private content(n: Node, label = 'content'): Node[] {
    const c = named(n.args, label) ?? (label === 'content' ? n.args.filter((a) => a.label === '{}').at(-1)?.v : undefined);
    if (c instanceof Closure) return this.interp.build(c);
    return c !== undefined ? this.interp.toNodes(c) : n.kind === 'Group' ? n.args.map((a) => a.v as Node) : [];
  }
  private forEach(n: Node, path: string): Item[] {
    const data = positional(n.args)[0];
    const build = named(n.args, 'content') ?? named(n.args, '{}') ?? named(n.args, 'rowContent');
    const id = named(n.args, 'id');
    // Repeated ids, such as two equal notes or an `id` still being typed, would leave ghost views behind.
    const seen = new Map<string, number>();
    return iterate(this.interp, data).flatMap((v, i) => {
      const raw = v instanceof Binding ? v.get() : v;
      const key = id instanceof KeyPath ? id.path.filter((x) => x !== 'self').reduce((x, p) => this.interp.getMember(x, p), raw) : raw !== null && typeof raw === 'object' && !(raw instanceof Dbl) ? this.interp.getMember(raw, 'id', true) ?? raw : raw;
      const name = hash(key);
      const copies = seen.get(name) ?? 0;
      seen.set(name, copies + 1);
      return this.flat(this.interp.build(build, [v]), `${path}[${name}${copies ? `#${copies}` : ''}]`).map((it) => ({ ...it, node: withId(withIndex(it.node, i), key) }));
    });
  }

  private group(nodes: Node[], ctx: Ctx, path: string): Box {
    const items = this.flat(nodes, path);
    const { entering, ghosts } = this.presence(path, items);
    if (ghosts.length) {
      // Views on their way out sit in the same place as what replaced them, as in a ZStack.
      const now = items.length === 1 ? this.view(items[0].node, ctx, items[0].path) : items.length ? this.stack('v', items, ctx, 'center', 8) : null;
      const old = ghosts.map((g) => ({ g, b: this.view(g.node, ctx, g.path) }));
      return { h: Boolean(now?.h) || old.some((x) => x.b.h), v: Boolean(now?.v) || old.some((x) => x.b.v), el: (st, key) => (
        <div key={key} style={{ ...cellGrid, ...st }}>
          {now?.el({ gridArea: '1/1', ...place(now, 'center', 'center') }, items[0]?.path)}
          {old.map((x) => <Exit key={x.g.path} style={{ ...cellGrid, gridArea: '1/1', ...place(x.b, 'center', 'center') }} to={x.g.to} ms={x.g.ms}>{x.b.el(place(x.b, 'center', 'center'))}</Exit>)}
        </div>
      ) };
    }
    if (items.length === 1) return this.entering(this.view(items[0].node, ctx, items[0].path), items[0], entering);
    return this.stack('v', items, ctx, 'center', 8, path);
  }
  /** A view that appeared during an animated change fades in, unless it brings its own transition. */
  private entering(b: Box, it: Item, entering: Set<string>): Box {
    if (!entering.has(it.path) || chainHas(it.node, '.transition')) return b;
    return { ...b, el: (st, key) => <Enter key={key ?? it.path} style={{ ...cellGrid, ...st }} from={{ opacity: 0 }}>{b.el(place(b, 'center', 'center'))}</Enter> };
  }
  /**
   * Compares a container's views with the last time it was drawn. During an animated change, views that left are
   * kept for the length of the animation, so they can leave with their transition.
   */
  private presence(path: string, items: Item[]): { entering: Set<string>; ghosts: Ghost[] } {
    const key = `${path}#presence`;
    const was = this.local.get(key) as { order: string[]; nodes: Map<string, Node>; ghosts: Ghost[] } | undefined;
    const root = typeof document === 'undefined' ? null : document.documentElement;
    const timing = root?.classList.contains('animating') ? getComputedStyle(root).getPropertyValue('--t').trim() : '';
    const ms = (parseFloat(timing) || 0.35) * 1000;
    const now = Date.now();
    const here = new Set(items.map((i) => i.path));
    const ghosts = (was?.ghosts ?? []).filter((g) => g.until > now && !here.has(g.path));
    const entering = new Set<string>();
    if (was && timing) {
      for (const it of items) if (!was.nodes.has(it.path)) entering.add(it.path);
      was.order.forEach((p, index) => {
        if (here.has(p) || ghosts.some((g) => g.path === p)) return;
        const node = was.nodes.get(p)!;
        let t: Node | undefined = node;
        while (t && t.kind !== '.transition') t = t.child;
        ghosts.push({ path: p, node, index, until: now + ms, ms, to: t ? this.transitionFrame(t.args[0]?.v, true) : { opacity: 0 } });
        setTimeout(() => this.changed(), ms + 60);
      });
    }
    if (items.length || was) this.local.set(key, { order: items.map((i) => i.path), nodes: new Map(items.map((i) => [i.path, i.node])), ghosts });
    return { entering, ghosts };
  }
  private closure(fn: any, ctx: Ctx, path: string, args: any[] = []): Box { return this.group(this.interp.build(fn, args), ctx, path); }

  // MARK: Layout primitives

  private stack(axis: 'h' | 'v', items: Item[], ctx: Ctx, align: Align | 'baseline', gap: number, path?: string): Box {
    const live = path ? this.presence(path, items) : null;
    const inner: Ctx = { ...ctx, axis, edge: false, inList: false, dock: undefined, snap: undefined };
    const first = ctx.snap?.length ?? 0;
    if (ctx.snap) for (const it of items) ctx.snap.push(ids.get(it.node) ?? null);
    const boxes = items.map((it) => ({ it, b: live ? this.entering(this.view(it.node, inner, it.path), it, live.entering) : this.view(it.node, inner, it.path) }));
    const old = (live?.ghosts ?? []).map((g) => ({ g, b: this.view(g.node, inner, g.path) }));
    const main = axis === 'v' ? 'v' : 'h';
    const cross = axis === 'v' ? 'h' : 'v';
    // SwiftUI gives short text its full width before longer neighbours wrap, and never splits a normal word.
    const firm = (n: Node): CSSProperties => {
      let t: Node | undefined = n;
      while (t?.kind.startsWith('.')) t = t.child;
      if (axis === 'v' || t?.kind !== 'Text') return {};
      const text = plainText(this.interp, t);
      return text.length <= 10 ? { flexShrink: 0 } : Math.max(...text.split(/\s+/).map((w) => w.length)) <= 18 ? { minWidth: 'min-content' } : {};
    };
    // Along a scroll view, flexible views take their ideal size, as SwiftUI offers them unlimited space there.
    const unbounded = ctx.free === axis;
    const cell = (b: Box): CSSProperties => (b.fit && axis === 'v' ? { flex: '0 1 auto', alignSelf: 'stretch', minWidth: 0, minHeight: 0, maxWidth: '100%' } : {
      flex: b[main] ? (unbounded ? '1 0 auto' : '1 1 0') : axis === 'h' ? '0 1 auto' : '0 0 auto', alignSelf: b[cross] ? 'stretch' : undefined, minWidth: 0, minHeight: b.v && !(unbounded && axis === 'v') ? 0 : undefined, maxWidth: '100%',
    });
    return {
      h: boxes.some((x) => x.b.h && !isSpacer(x.it.node, axis, 'h')), v: boxes.some((x) => x.b.v && !isSpacer(x.it.node, axis, 'v')),
      el: (style, key) => (
        <div key={key} style={{ display: 'flex', flexDirection: axis === 'v' ? 'column' : 'row', alignItems: align === 'baseline' ? 'baseline' : flexAlign[align], justifyContent: 'center', gap, ...style }}>
          {withGhosts(boxes.map((x, k) => {
            const css = x.b.h ? cell(x.b) : { ...cell(x.b), ...firm(x.it.node) };
            // Scroll targets get a plain box of their own, which snapping and scrollPosition can find.
            return ctx.snap ? <div key={x.it.path} data-target={first + k} style={{ ...cellGrid, ...css, scrollSnapAlign: 'start' }}>{x.b.el(place(x.b, 'center', 'center'))}</div> : x.b.el(css, x.it.path);
          }), old.map((x) => ({ index: x.g.index, el: <Exit key={x.g.path} style={{ ...cellGrid, ...cell(x.b) }} to={x.g.to} ms={x.g.ms} collapse={axis}>{x.b.el(place(x.b, 'center', 'center'))}</Exit> })))}
        </div>
      ),
    };
  }

  private wrap(b: Box, css: CSSProperties, over: Partial<Pick<Box, 'h' | 'v'>> = {}, at: [Align, Align] = ['center', 'center'], extra?: ReactNode, cls?: string): Box {
    return {
      h: over.h ?? b.h, v: over.v ?? b.v, fit: b.fit,
      el: (style, key) => <div key={key} className={cls} style={{ ...cellGrid, ...style, ...css }}>{b.el(place(b, ...at), 'c')}{extra}</div>,
    };
  }

  // MARK: Liquid Glass

  private lg(ctx: Ctx, more = '') { return `lg${ctx.dark ? ' lg-dark' : ''}${more}`; }
  private glass(b: Box, ctx: Ctx, o: { shape?: any; tint?: string; clear?: boolean; interactive?: boolean }, css: CSSProperties = {}): Box {
    return this.wrap(b, css, {}, ['center', 'center'], <Surface key="glass" shape={o.shape} tint={o.tint} clear={o.clear} merge={ctx.merge} />, this.lg(ctx, o.interactive && !ctx.disabled ? ' lg-interactive' : ''));
  }
  /** Lets a full-screen scroll view run under the bars and, inside a navigation stack, carry its large title. */
  private scrollHost(ctx: Ctx) {
    if (!ctx.edge) return null;
    const nav = ctx.nav && !ctx.nav.scroll ? ctx.nav : undefined;
    if (nav) nav.scroll = true;
    return {
      css: (): CSSProperties => ({ position: 'relative', marginTop: -ctx.safe.top, paddingTop: ctx.bleed?.t ? 0 : ctx.safe.top, marginBottom: -ctx.safe.bottom, paddingBottom: ctx.bleed?.b ? 0 : ctx.tabbed && this.ios26 ? Math.max(88, ctx.safe.bottom + 5) : ctx.safe.bottom }),
      head: () => nav && !nav.hidden && <>{!nav.inline && nav.title && <h1 className="sw-title" style={{ fontSize: 34 * ctx.scale, alignSelf: 'stretch', color: systemColor('primary', ctx.dark), ...(ctx.bleed?.t ? { position: 'absolute', top: ctx.safe.top, left: 0, right: 0, zIndex: 1, pointerEvents: 'none' } : {}) }}>{nav.title}</h1>}{nav.search && !nav.bottom && (ctx.tabbed || !this.ios26) && this.search(nav, ctx)}</>,
      onScroll: nav && ((e: { currentTarget: HTMLElement }) => { e.currentTarget.closest('.lg-nav')?.toggleAttribute('data-scrolled', e.currentTarget.scrollTop > (nav.inline || !nav.title ? 4 : 34)); }),
    };
  }
  private leaf(h: boolean, v: boolean, f: (style: CSSProperties) => ReactElement): Box {
    return { h, v, el: (style, key) => cloneElement(f(style), { key }) };
  }

  // MARK: Views

  view(n: Node, ctx: Ctx, path: string): Box {
    if (ctx.a11y && !n.kind.startsWith('.') && !LABELLED.has(n.kind)) ctx = { ...ctx, a11y: undefined };
    const b = n.kind.startsWith('.') ? this.modifier(n, ctx, path) : this.make(n, ctx, path);
    if (!this.opts.selectable || !n.span || !n.file || n.file === STOREKIT) return b;
    return { ...b, el: (style, key) => {
      const e = b.el(style, key);
      const mark = { 'data-file': n.file, 'data-s': n.span!.s, 'data-z': n.span!.z, 'data-kind': n.kind };
      return typeof e.type === 'string' ? cloneElement(e as ReactElement<any>, mark) : <div key={key} style={{ ...cellGrid, ...style }} {...mark}>{b.el(place(b, 'center', 'center'), 'c')}</div>;
    } };
  }

  private make(n: Node, ctx: Ctx, path: string): Box {
    const a = n.args;
    const [p0] = positional(a);
    const title = () => (typeof p0 === 'string' ? p0 : '');
    const bind = (l: string) => named(a, l) as Binding;
    switch (n.kind) {
      case '_User': {
        const s = copy(a[0].v) as Struct;
        this.interp.attach(s, path, ctx.env);
        if (this.interp.findMethod([s.t], 'path', null)) return this.shape(n, ctx);
        return this.group(this.interp.toNodes(this.interp.getMember(s, 'body')), ctx, `${path}:${s.t}`);
      }
      case '_Box': return a[0].v(ctx, path);
      case 'Group': case 'ForEach': case 'WindowGroup': return this.group(n.kind === 'WindowGroup' ? this.content(n) : [n], ctx, path);
      case 'EmptyView': return this.leaf(false, false, () => <i style={{ display: 'none' }} />);
      case 'AnyView': return this.view(this.interp.toNode(p0), ctx, path);
      case 'Text': case '_TextConcat': return this.leaf(false, false, (st) => <span data-text="" style={{ ...st, ...this.textCss(ctx) }}>{this.textRun(n, ctx)}</span>);
      case 'Image': return this.image(n, ctx, false);
      case 'AsyncImage': return this.asyncImage(n, ctx, path);
      case 'Label': return this.label(n, ctx, path);
      case 'Spacer': {
        const min = num(named(a, 'minLength') ?? 8);
        return this.leaf(ctx.axis !== 'v', ctx.axis !== 'h', (st) => <div style={{ ...st, minWidth: ctx.axis === 'h' ? min : 0, minHeight: ctx.axis === 'v' ? min : 0 }} />);
      }
      case 'Divider': return this.leaf(ctx.axis !== 'h', ctx.axis === 'h', (st) => <div style={{ ...st, background: systemColor('separator', ctx.dark), [ctx.axis === 'h' ? 'width' : 'height']: 0.5, flex: 'none' }} />);
      case 'VStack': case 'LazyVStack': return this.lazy(n.kind, this.stack('v', this.flat(this.content(n), path), ctx, side(named(a, 'alignment')), num(named(a, 'spacing') ?? 8), path), 'h');
      case 'HStack': case 'LazyHStack': return this.lazy(n.kind, this.stack('h', this.flat(this.content(n), path), ctx, /Baseline/.test(nameOf(named(a, 'alignment'))) ? 'baseline' : side(named(a, 'alignment')), num(named(a, 'spacing') ?? 8), path), 'v');
      case 'ZStack': {
        const items = this.flat(this.content(n), path);
        const live = this.presence(path, items);
        const zctx = { ...ctx, axis: undefined };
        const boxes = items.map((it) => ({ it, b: this.entering(this.view(it.node, zctx, it.path), it, live.entering) }));
        const old = live.ghosts.map((g) => ({ g, b: this.view(g.node, zctx, g.path) }));
        const at = alignment(named(a, 'alignment'));
        return { h: boxes.some((x) => x.b.h), v: boxes.some((x) => x.b.v), el: (style, key) => <div key={key} style={{ ...cellGrid, ...style }}>{withGhosts(boxes.map((x) => x.b.el({ gridArea: '1/1', zIndex: 0, ...place(x.b, ...at) }, x.it.path)), old.map((x) => ({ index: x.g.index, el: <Exit key={x.g.path} style={{ ...cellGrid, gridArea: '1/1', ...place(x.b, ...at) }} to={x.g.to} ms={x.g.ms}>{x.b.el(place(x.b, 'center', 'center'))}</Exit> })))}</div> };
      }
      case 'GlassEffectContainer': {
        if (!this.has('GlassEffectContainer', 26)) return this.group(this.content(n), ctx, path);
        const b = this.group(this.content(n), { ...ctx, merge: true }, path);
        const spacing = named(a, 'spacing');
        return { h: b.h, v: b.v, el: (st, key) => <GlassGroup key={key} style={{ ...cellGrid, ...st }} spacing={isNum(spacing) ? num(spacing) : 8} dark={ctx.dark}>{b.el(place(b, 'center', 'center'), 'c')}</GlassGroup> };
      }
      case 'ToolbarSpacer': return this.view(new Node('Spacer', []), ctx, path);
      case 'LazyVGrid': case 'LazyHGrid': return this.lazyGrid(n, ctx, path);
      case 'Grid': return this.grid(n, ctx, path);
      case 'ScrollView': {
        const horizontal = nameOf(Array.isArray(p0) ? p0[0] : p0) === 'horizontal';
        const host = horizontal ? null : this.scrollHost(ctx);
        const snapping = nameOf(ctx.styles.scrollTargetBehavior);
        const margins = ctx.styles.contentMargins as { edges: ReturnType<typeof edges>; length: number } | undefined;
        const position = ctx.styles.scrollPosition as Binding | undefined;
        const targets: any[] = [];
        const styles = { ...ctx.styles, scrollTargetBehavior: undefined, contentMargins: undefined, scrollPosition: undefined };
        const b = this.group(this.content(n), { ...ctx, edge: false, axis: horizontal ? 'h' : 'v', free: horizontal ? 'h' : 'v', styles, snap: snapping ? targets : undefined }, path);
        const m = margins ? { [horizontal ? 'paddingInline' : 'paddingBlock']: `${margins.edges[horizontal ? 'l' : 't'] ? margins.length : 0}px ${margins.edges[horizontal ? 'r' : 'b'] ? margins.length : 0}px`, [horizontal ? 'scrollPaddingInline' : 'scrollPaddingBlock']: `${margins.length}px` } : {};
        const settle = position && ((e: { currentTarget: HTMLElement }) => {
          const el = e.currentTarget;
          const start = el.getBoundingClientRect()[horizontal ? 'left' : 'top'] + (margins?.length ?? 0);
          const items = [...el.querySelectorAll<HTMLElement>('[data-target]')];
          const near = items.map((x) => Math.abs(x.getBoundingClientRect()[horizontal ? 'left' : 'top'] - start));
          const id = targets[Number(items[near.indexOf(Math.min(...near))]?.dataset.target)];
          if (id !== undefined && !eq(id, position.get())) this.interp.run(() => position.set(id));
        });
        return this.leaf(true, !horizontal, (st) => (
          <div className="sw-scroll" data-snap={snapping || undefined} onScroll={host?.onScroll} onScrollEnd={settle || undefined} style={{ ...st, ...m, containerType: horizontal || !ctx.free ? (horizontal ? 'inline-size' : 'size') : undefined, scrollSnapType: snapping ? `${horizontal ? 'x' : 'y'} mandatory` : undefined, overflowX: horizontal ? 'auto' : 'hidden', overflowY: horizontal ? 'hidden' : 'auto', overscrollBehavior: horizontal ? 'contain auto' : 'auto contain', display: 'flex', flexDirection: horizontal ? 'row' : 'column', alignItems: 'center', minHeight: horizontal ? undefined : 0, ...host?.css() }}>
            {host?.head()}
            {b.el({ flex: 'none', alignSelf: !horizontal && b.h ? 'stretch' : undefined, maxWidth: horizontal ? undefined : '100%' }, 'c')}
          </div>
        ));
      }
      case 'Canvas': {
        const draw = named(a, 'renderer') ?? named(a, '{}');
        return this.leaf(true, true, (st) => (
          <Measured style={{ ...st, position: 'relative', overflow: 'hidden' }} render={(w, h) => this.guard(() => {
            const out = new Drawing();
            let context = makeContext(out);
            this.interp.call(draw, [{ v: new InOut({ get: () => context, set: (x) => { context = x; } }) }, { v: new Struct('CGSize', { width: new Dbl(w), height: new Dbl(h) }) }]);
            return <CanvasView drawing={out} c={ctx} view={(x, key) => this.group(this.interp.toNodes(x), { ...ctx, edge: false, axis: undefined }, `${path}/${key}`).el({})} />;
          })} />
        ));
      }
      case 'MeshGradient': return this.leaf(true, true, (st) => <div style={{ ...st, background: fill(n, ctx) ?? 'transparent', backgroundSize: '100% 100%' }} />);
      case 'ShareLink': {
        const item = named(a, 'item');
        const text = item instanceof UrlVal ? item.s : describe(this.interp, item);
        const custom = named(a, 'label') ?? named(a, '{}');
        const label = custom ? this.closure(custom, ctx, `${path}/label`) : this.view(new Node('Label', [{ v: title() || 'Share' }, { label: 'systemImage', v: 'square.and.arrow.up' }]), ctx, path);
        if (this.local.get(`${path}#share`)) this.shareSheet(text, ctx, () => { this.local.delete(`${path}#share`); this.changed(); });
        return this.pressable(label, ctx, () => { this.event(`Share ${text}`); this.local.set(`${path}#share`, true); this.changed(); }, ctx.tint, title() || 'Share');
      }
      case 'KeyframeAnimator': return this.keyframes(a, ctx, path, (value) => this.interp.build(named(a, 'content') ?? named(a, '{}'), [value]));
      case 'VideoPlayer': {
        const p = named(a, 'player');
        const overlay = named(a, 'videoOverlay') ?? named(a, '{}');
        const over = overlay ? this.closure(overlay, { ...ctx, edge: false, axis: undefined }, `${path}/overlay`) : null;
        if (!(p instanceof Obj) || !p.f.$) return this.leaf(true, true, (st) => <div style={{ ...st, background: '#000' }} />);
        const toggle = (on: boolean) => { p.f.rate = on ? 1 : 0; this.event(on ? 'Play video' : 'Pause video'); this.changed(); };
        return this.leaf(true, true, (st) => (
          <div style={{ ...st, position: 'relative', display: 'grid', minHeight: 0 }}>
            <Video player={playback(p)} playing={num(p.f.rate) > 0} muted={Boolean(p.f.isMuted)} volume={num(p.f.volume)} controls={!ctx.disabled} style={{ gridArea: '1/1' }} onPlay={toggle} onEnded={() => { if (!playback(p).loop) { p.f.rate = 0; this.changed(); } }} />
            {over && <div style={{ ...cellGrid, gridArea: '1/1', pointerEvents: 'none' }}>{over.el({ ...place(over, 'center', 'center'), pointerEvents: 'auto' })}</div>}
          </div>
        ));
      }
      case 'TimelineView': {
        const kind = nameOf(p0);
        const s: CallArg[] = p0?.args ?? [];
        const from = named(s, 'from');
        // 30 frames a second look smooth and leave time to run the app's code.
        const every = kind === 'periodic' ? num(named(s, 'by') ?? 1) * 1000 : kind === 'everyMinute' ? 60_000 : kind === 'animation' ? num(named(s, 'minimumInterval') ?? 0) * 1000 : 1000;
        const make = (now: number) => this.closure(named(a, 'content') ?? named(a, '{}'), ctx, path, [new Struct('TimelineViewContext', { date: new DateVal(now), cadence: new Implicit('live') })]);
        const idle = make(Date.now());
        return { h: idle.h, v: idle.v, el: (st, key) => <Ticker key={key} from={from instanceof DateVal ? from.ms % 60_000 : 0} every={Math.max(33, every)} paused={Boolean(named(s, 'paused'))} render={(now) => this.redraw(() => make(now).el(st))} /> };
      }
      case 'PhaseAnimator': return this.phases(a, ctx, path, (phase) => this.interp.build(named(a, 'content') ?? named(a, '{}'), [phase]));
      case 'ViewThatFits': {
        const axes = [named(a, 'in') ?? [new Implicit('horizontal'), new Implicit('vertical')]].flat().map(nameOf);
        const boxes = this.flat(this.content(n), path).map((it) => ({ it, b: this.view(it.node, ctx, it.path) }));
        const [h, v] = [boxes.some((x) => x.b.h), boxes.some((x) => x.b.v)];
        return { h, v, el: (st, key) => <Fits key={key} style={{ ...cellGrid, ...st }} axes={{ h: axes.includes('horizontal'), v: axes.includes('vertical') }} options={boxes.map((x) => x.b.el(place(x.b, 'center', 'center'), x.it.path))} /> };
      }
      case 'GeometryReader': return this.leaf(true, true, (st) => (
        <Measured style={{ ...st, position: 'relative', overflow: 'visible' }} render={(w, h) => this.guard(() => {
          const proxy = new Struct('GeometryProxy', { size: new Struct('CGSize', { width: new Dbl(w), height: new Dbl(h) }) });
          const b = this.closure(named(a, 'content') ?? named(a, '{}'), { ...ctx, edge: false, axis: undefined }, path, [proxy]);
          return <div style={{ width: w, height: h, position: 'absolute', ...cellGrid }}>{b.el(place(b, 'start', 'start'))}</div>;
        })} />
      ));
      case 'Color': return this.leaf(true, true, (st) => <div style={{ ...st, background: color(n, ctx) ?? color(p0, ctx) }} />);
      case 'LinearGradient': case 'RadialGradient': case 'AngularGradient': return this.leaf(true, true, (st) => <div style={{ ...st, background: fill(n, ctx) }} />);
      case 'List': case 'Form': return this.list(n, ctx, path);
      case 'Section': return this.group([...this.content(n, 'header'), ...this.content(n)], ctx, path);
      case 'Button': case 'EditButton': return this.button(n, ctx, path);
      case 'NavigationLink': {
        const value = named(a, 'value');
        const dest = named(a, 'destination') ?? (title() ? named(a, '{}') : undefined) ?? (named(a, 'label') ? named(a, '{}') : undefined);
        if (value === undefined) ctx.nav?.links.set(path, (c, p) => (dest instanceof Closure ? this.closure(dest, c, p) : this.group(this.interp.toNodes(dest), c, p)));
        const label = this.labelBox(n, ctx, path, value !== undefined && !named(a, 'label') ? '{}' : 'label');
        const go = () => { this.event(`Navigate ${title()}`.trim()); ctx.nav?.push(path, value); };
        return this.pressable(ctx.inList ? this.row(label, ctx, true) : label, ctx, go, ctx.inList ? systemColor('primary', ctx.dark)! : ink(ctx), title());
      }
      case 'Link': {
        const url = named(a, 'destination');
        return this.pressable(this.labelBox(n, ctx, path), ctx, () => this.open(url), ctx.tint, title());
      }
      case 'Toggle': {
        const b = bind('isOn');
        const spoken = this.takeLabel(ctx) ?? (title() || plainText(this.interp, n));
        const label = this.labelBox(n, ctx, path);
        const on = Boolean(b.get());
        if (ctx.styles.toggleStyle instanceof Struct) {
          const config = new Struct('ToggleStyleConfiguration', { $isOn: new Binding(() => Boolean(b.get()), (x) => b.set(x)), label: new Node('_Box', [{ v: (c: Ctx, p: string) => this.labelBox(n, c, p) }]) });
          const plain = { ...ctx, styles: { ...ctx.styles, toggleStyle: undefined } };
          return this.group(this.interp.toNodes(this.interp.callMethod(this.attached(ctx.styles.toggleStyle, path, ctx), 'makeBody', [{ label: 'configuration', v: config }])), plain, `${path}:style`);
        }
        if (nameOf(ctx.styles.toggleStyle) === 'button') return this.pressable(this.wrap(label, { padding: '7px 12px', borderRadius: 8, background: on ? ctx.tint : 'transparent', color: on ? '#fff' : ctx.tint }), ctx, () => b.set(!on), ctx.tint, title());
        const toggle = (v: boolean) => { this.event(`Toggle ${title()} ${v ? 'on' : 'off'}`); this.interp.run(() => b.set(v)); };
        const sw = <Switch key="s" on={on} tint={ctx.styles.tinted ? ctx.tint : systemColor('green', ctx.dark)} disabled={ctx.disabled} onChange={toggle} label={spoken} />;
        if (ctx.styles.labelsHidden) return this.leaf(false, false, (st) => <div style={st}>{sw}</div>);
        return this.leaf(true, false, (st) => <div className="sw-labelled" style={{ ...st, opacity: ctx.disabled ? 0.5 : 1 }}>{label.el({}, 'l')}{sw}</div>);
      }
      case 'TextField': case 'SecureField': return this.textField(n, ctx, title());
      case 'TextEditor': return this.leaf(true, true, (st) => <div style={{ ...st, display: 'grid' }}><Field multiline value={String(bind('text').get() ?? '')} onChange={(v) => this.interp.run(() => bind('text').set(v))} disabled={ctx.disabled} style={{ ...this.textCss(ctx), width: '100%', height: '100%', resize: 'none', padding: 8 }} /></div>);
      case 'Slider': {
        const b = bind('value');
        const r = named(a, 'in');
        const step = named(a, 'step');
        const [lo, hi] = r ? [num(r.lo), num(r.hi)] : [0, 1];
        const at = num(b.get());
        const trailing = named(a, '{}');
        const edit = named(a, 'onEditingChanged') ?? (takesValue(trailing) ? trailing : undefined);
        const spoken = this.takeLabel(ctx) ?? ((edit !== trailing && plainText(this.interp, n)) || 'Slider');
        const end = (l: string) => { const c = named(a, l); return c ? this.closure(c, ctx, `${path}/${l}`).el({ flex: 'none' }) : null; };
        return this.leaf(true, false, (st) => (
          <div style={{ ...st, display: 'flex', alignItems: 'center', gap: 10, height: 30 }}>
            {end('minimumValueLabel')}
            <Slider value={at} lo={lo} hi={hi} step={step !== undefined ? num(step) : undefined} tint={ctx.tint} disabled={ctx.disabled} label={spoken} onChange={(x) => this.interp.run(() => b.set(new Dbl(x)))} onEditing={(on) => { if (edit) this.act(edit, [on]); }} />
            {end('maximumValueLabel')}
          </div>
        ));
      }
      case 'Stepper': return this.stepper(n, ctx, path);
      case 'Picker': return this.picker(n, ctx, path);
      case 'DatePicker': {
        const b = bind('selection');
        const parts = [named(a, 'displayedComponents') ?? [new Implicit('date'), new Implicit('hourAndMinute')]].flat().map(nameOf);
        const r = named(a, 'in');
        const limit = (v: any, none: number) => (v instanceof DateVal ? v.ms : v instanceof Implicit && v.name === 'now' ? Date.now() : none);
        const style = nameOf(ctx.styles.datePickerStyle);
        const name = this.takeLabel(ctx) ?? plainText(this.interp, n);
        const props = {
          title: name || 'Date', value: (b.get() as DateVal).ms, lo: limit(r?.lo, -Infinity), hi: limit(r?.hi, Infinity), date: parts.includes('date'), time: parts.includes('hourAndMinute'),
          locale: this.interp.locale, tint: ctx.tint, disabled: ctx.disabled, onChange: (ms: number) => { this.event(`Choose ${new Date(ms).toLocaleString(this.interp.locale, { dateStyle: 'medium', timeStyle: 'short' })}`); this.interp.run(() => b.set(new DateVal(ms))); },
        };
        if (style === 'graphical' && props.date) return this.leaf(true, false, (st) => <div style={{ ...st, ...fontCss(ctx.font), display: 'grid', justifyItems: 'center', gap: 4 }}><Calendar {...props} />{props.time && <div className="sw-labelled" style={{ maxWidth: 360, padding: '0 10px', color: ctx.color }}><span>{TIME[this.interp.locale.slice(0, 2)] ?? 'Time'}</span><DatePills {...props} date={false} /></div>}</div>);
        return this.labelled(this.labelBox(n, ctx, path), ctx, style === 'wheel' || style === 'wheels' ? <DateWheels {...props} /> : <DatePills {...props} />);
      }
      case 'ColorPicker': {
        const b = bind('selection');
        const name = this.takeLabel(ctx) ?? plainText(this.interp, n);
        return this.labelled(this.labelBox(n, ctx, path), ctx, <ColorWell title={name || 'Color'} value={color(b.get(), ctx) ?? '#000'} opacity={named(a, 'supportsOpacity') !== false} glass={this.ios26} dark={ctx.dark} disabled={ctx.disabled}
          onChange={([red, green, blue, opacity]) => this.interp.run(() => b.set(new Node('Color', Object.entries({ red: red / 255, green: green / 255, blue: blue / 255, opacity }).map(([label, x]) => ({ label, v: new Dbl(x) })))))} />);
      }
      case 'ProgressView': case 'Gauge': return this.progress(n, ctx, title(), path);
      case 'Menu': { const spoken = this.takeLabel(ctx) ?? (plainText(this.interp, n) || undefined); return this.leaf(false, false, (st) => {
        const items = this.flat(this.content(n), path);
        return <Popup style={{ display: 'flex', ...st }} name={spoken} label={this.labelBox(n, { ...ctx, color: ink(ctx) }, path).el({ color: ink(ctx) })}>{items.map((it) => this.menuItem(it, ctx))}</Popup>;
      }); }
      case 'LabeledContent': {
        const value = named(a, 'value');
        const format = named(a, 'format');
        if (value !== undefined) return this.labelled(title(), ctx, <span style={{ color: systemColor('secondary', ctx.dark), textAlign: 'end', minWidth: 0, overflowWrap: 'anywhere' }}>{format && value !== null ? this.interp.callMethod(value, 'formatted', [{ v: format }]) : describe(this.interp, value)}</span>, true);
        const c = this.group(this.content(n), { ...ctx, color: systemColor('secondary', ctx.dark) }, path);
        return this.labelled(title(), ctx, c.el({ color: systemColor('secondary', ctx.dark) }));
      }
      case 'GroupBox': {
        const items = this.flat(this.content(n), path);
        const b = this.stack('v', title() ? [{ node: new Node('.bold', [], new Node('Text', [{ v: p0 }])), path: `${path}/t` }, ...items] : items, ctx, 'start', 8);
        return this.wrap(b, { padding: 16, borderRadius: 12, background: systemColor('secondarySystemBackground', ctx.dark) }, {}, ['start', 'center']);
      }
      case 'DisclosureGroup': {
        const ext = named(a, 'isExpanded') as Binding | undefined;
        const open = Boolean(ext ? ext.get() : this.local.get(path));
        const toggle = () => { if (ext) this.interp.run(() => ext.set(!open)); else { this.local.set(path, !open); this.changed(); } };
        const body = open ? this.stack('v', this.flat(this.content(n), path), ctx, 'start', 8) : null;
        return this.leaf(true, false, (st) => (
          <div style={st}>
            <button type="button" className="sw-button" aria-expanded={open} onClick={toggle} style={{ width: '100%', justifyContent: 'space-between', color: ctx.color, minHeight: 32 }}>
              {title()}<span style={{ color: ctx.tint, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} className="sw-mirror"><Symbol name="chevron.right" size={14} weight={600} /></span>
            </button>
            {body?.el({ marginTop: 4 })}
          </div>
        ));
      }
      case 'ContentUnavailableView': {
        const t = (kind: string, args: CallArg[], ...mods: [string, any][]) => mods.reduce((x, [m, v]) => new Node(m, v === undefined ? [] : [{ v }], x), new Node(kind, args));
        // `ContentUnavailableView { Label(…) } description: { … } actions: { … }`
        const own = title() ? undefined : this.content(n, 'label').concat(named(a, '{}') ? this.interp.build(named(a, '{}')) : [])[0];
        const head = own && baseImage(own);
        const icon = t('Image', [{ label: 'systemName', v: named(a, 'systemImage') ?? (head && named(head.args, 'systemImage')) ?? 'magnifyingglass' }], ['.font', new Implicit('system', [{ label: 'size', v: 48 }])], ['.foregroundStyle', new Implicit('secondary')]);
        const desc = named(a, 'description');
        const parts = [icon, t('Text', [{ v: title() || (own && plainText(this.interp, own)) || 'No Results' }], ['.font', new Implicit('title2')], ['.bold', undefined]), ...(desc ? this.interp.toNodes(desc instanceof Closure ? this.interp.build(desc) : desc).map((d) => new Node('.foregroundStyle', [{ v: new Implicit('secondary') }], d)) : []), ...this.content(n, 'actions')];
        return this.wrap(this.stack('v', parts.map((node, i) => ({ node, path: `${path}/${i}` })), { ...ctx, align: 'center' }, 'center', 10), { padding: 24 }, { h: true, v: true });
      }
      case 'NavigationStack': case 'NavigationView': case 'NavigationSplitView': return this.navigation(n, ctx, path);
      case 'TabView': return this.tabs(n, ctx, path);
      case 'Tab': return this.group(this.content(n), ctx, path);
      case 'ToolbarItem': case 'ToolbarItemGroup': return this.stack('h', this.flat(this.content(n), path), ctx, 'center', 16);
    }
    if (SHAPES.has(n.kind)) return this.shape(n, ctx);
    return this.unknown(n.kind, ctx);
  }

  /** Runs app code outside a normal update, for views that redraw on their own. */
  private redraw(f: () => ReactElement): ReactElement {
    this.interp.resetBudget();
    return (this.guard(f) as ReactElement | null) ?? <i />;
  }
  private phases(a: CallArg[], ctx: Ctx, path: string, build: (phase: any) => Node[]): Box {
    const list = iterate(this.interp, positional(a)[0]);
    const trigger = named(a, 'trigger');
    const timing = named(a, 'animation');
    const css = (i: number) => transition(timing ? this.interp.call(timing, [{ v: list[i] }]) : new Implicit('default'));
    const make = (i: number) => this.group(build(list[i]), ctx, path);
    const idle = make(0);
    return { h: idle.h, v: idle.v, el: (st, key) => (
      <Phases key={key} count={list.length} trigger={trigger === undefined ? undefined : hash(trigger)} seconds={(i) => { const [time, delay] = (css(i) ?? '0s').match(/[\d.]+(?=s)/g) ?? []; return Number(time ?? 0) + Number(delay ?? 0); }}
        render={(i) => this.redraw(() => <div className="sw-anim" style={{ ...cellGrid, ...st, '--t': css(i) ?? '0s' } as CSSProperties}>{make(i).el(place(idle, 'center', 'center'))}</div>)} />
    ) };
  }
  /** Collects the values views report for a preference key and tells the app when the result changes. */
  private sink(key: string, path: string, action: () => any): PreferenceSink {
    const at = `${path}#${key}`;
    const known = this.local.get(at);
    if (known) { known.action = action; return known; }
    const values = new Map<string, any>();
    let last: string | undefined;
    let waiting = false;
    const s = {
      action,
      set: (id: string, v: any) => { values.set(id, v); flush(); },
      remove: (id: string) => { values.delete(id); flush(); },
    };
    const flush = () => {
      if (waiting) return;
      waiting = true;
      queueMicrotask(() => {
        waiting = false;
        this.interp.run(() => {
          let total = copy(this.interp.staticMember(key, 'defaultValue', null));
          const slot = new InOut({ get: () => total, set: (x) => { total = x; } });
          for (const v of values.values()) this.interp.staticMember(key, 'reduce', [{ label: 'value', v: slot }, { label: 'nextValue', v: native(() => v) }]);
          if (hash(total) === last) return;
          last = hash(total);
          this.interp.call(s.action(), [{ v: total }]);
        });
      });
    };
    this.local.set(at, s);
    return s;
  }

  /** The system share sheet, simulated: nothing leaves the preview. */
  private shareSheet(text: string, ctx: Ctx, close: () => void) {
    const row = (icon: string, label: string) => <button type="button" className="sw-shareaction" onClick={() => { this.event(`${label}: ${text}`); close(); }}><span>{label}</span><Symbol name={icon} size={19} weight={400} /></button>;
    this.screen.overlays.push(
      <Sheet key="share" onClose={close} full={false} glass={this.ios26} handle detents={['52%']} background={ctx.dark ? '#1C1C1E' : '#F2F2F7'}>
        <div className="sw-share" style={{ color: systemColor('primary', ctx.dark) }} role="dialog" aria-label="Share">
          <header><span className="sw-shareicon"><Symbol name="link" size={20} weight={500} /></span><div><strong>{text.replace(/^https?:\/\//, '').split('/')[0] || 'Item'}</strong><small>{text}</small></div><button type="button" aria-label="Close" onClick={close}><Symbol name="xmark" size={13} weight={700} /></button></header>
          <div className="sw-sharegroup">{row('doc.on.doc', 'Copy')}{row('eyeglasses', 'Add to Reading List')}{row('folder', 'Save to Files')}</div>
          <small className="sw-sharenote">Simulated share sheet. Nothing is sent.</small>
        </div>
      </Sheet>,
    );
  }
  /** Values of a keyframe animation over time, played forever, once per trigger, or not at all. */
  private keyframes(a: CallArg[], ctx: Ctx, path: string, build: (value: any) => Node[]): Box {
    const initial = named(a, 'initialValue');
    const repeating = named(a, 'repeating');
    const trigger = named(a, 'trigger');
    const tracks = this.interp.build(named(a, 'keyframes'), [initial]).filter((t) => t.kind === 'KeyframeTrack').map((t) => {
      const keyPath = positional(t.args)[0] instanceof KeyPath ? (positional(t.args)[0] as KeyPath).path.filter((p) => p !== 'self') : [];
      const start = keyPath.reduce((x, p) => this.interp.getMember(x, p), initial);
      const steps = this.interp.build(named(t.args, 'content') ?? named(t.args, '{}')).map((k) => ({ kind: k.kind, to: positional(k.args)[0], seconds: k.kind === 'MoveKeyframe' ? 0 : num(named(k.args, 'duration') ?? 0.5) }));
      return { keyPath, start, steps, seconds: steps.reduce((s, k) => s + k.seconds, 0) };
    });
    const total = Math.max(0.001, ...tracks.map((t) => t.seconds));
    const mix = (x: any, y: any, e: number): any => (isNum(x) && isNum(y) ? new Dbl(num(x) + (num(y) - num(x)) * e) : x instanceof Struct && y instanceof Struct ? new Struct(x.t, Object.fromEntries(Object.keys(x.f).map((k) => [k, mix(x.f[k], y.f[k], e)]))) : e < 1 ? x : y);
    const curve = (kind: string, p: number) => (kind === 'LinearKeyframe' ? p : kind === 'SpringKeyframe' ? 1 - Math.exp(-6 * p) * Math.cos(9 * p) : kind === 'CubicKeyframe' ? p * p * (3 - 2 * p) : 1);
    const at = (t: number) => {
      let value = copy(initial);
      for (const track of tracks) {
        let from = track.start;
        let left = t;
        let now = from;
        for (const k of track.steps) {
          if (left <= k.seconds) { now = mix(from, k.to, curve(k.kind, k.seconds ? left / k.seconds : 1)); break; }
          left -= k.seconds;
          from = now = k.to;
        }
        if (!track.keyPath.length) value = now;
        else { let owner = value; for (const p of track.keyPath.slice(0, -1)) owner = this.interp.getMember(owner, p); this.interp.setMember(owner, track.keyPath.at(-1)!, now); }
      }
      return value;
    };
    const key = `${path}#keyframes`;
    const playing = trigger !== undefined || repeating !== false;
    if (trigger !== undefined) { const was = this.local.get(key); if (!was || was.trigger !== hash(trigger)) this.local.set(key, { trigger: hash(trigger), start: was ? Date.now() : -Infinity }); }
    else if (!this.local.has(key)) this.local.set(key, { start: Date.now() });
    const make = (now: number) => {
      const { start } = this.local.get(key);
      const t = (now - start) / 1000;
      return this.group(build(playing ? at(trigger !== undefined ? Math.min(t, total) : t % total) : initial), ctx, path);
    };
    const idle = make(Date.now());
    if (!playing) return idle;
    return { h: idle.h, v: idle.v, el: (st, k) => <Ticker key={k} from={0} every={33} paused={false} render={(now) => this.redraw(() => make(now).el(st))} /> };
  }
  /** CSS for the changes a scrollTransition or visualEffect closure made. */
  private effect(fn: any, args: any[]): CSSProperties {
    const r = this.interp.run(() => this.interp.call(fn, args.map((v) => ({ v }))));
    const ops: [string, CallArg[]][] = r instanceof Struct && r.t === '_Effect' ? r.f.ops : [];
    const transform: string[] = [];
    const filter: string[] = [];
    let opacity = 1;
    for (const [name, x] of ops) {
      const v = x[0]?.v;
      const n = (l: string, d = 0) => num(named(x, l) ?? d);
      switch (name) {
        case 'scaleEffect': transform.unshift(isNum(v) ? `scale(${num(v)})` : `scale(${n('x', 1)}, ${n('y', 1)})`); break;
        case 'offset': transform.unshift(v instanceof Struct ? `translate(${sizeOf(v)[0]}px, ${sizeOf(v)[1]}px)` : `translate(${n('x')}px, ${n('y')}px)`); break;
        case 'rotationEffect': transform.unshift(`rotate(${angle(v)}deg)`); break;
        case 'rotation3DEffect': { const ax = named(x, 'axis')?.items?.map(num) ?? [0, 1, 0]; transform.unshift(`perspective(600px) rotate3d(${ax.join(',')}, ${angle(v)}deg)`); break; }
        case 'opacity': opacity *= num(v); break;
        case 'blur': filter.push(`blur(${n('radius')}px)`); break;
        case 'brightness': filter.push(`brightness(${1 + num(v)})`); break;
        case 'saturation': filter.push(`saturate(${num(v)})`); break;
        case 'contrast': filter.push(`contrast(${num(v)})`); break;
        case 'grayscale': filter.push(`grayscale(${num(v)})`); break;
        case 'hueRotation': filter.push(`hue-rotate(${angle(v)}deg)`); break;
      }
    }
    return { transform: transform.join(' ') || 'none', filter: filter.join(' ') || 'none', opacity };
  }
  /** The start of a transition, for a view that appears. */
  private transitionFrame(v: any, removal = false): Frame | null {
    if (!(v instanceof Implicit)) return null;
    const args = v.args ?? [];
    const edge = (e: any) => ({ top: 'translateY(-100%)', bottom: 'translateY(100%)', leading: 'translateX(calc(-100% * var(--dir)))', trailing: 'translateX(calc(100% * var(--dir)))' }[nameOf(e)] ?? 'translateX(calc(-100% * var(--dir)))');
    const join = (a: Frame | null, b: Frame | null): Frame | null => (!a ? b : !b ? a : { opacity: Math.min(a.opacity ?? 1, b.opacity ?? 1), transform: [a.transform, b.transform].filter(Boolean).join(' ') || undefined, filter: [a.filter, b.filter].filter(Boolean).join(' ') || undefined });
    switch (v.name) {
      case 'combined': return join(this.transitionFrame(v.base, removal), this.transitionFrame(named(args, 'with') ?? args[0]?.v, removal));
      case 'opacity': return v.base ? join(this.transitionFrame(v.base, removal), { opacity: 0 }) : { opacity: 0 };
      case 'scale': return { transform: `scale(${num(named(args, 'scale') ?? (isNum(args[0]?.v) ? args[0].v : 0))})` };
      case 'slide': return { transform: edge('leading') };
      case 'move': return { transform: edge(named(args, 'edge') ?? args[0]?.v) };
      // A push leaves towards the opposite edge.
      case 'push': return { transform: edge(removal ? ({ top: 'bottom', bottom: 'top', leading: 'trailing', trailing: 'leading' } as Record<string, string>)[nameOf(named(args, 'from'))] ?? 'trailing' : named(args, 'from')), opacity: 0 };
      case 'offset': { const s = args[0]?.v; return { transform: s instanceof Struct ? `translate(${sizeOf(s)[0]}px, ${sizeOf(s)[1]}px)` : `translate(${num(named(args, 'x') ?? 0)}px, ${num(named(args, 'y') ?? 0)}px)` }; }
      case 'blurReplace': return { opacity: 0, filter: 'blur(10px)', transform: 'scale(.92)' };
      case 'asymmetric': return this.transitionFrame(named(args, removal ? 'removal' : 'insertion'), removal);
      default: return v.base ? this.transitionFrame(v.base, removal) : null;
    }
  }

  private unknown(name: string, _ctx: Ctx): Box {
    this.unsupported.add(name);
    return this.leaf(false, false, (st) => <div className="sw-unsupported" style={st}>{name} isn’t supported in previews</div>);
  }
  /** Lazily rendered content reports its own errors instead of breaking the whole tree. */
  private guard(f: () => ReactNode): ReactNode {
    try { return f(); } catch (e) { queueMicrotask(() => this.interp.report(e)); return null; }
  }
  private lazy(kind: string, b: Box, axis: 'h' | 'v'): Box { return kind.startsWith('Lazy') ? { ...b, [axis]: true } : b; }

  // MARK: Text and images

  private textCss(ctx: Ctx): CSSProperties {
    return {
      ...fontCss(ctx.font), color: ctx.color, textAlign: ctx.align === 'center' ? 'center' : (ctx.align === 'end') !== (nameOf(ctx.env.values.layoutDirection) === 'rightToLeft') ? 'right' : 'left', unicodeBidi: 'plaintext', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
      ...(ctx.lines === 1 ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : ctx.lines ? { display: '-webkit-box', WebkitLineClamp: ctx.lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}),
      ...ctx.text,
    };
  }
  private textRun(n: Node, ctx: Ctx): ReactNode {
    if (n.kind === '_TextConcat') return n.args.map((a, i) => <span key={i}>{this.textRun(a.v, ctx)}</span>);
    if (n.kind.startsWith('.')) {
      const c = this.environment(n, ctx) ?? ctx;
      return <span style={{ ...fontCss(c.font), color: c.color, ...c.text }}>{this.textRun(n.child!, c)}</span>;
    }
    const [v] = positional(n.args);
    if (n.kind === 'Image') return <span style={{ display: 'inline-flex', verticalAlign: '-0.15em' }}><Symbol name={String(named(n.args, 'systemName') ?? '')} size={ctx.font.size} weight={ctx.font.weight} /></span>;
    const style = named(n.args, 'style') ?? named(n.args, 'format');
    if (v instanceof DateVal && named(n.args, 'style')) {
      const s = nameOf(style);
      if (s === 'time') return new Date(v.ms).toLocaleTimeString(this.interp.locale, { hour: 'numeric', minute: '2-digit' });
      if (s === 'date') return new Date(v.ms).toLocaleDateString(this.interp.locale, { dateStyle: 'long' });
      const sec = Math.abs(Math.round((v.ms - Date.now()) / 1000));
      return s === 'timer' ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : sec < 60 ? `${sec} sec` : `${Math.floor(sec / 60)} min`;
    }
    if (style) return this.interp.callMethod(v, 'formatted', [{ v: style }]);
    const text = inflect(describe(this.interp, v ?? named(n.args, 'verbatim') ?? ''), this.interp.locale);
    return named(n.args, 'verbatim') === undefined ? markdown(text) : text;
  }
  private image(n: Node, ctx: Ctx, resizable: boolean, mode?: 'contain' | 'cover'): Box {
    const sys = named(n.args, 'systemName');
    const size = ctx.font.size * ctx.imageScale;
    if (sys !== undefined && ctx.styles.symbolReplace) {
      const b = this.image(n, { ...ctx, styles: { ...ctx.styles, symbolReplace: false } }, resizable, mode);
      return { ...b, el: (st, key) => <Bump key={key} style={{ ...cellGrid, ...st }} value={String(sys)} effect="replace">{b.el(place(b, 'center', 'center'))}</Bump> };
    }
    if (sys !== undefined) {
      if (!glyph(String(sys))) this.unsupported.add(`The symbol “${sys}”`);
      if (resizable) return this.leaf(true, true, (st) => <div style={{ ...st, color: ctx.color, display: 'grid', placeItems: 'center' }} data-symbol={String(sys)}><Symbol name={String(sys)} size={size} weight={ctx.font.weight} fit /></div>);
      return this.leaf(false, false, (st) => <span style={{ ...st, color: ctx.color, display: 'inline-flex', flex: 'none' }} data-symbol={String(sys)}><Symbol name={String(sys)} size={size} weight={ctx.font.weight} paint={ctx.text.background as string | undefined} /></span>);
    }
    const decorative = named(n.args, 'decorative');
    const name = String(decorative ?? positional(n.args)[0] ?? '');
    const src = this.opts.assets.images[name];
    if (!src) {
      this.unsupported.add(`Image “${name}” (not in the asset catalog)`);
      return this.leaf(resizable, resizable, (st) => <div className="sw-unsupported" style={{ minWidth: 60, minHeight: 60, ...st }}>{name}</div>);
    }
    return this.leaf(resizable, resizable, (st) => <img src={src} alt="" data-asset={decorative === undefined ? name : undefined} aria-label={typeof named(n.args, 'label')?.kind === 'string' ? plainText(this.interp, named(n.args, 'label')) : undefined} draggable={false} style={{ ...st, objectFit: mode ?? 'fill', ...(resizable ? { width: '100%', height: '100%', minHeight: 0 } : {}) }} />);
  }
  private asyncImage(n: Node, ctx: Ctx, path: string): Box {
    const url = named(n.args, 'url') as UrlVal | null;
    const src = url && /^https:\/\//.test(url.s) ? url.s : undefined;
    const build = named(n.args, 'content') ?? named(n.args, '{}');
    const img = new Node('_Box', [{ v: () => this.leaf(true, true, (st) => <img src={src} alt="" draggable={false} style={{ objectFit: 'cover', width: '100%', height: '100%', minHeight: 0, ...st }} />) }]);
    if (!src) return named(n.args, 'placeholder') ? this.closure(named(n.args, 'placeholder'), ctx, path) : this.leaf(true, true, (st) => <div style={{ ...st, background: systemColor('systemGray5', ctx.dark) }} />);
    return build instanceof Closure ? this.closure(build, ctx, path, [build.params?.[0]?.name === 'phase' ? new Struct('AsyncImagePhase', { image: img, error: null }) : img]) : this.view(img, ctx, path);
  }
  private label(n: Node, ctx: Ctx, path: string): Box {
    const sym = named(n.args, 'systemImage');
    const icon = sym !== undefined ? [new Node('Image', [{ label: 'systemName', v: sym }])] : this.content(n, 'icon');
    const text = sym !== undefined ? [new Node('Text', [{ v: positional(n.args)[0] }])] : this.interp.build(named(n.args, 'title') ?? named(n.args, '{}'));
    const iconBox = this.group(icon, ctx.inList ? { ...ctx, color: ctx.tint } : ctx, `${path}/i`);
    if (nameOf(ctx.styles.labelStyle) === 'iconOnly') return iconBox;
    const titleBox = this.group(text, ctx, `${path}/t`);
    if (nameOf(ctx.styles.labelStyle) === 'titleOnly') return titleBox;
    return this.leaf(false, false, (st) => <div style={{ ...st, display: 'flex', alignItems: 'center', gap: ctx.inList ? 14 : 6 }}>{iconBox.el({ flex: 'none' }, 'i')}{titleBox.el({ minWidth: 0 }, 't')}</div>);
  }
  /** The label of a control, from a string, a `systemImage:` pair or a builder. */
  private labelBox(n: Node, ctx: Ctx, path: string, builder = 'label'): Box {
    const t = positional(n.args)[0];
    if (typeof t === 'string') return named(n.args, 'systemImage') !== undefined ? this.label(n, ctx, path) : this.view(new Node('Text', [{ v: t }]), ctx, path);
    const c = named(n.args, builder) ?? named(n.args, '{}');
    return c ? this.closure(c, ctx, `${path}/label`) : this.view(new Node('EmptyView', []), ctx, path);
  }
  /** A label with a control that always keeps its full size. With `text`, the control is text that may wrap too. */
  private labelled(label: string | Box, ctx: Ctx, control: ReactElement, text = false): Box {
    if (ctx.styles.labelsHidden) return this.leaf(false, false, (st) => <div style={{ maxWidth: '100%', ...st }}>{control}</div>);
    return this.leaf(true, false, (st) => <div className="sw-labelled" data-text={text || undefined} style={{ ...st, ...fontCss(ctx.font), color: ctx.color }}>{typeof label === 'string' ? <span>{label}</span> : label.el({}, 'l')}{control}</div>);
  }

  // MARK: Shapes

  private shape(n: Node, ctx: Ctx): Box {
    let trim: [number, number] = [0, 1];
    let filled: any;
    let stroke: { style: any; width: number; cap?: string; dash?: string; inset: boolean } | null = null;
    let base = n;
    while (base.kind.startsWith('.') && base.child) {
      const a = base.args;
      const [s0, s1] = positional(a);
      if (base.kind === '.trim') trim = [num(named(a, 'from') ?? 0), num(named(a, 'to') ?? 1)];
      if (base.kind === '.fill') filled = s0;
      if (base.kind === '.stroke' || base.kind === '.strokeBorder') {
        const st = [named(a, 'style'), s0, s1].find((x) => x instanceof Node && x.kind === 'StrokeStyle') as Node | undefined;
        const dash = st && named(st.args, 'dash');
        stroke = {
          style: s0 === st ? undefined : s0, width: num(named(st?.args ?? a, 'lineWidth') ?? 1), cap: nameOf(named(st?.args ?? [], 'lineCap')) || undefined,
          dash: dash?.length ? dash.map(num).join(' ') : undefined, inset: base.kind === '.strokeBorder',
        };
      }
      base = base.child;
    }
    const radius = num(named(base.args, 'cornerRadius') ?? 0);
    const line = color(stroke?.style, ctx) ?? color(firstStop(stroke?.style), ctx) ?? ctx.color;
    const sweep = stroke && !color(stroke.style, ctx) ? fill(stroke.style, ctx) : undefined;
    const bg = stroke && filled === undefined ? undefined : fill(filled, ctx) ?? ctx.color;

    return this.leaf(true, true, (st) => (
      <Measured style={{ position: 'relative', ...st }} render={(w, h) => this.guard(() => {
        const inset = stroke?.inset ? stroke.width / 2 : 0;
        const d = this.shapePath(base, w, h, inset, radius);
        const trimmed = trim[0] > 0 || trim[1] < 1;
        return (
          <>
            {bg && <div style={{ position: 'absolute', inset: 0, background: bg, clipPath: `path("${d}")`, opacity: trimmed && !stroke ? Math.max(0, trim[1] - trim[0]) && 1 : 1 }} />}
            {stroke && sweep && <div style={{ position: 'absolute', inset: -stroke.width, background: sweep, ...strokeMask(d, w, h, stroke, trimmed ? trim : null) }} />}
            {stroke && !sweep && (
              <svg width={w} height={h} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
                <path d={d} fill="none" stroke={line} strokeWidth={stroke.width} strokeLinecap={(stroke.cap as 'round') ?? 'butt'} pathLength={trimmed ? 1 : undefined}
                  strokeDasharray={trimmed ? `${Math.max(0, trim[1] - trim[0])} 2` : stroke.dash} strokeDashoffset={trimmed ? -trim[0] : undefined} />
              </svg>
            )}
          </>
        );
      })} />
    ));
  }
  private shapePath(n: Node, w: number, h: number, i: number, radius: number): string {
    const [x, y, W, H] = [i, i, Math.max(0, w - 2 * i), Math.max(0, h - 2 * i)];
    const rounded = (r: number) => `M${x + r} ${y}h${W - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${H - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(W - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(H - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    // Start at 3 o'clock so trimmed circles match SwiftUI.
    const ellipse = (rx: number, ry: number) => `M${w / 2 + rx} ${h / 2}a${rx} ${ry} 0 1 1 ${-2 * rx} 0a${rx} ${ry} 0 1 1 ${2 * rx} 0Z`;
    switch (n.kind) {
      case 'Circle': { const r = Math.min(W, H) / 2; return ellipse(r, r); }
      case 'Ellipse': return ellipse(W / 2, H / 2);
      case 'Capsule': return rounded(Math.min(W, H) / 2);
      case 'RoundedRectangle': case 'UnevenRoundedRectangle': return rounded(Math.min(radius, W / 2, H / 2));
      case '_User': {
        const p = this.interp.callMethod(n.args[0].v, 'path', [{ label: 'in', v: makeRect(0, 0, w, h) }]);
        return p instanceof PathVal ? p.d : '';
      }
      case 'Path': return (n.args[0]?.v as PathVal)?.d ?? '';
    }
    return `M${x} ${y}h${W}v${H}h${-W}Z`;
  }
  /** A Shape the app declares itself. */
  private ownShape(v: any): boolean { return v instanceof Struct && Boolean(this.interp.findMethod([v.t], 'path', null)); }
  private clip(v: any): CSSProperties {
    const kind = v instanceof Node ? v.kind : nameOf(v);
    const args: CallArg[] = v?.args ?? [];
    if (/circle/i.test(kind)) return { clipPath: 'circle(closest-side)' };
    if (/ellipse/i.test(kind)) return { borderRadius: '50%', overflow: 'hidden' };
    if (/capsule/i.test(kind)) return { borderRadius: 9999, overflow: 'hidden' };
    return { borderRadius: num(named(args, 'cornerRadius') ?? 0), overflow: 'hidden' };
  }

  // MARK: Controls

  private takeLabel(ctx: Ctx): string | undefined { if (ctx.a11y) ctx.a11y.used = true; return ctx.a11y?.label; }
  private pressable(b: Box, ctx: Ctx, run: () => void, tint: string, label?: string, dim = 0.35): Box {
    label = this.takeLabel(ctx) ?? label;
    return { h: b.h, v: b.v, el: (style, key) => (
      <Pressable key={key} style={{ ...cellGrid, color: tint, opacity: ctx.disabled ? 0.35 : 1, ...style }} disabled={ctx.disabled} onPress={run} label={label || undefined}
        render={(pressed) => b.el({ ...place(b, 'center', 'center'), opacity: pressed ? dim : 1, transition: pressed ? 'none' : 'opacity .25s' })} />
    ) };
  }
  private button(n: Node, ctx: Ctx, path: string): Box {
    const a = n.args;
    const role = nameOf(named(a, 'role'));
    const title = typeof positional(a)[0] === 'string' ? (positional(a)[0] as string) : '';
    const action = named(a, 'action') ?? a.find((x) => x.label === '{}')?.v;
    const run = () => { if (action) this.act(action, [], `Tap ${title || 'Button'}`); };
    const style = ctx.styles.buttonStyle;
    const tint = role === 'destructive' ? systemColor('red', ctx.dark) : ctx.tint;
    const builder = named(a, 'action') ? '{}' : 'label';
    if (style instanceof Struct) {
      return (() => {
        const make = (pressed: boolean) => {
          const label = new Node('_Box', [{ v: (c: Ctx, p: string) => this.labelBox(n, c, p, builder) }]);
          return this.group(this.interp.toNodes(this.interp.callMethod(style, 'makeBody', [{ label: 'configuration', v: new Struct('ButtonStyleConfiguration', { label, isPressed: pressed }) }])), { ...ctx, styles: { ...ctx.styles, buttonStyle: undefined } }, path);
        };
        const idle = make(false);
        const spoken = this.takeLabel(ctx) ?? title;
        return { h: idle.h, v: idle.v, el: (st: CSSProperties, key?: string) => <Pressable key={key} style={{ ...cellGrid, color: ctx.color, opacity: ctx.disabled ? 0.35 : 1, ...st }} disabled={ctx.disabled} onPress={run} label={spoken || undefined} render={(p) => this.guard(() => { const b = make(p); return b.el(place(b, 'center', 'center')); })} /> };
      })();
    }
    if (ctx.menu) {
      const ink = role === 'destructive' ? systemColor('red', ctx.dark) : systemColor('primary', ctx.dark);
      const look: Ctx = { ...ctx, menu: false, color: ink, tint: ink, font: textStyle('body', ctx.scale) };
      const built = title ? [] : this.interp.toNodes(this.interp.build(named(a, builder) ?? named(a, '{}')));
      const label = built.length === 1 && built[0].kind === 'Label' ? built[0] : undefined;
      const text = title || (label && typeof positional(label.args)[0] === 'string' ? (positional(label.args)[0] as string) : '');
      const icon = named((label ?? n).args, 'systemImage');
      const words = text ? this.view(new Node('Text', [{ v: text }]), look, `${path}/t`) : this.labelBox(n, look, path, builder);
      const art = icon !== undefined && <span key="i" style={{ flex: 'none', width: 24, display: 'grid', placeItems: 'center', color: ink }}><Symbol name={String(icon)} size={17} weight={400} /></span>;
      // iOS 26 puts icons first; before that they sat at the end.
      return this.pressable(this.leaf(true, false, (st) => <div style={{ ...st, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, textAlign: 'start' }}>{this.ios26 && art}{words.el({ flex: '1 1 0', minWidth: 0, justifyItems: 'start' }, 't')}{!this.ios26 && art}</div>), ctx, run, ink, text);
    }
    const kind = nameOf(style);
    const glass = (kind === 'glass' || kind === 'glassProminent') && this.has(`.buttonStyle(.${kind})`, 26);
    const prominent = kind === 'borderedProminent' || kind === 'glassProminent';
    const fg = kind === 'plain' ? ctx.color! : prominent ? '#fff' : role !== 'destructive' && (glass ? !ctx.styles.tinted : !kind && ctx.bar) ? (ctx.bar ? ctx.color! : systemColor('primary', ctx.dark)) : tint;
    const size = nameOf(ctx.styles.controlSize);
    const f = size === 'small' || size === 'mini' ? textStyle('subheadline', ctx.scale) : ctx.font;
    let b = this.labelBox(n, { ...ctx, color: fg, font: f }, path, builder);
    if (prominent || kind === 'bordered' || kind === 'glass') {
      const pad = { mini: '4px 10px', small: '4px 10px', large: '14px 20px', extraLarge: '17px 24px' }[size] ?? (this.ios26 ? '6px 12px' : '7px 12px');
      const shape = nameOf(ctx.styles.buttonBorderShape);
      // Buttons became capsules in iOS 26 unless a shape is chosen.
      const radius = shape === 'capsule' || shape === 'circle' || (this.ios26 && shape !== 'roundedRectangle') ? 999 : size === 'large' ? 12 : 8;
      if (glass) b = this.glass(b, ctx, { shape: shape === 'circle' ? new Implicit('circle') : new Implicit('rect', [{ label: 'cornerRadius', v: radius }]), tint: prominent ? tint : undefined, interactive: true }, shape === 'circle' ? { padding: size === 'large' ? 14 : 9, minWidth: size === 'large' ? 50 : 36, aspectRatio: '1' } : { padding: pad });
      else b = this.wrap(b, { padding: pad, borderRadius: radius, background: prominent ? tint : this.ios26 ? `rgba(120, 120, 128, ${ctx.dark ? 0.32 : 0.16})` : `color-mix(in srgb, ${tint} 15%, transparent)` });
    }
    if (ctx.inList && !kind) b = this.row(b, ctx, false);
    return this.pressable(b, ctx, run, fg, title, glass ? 1 : undefined);
  }
  private row(b: Box, ctx: Ctx, chevron: boolean): Box {
    return this.leaf(true, false, (st) => (
      <div style={{ ...st, ...rowCss, textAlign: 'start' }}>
        {b.el({ flex: '1 1 auto', minWidth: 0, justifyContent: 'flex-start', justifyItems: 'start' }, 'l')}
        {chevron && <span className="sw-mirror" style={{ color: systemColor('tertiary', ctx.dark), flex: 'none', display: 'flex' }}><Symbol name="chevron.right" size={13} weight={700} /></span>}
      </div>
    ));
  }
  private textField(n: Node, ctx: Ctx, title: string): Box {
    const b = named(n.args, 'text') as Binding;
    const rounded = nameOf(ctx.styles.textFieldStyle) === 'roundedBorder';
    const prompt = named(n.args, 'prompt') as Node | undefined;
    const mode = { numberPad: 'numeric', decimalPad: 'decimal', emailAddress: 'email', phonePad: 'tel', URL: 'url' }[nameOf(ctx.styles.keyboardType)] as 'numeric' | undefined;
    return this.leaf(true, false, (st) => (
      <div style={{ ...st, display: 'grid', ...(rounded ? { border: `0.5px solid ${systemColor('systemGray4', ctx.dark)}`, borderRadius: 6, padding: '6px 8px', background: systemColor('systemBackground', ctx.dark) } : {}) }}>
        <Field type={n.kind === 'SecureField' ? 'password' : 'text'} value={String(b?.get() ?? '')} placeholder={prompt ? String(positional(prompt.args)[0]) : title} disabled={ctx.disabled} inputMode={mode}
          onChange={(v) => this.interp.run(() => b.set(v))} focused={ctx.focus?.get()} onFocus={ctx.focus && ((on) => this.interp.run(() => ctx.focus!.set(on)))} onSubmit={ctx.submit && (() => this.act(ctx.submit, [], 'Submit'))} style={{ ...this.textCss(ctx), whiteSpace: 'nowrap' }} />
      </div>
    ));
  }
  private stepper(n: Node, ctx: Ctx, path: string): Box {
    const b = named(n.args, 'value') as Binding | undefined;
    const r = named(n.args, 'in');
    const step = named(n.args, 'step') ?? 1;
    const move = (dir: 1 | -1) => {
      this.event(`Stepper ${dir > 0 ? 'increment' : 'decrement'}`);
      if (!b) { const f = named(n.args, dir > 0 ? 'onIncrement' : 'onDecrement'); if (f) this.act(f); return; }
      const at = b.get();
      let next = num(at) + dir * num(step);
      if (r) next = Math.min(num(r.hi), Math.max(num(r.lo), next));
      this.interp.run(() => b.set(at instanceof Dbl ? new Dbl(next) : next));
    };
    const blocked = (d: 1 | -1) => ctx.disabled || Boolean(b && r && (d > 0 ? num(b.get()) >= num(r.hi) : num(b.get()) <= num(r.lo)));
    const buttons = (
      <div className="sw-stepper" style={{ background: systemColor('systemGray5', ctx.dark), color: ctx.color }}>
        <button type="button" aria-label="Decrement" disabled={blocked(-1)} onClick={() => move(-1)}><svg viewBox="0 0 14 14" aria-hidden><path d="M1 7h12" /></svg></button><i />
        <button type="button" aria-label="Increment" disabled={blocked(1)} onClick={() => move(1)}><svg viewBox="0 0 14 14" aria-hidden><path d="M1 7h12M7 1v12" /></svg></button>
      </div>
    );
    if (ctx.styles.labelsHidden) return this.leaf(false, false, (st) => <div style={st}>{buttons}</div>);
    const label = this.labelBox(n, ctx, path);
    return this.leaf(true, false, (st) => <div className="sw-labelled" style={st}>{label.el({}, 'l')}{buttons}</div>);
  }
  private choices(n: Node, path: string) {
    const b = named(n.args, 'selection') as Binding;
    const options = this.flat(this.content(n), path).map((it) => ({ it, tag: this.tagOf(it), text: plainText(this.interp, it.node) }));
    const at = b.get();
    const same = (tag: any) => eq(tag, at) || hash(tag) === hash(at);
    const set = (i: number) => { this.event(`Pick ${options[i].text}`); this.interp.run(() => b.set(options[i].tag)); };
    return { options, same, set };
  }
  private picker(n: Node, ctx: Ctx, path: string): Box {
    const title = typeof positional(n.args)[0] === 'string' ? (positional(n.args)[0] as string) : '';
    const { options, same, set } = this.choices(n, path);
    const style = nameOf(ctx.styles.pickerStyle);
    const chosen = options.findIndex((o) => same(o.tag));
    if (style === 'segmented') {
      return this.leaf(true, false, (st) => <Segments label={title} at={chosen} glass={this.ios26} dark={ctx.dark} disabled={ctx.disabled} onPick={set} style={{ ...st, color: ctx.color }}
        options={options.map((o, k) => ({ key: o.it.path, content: this.view(o.it.node, { ...ctx, lines: 1, font: { size: 13, weight: k === chosen ? 600 : 500, line: 1.2 } }, o.it.path).el({}) }))} />);
    }
    if (style === 'wheel') {
      const look = { ...ctx, inList: false, lines: 1, color: systemColor('primary', ctx.dark), font: { size: 21, weight: 400, line: 1.2 } };
      return this.leaf(true, false, (st) => options.length ? <div style={st}><Wheels label={title}><Wheel label={title} count={options.length} at={Math.max(0, chosen)} disabled={ctx.disabled} text={(i) => options[i].text} render={(i) => options[i] && this.view(options[i].it.node, look, options[i].it.path).el({})} onPick={set} /></Wheels></div> : <div style={st} />);
    }
    if (style === 'inline') {
      return this.leaf(true, false, (st) => (
        <div style={st} role="radiogroup" aria-label={title}>
          {options.map((o, k) => (
            <button key={o.it.path} type="button" role="radio" aria-checked={k === chosen} disabled={ctx.disabled} className="sw-button" style={{ width: '100%', minHeight: 44, gap: 10, justifyContent: 'space-between', color: ctx.color }} onClick={() => set(k)}>
              {this.view(o.it.node, ctx, o.it.path).el({ minWidth: 0 })}{k === chosen && <span style={{ color: ctx.tint, flex: 'none' }}><Symbol name="checkmark" size={15} weight={600} /></span>}
            </button>
          ))}
        </div>
      ));
    }
    const select = <PickerMenu title={title} color={ctx.inList ? systemColor('secondary', ctx.dark) : ctx.tint} disabled={ctx.disabled} at={chosen} onPick={set}
      options={options.map((o) => ({ key: o.it.path, text: o.text, view: this.view(o.it.node, { ...ctx, inList: false, styles: {}, color: systemColor('primary', ctx.dark) }, o.it.path).el({ justifySelf: 'start' }) }))} />;
    return ctx.inList ? this.labelled(title, ctx, select, true) : this.leaf(false, false, (st) => <div style={st}>{select}</div>);
  }
  private tagOf(it: Item): any {
    for (let n: Node | undefined = it.node; n; n = n.child) if (n.kind === '.tag') return n.args[0].v;
    const m = /\[([snb])([^\[]*)\][^\[]*$/.exec(it.path);
    return m ? (m[1] === 'n' ? Number(m[2]) : m[1] === 'b' ? m[2] === 'true' : m[2]) : it.path;
  }
  private progress(n: Node, ctx: Ctx, title: string, path: string): Box {
    const custom = named(n.args, 'label') ?? named(n.args, '{}');
    const top = custom ? this.closure(custom, ctx, `${path}/label`).el({}) : title;
    const current = named(n.args, 'currentValueLabel');
    const value = named(n.args, 'value');
    if (value === undefined || value === null) return this.leaf(false, false, (st) => <div style={{ ...st, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: systemColor('secondary', ctx.dark), fontSize: 15 }}><div className="sw-spinner">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ transform: `rotate(${i * 45}deg)`, animationDelay: `${i / 8 - 1}s` }} />)}</div>{top}</div>);
    const r = named(n.args, 'in');
    const ratio = Math.max(0, Math.min(1, r ? (num(value) - num(r.lo)) / (num(r.hi) - num(r.lo)) : num(value) / num(named(n.args, 'total') ?? 1)));
    return this.leaf(true, false, (st) => <div style={{ ...st, fontSize: 15 }} role="progressbar" aria-valuenow={Math.round(ratio * 100)}>{top && <div style={{ marginBottom: 6 }}>{top}</div>}<div style={{ height: this.ios26 ? 6 : 4, borderRadius: 2, background: systemColor('systemGray5', ctx.dark), overflow: 'hidden' }}><div style={{ height: '100%', width: `${ratio * 100}%`, background: ctx.tint, borderRadius: 2, transition: 'width .2s' }} /></div>{current && <div style={{ marginTop: 5, fontSize: 12, color: systemColor('secondary', ctx.dark) }}>{this.closure(current, { ...ctx, font: textStyle('caption', ctx.scale), color: systemColor('secondary', ctx.dark) }, `${path}/current`).el({})}</div>}</div>);
  }
  private menuItem(it: Item, ctx: Ctx): ReactElement {
    if (it.node.kind === 'Divider') return <hr key={it.path} />;
    // A picker inside a menu lists its options there.
    const picker = baseImage(it.node);
    if (picker.kind === 'Picker') {
      const { options, same, set } = this.choices(picker, it.path);
      return <Fragment key={it.path}>{options.map((o, i) => (
        <button key={o.it.path} type="button" role="menuitemradio" aria-checked={same(o.tag)} className="sw-menuitem" onClick={() => set(i)}>
          <svg viewBox="0 0 16 16" aria-hidden>{same(o.tag) && <path d="m3 8.5 3.5 3.5L13 4.5" />}</svg>{this.view(o.it.node, { ...ctx, color: systemColor('primary', ctx.dark), font: textStyle('body', ctx.scale), inList: false, styles: {} }, o.it.path).el({ justifySelf: 'start' })}
        </button>
      ))}</Fragment>;
    }
    return <div key={it.path} className="sw-menuitem">{this.view(it.node, { ...ctx, menu: true, color: systemColor('primary', ctx.dark), tint: systemColor('primary', ctx.dark), inList: false, styles: {} }, it.path).el({ width: '100%', justifyItems: 'start' })}</div>;
  }

  // MARK: Collections

  private lazyGrid(n: Node, ctx: Ctx, path: string): Box {
    const tracks = ((named(n.args, 'columns') ?? named(n.args, 'rows') ?? []) as any[]).map((g) => {
      const size = g.args?.find((x: CallArg) => !x.label)?.v;
      const args: CallArg[] = size?.args ?? [];
      const min = num(named(args, 'minimum') ?? 10);
      return nameOf(size) === 'fixed' ? `${num(args[0].v)}px` : nameOf(size) === 'adaptive' ? `repeat(auto-fill, minmax(${min}px, 1fr))` : 'minmax(0, 1fr)';
    });
    const gap = num(named(n.args, 'spacing') ?? 8);
    const first = (named(n.args, 'columns') ?? [])[0];
    const colGap = num(named(first?.args ?? [], 'spacing') ?? 8);
    const rows = n.kind === 'LazyHGrid';
    const boxes = this.flat(this.content(n), path).map((it) => ({ it, b: this.view(it.node, { ...ctx, axis: undefined, edge: false }, it.path) }));
    return this.leaf(!rows, rows, (st) => <div style={{ ...st, display: 'grid', [rows ? 'gridTemplateRows' : 'gridTemplateColumns']: tracks.join(' '), gridAutoFlow: rows ? 'column' : undefined, rowGap: gap, columnGap: colGap }}>{boxes.map((x) => x.b.el(place(x.b, 'center', 'center'), x.it.path))}</div>);
  }
  private grid(n: Node, ctx: Ctx, path: string): Box {
    const rows = this.flat(this.content(n), path).map((it) => (it.node.kind === 'GridRow' ? this.flat(this.content(it.node), it.path) : [it]));
    const cols = Math.max(1, ...rows.map((r) => r.length));
    const at = alignment(named(n.args, 'alignment'));
    const cells = rows.flatMap((r) => r.map((it, i) => ({ it, b: this.view(it.node, { ...ctx, axis: undefined, edge: false }, it.path), span: r.length === 1 ? cols : i === r.length - 1 ? cols - i : 1 })));
    const h = cells.some((c) => c.b.h);
    return { h, v: cells.some((c) => c.b.v), el: (st, key) => (
      <div key={key} style={{ ...st, display: 'grid', gridTemplateColumns: `repeat(${cols}, ${h ? 'minmax(0,1fr)' : 'auto'})`, columnGap: num(named(n.args, 'horizontalSpacing') ?? 8), rowGap: num(named(n.args, 'verticalSpacing') ?? 8) }}>
        {cells.map((c) => c.b.el({ gridColumn: `span ${c.span}`, ...place(c.b, ...at) }, c.it.path))}
      </div>
    ) };
  }

  private list(n: Node, ctx: Ctx, path: string): Box {
    const style = nameOf(ctx.styles.listStyle);
    const plain = style === 'plain' || style === 'inset';
    if (ctx.nav && !plain) ctx.nav.grouped = true;
    const host = this.scrollHost(ctx);
    const data = positional(n.args)[0];
    const nodes = data !== undefined ? [new Node('ForEach', n.args)] : this.content(n);
    const bg = ctx.styles.scrollContentBackground === 'hidden' ? 'transparent' : systemColor(plain ? 'systemBackground' : 'systemGroupedBackground', ctx.dark);
    const cell = systemColor(plain ? 'systemBackground' : 'secondarySystemGroupedBackground', ctx.dark);
    const inner: Ctx = { ...ctx, inList: true, edge: false, axis: undefined, styles: { ...ctx.styles, listStyle: undefined } };
    const rows = (items: Item[]) => items.map((it, i) => {
      let del: any;
      let bgRow: string | undefined;
      let sep = i < items.length - 1;
      let insets: CSSProperties = { paddingBlock: this.ios26 ? 14 : 11, paddingInline: 16 };
      const actions: { label: ReactNode; color: string; run: () => void }[] = [];
      for (let x: Node | undefined = it.node; x; x = x.child) {
        if (x.kind === '.onDelete') del = x.args[0]?.v;
        if (x.kind === '.listRowBackground') bgRow = fill(x.args[0]?.v, ctx);
        if (x.kind === '.listRowSeparator' && nameOf(x.args[0]?.v) === 'hidden') sep = false;
        if (x.kind === '.listRowInsets' && x.args[0]?.v) insets = insetCss(x.args[0].v);
        if (x.kind === '.swipeActions') for (const s of this.flat(this.content(x), `${it.path}/swipe`)) {
          let tint: string | undefined;
          let btn: Node | undefined = s.node;
          while (btn?.kind.startsWith('.')) { if (btn.kind === '.tint') tint = color(btn.args[0].v, ctx); btn = btn.child; }
          if (btn?.kind !== 'Button') continue;
          const act = named(btn.args, 'action') ?? btn.args.find((q) => q.label === '{}')?.v;
          actions.push({ label: plainText(this.interp, btn), color: tint ?? systemColor(nameOf(named(btn.args, 'role')) === 'destructive' ? 'red' : 'gray', ctx.dark), run: () => this.act(act, [], `Swipe ${plainText(this.interp, btn!)}`) });
        }
      }
      if (del) actions.push({ label: 'Delete', color: systemColor('red', ctx.dark), run: () => this.act(del, [new SetVal([indexOf(it.node) ?? i])], 'Delete row') });
      const b = this.view(it.node, inner, it.path);
      const content = (
        <div className="sw-row" style={{ background: bgRow ?? cell, ...insets }}>
          {b.el({ width: b.h ? '100%' : undefined, maxWidth: '100%', justifySelf: 'start' }, 'c')}
          {sep && <i style={{ background: systemColor('separator', ctx.dark) }} />}
        </div>
      );
      return actions.length ? <SwipeRow key={it.path} actions={actions}>{content}</SwipeRow> : <div key={it.path}>{content}</div>;
    });
    const sections: ReactElement[] = [];
    let loose: Item[] = [];
    const small = { color: systemColor('secondary', ctx.dark), fontSize: 13 * ctx.scale, lineHeight: 1.35 };
    // iOS 26 headers keep their case and use a larger, heavier font.
    const heading = { size: this.ios26 ? 15 * ctx.scale : small.fontSize, weight: plain || this.ios26 ? 600 : 400, line: 1.35 };
    const add = (key: string, items: Item[], header?: Box, footer?: Box) => sections.push(
      <section key={key} style={{ margin: plain ? 0 : '0 16px 24px' }}>
        {header && header.el({ ...small, display: 'block', padding: plain ? '8px 16px' : '0 16px 7px', fontSize: heading.size, fontWeight: heading.weight, textTransform: plain || this.ios26 ? undefined : 'uppercase' })}
        <div style={{ borderRadius: plain ? 0 : this.ios26 ? 26 : 10, overflow: 'hidden' }}>{rows(items)}</div>
        {footer && footer.el({ ...small, display: 'block', padding: '7px 16px 0' })}
      </section>,
    );
    const flush = () => { if (loose.length) add(loose[0].path + 'g', loose); loose = []; };
    for (const it of this.flat(nodes, path)) {
      if (it.node.kind !== 'Section') { loose.push(it); continue; }
      flush();
      const t = positional(it.node.args)[0];
      const c = { ...inner, inList: false, color: small.color, font: { size: small.fontSize, weight: plain ? 600 : 400, line: 1.35 } };
      const head = typeof t === 'string' ? [new Node('Text', [{ v: t }])] : this.content(it.node, 'header');
      const foot = this.content(it.node, 'footer');
      add(it.path, this.flat(this.content(it.node), it.path), head.length ? this.group(head, { ...c, font: heading }, `${it.path}/h`) : undefined, foot.length ? this.group(foot, c, `${it.path}/f`) : undefined);
    }
    flush();
    // Full-screen lists scroll under the safe area while keeping their content clear of it.
    const top = ctx.edge && !ctx.nav ? ctx.safe.top : 0;
    const bottom = ctx.edge ? ctx.safe.bottom : 0;
    const bleed = { marginTop: -top, paddingTop: top + (plain ? 0 : ctx.nav ? 8 : 20), marginBottom: -bottom, paddingBottom: bottom };
    return this.leaf(true, true, (st) => <div className="sw-scroll sw-list" onScroll={host?.onScroll} style={{ ...st, overflowY: 'auto', background: bg, minHeight: 0, ...(host ? host.css() : bleed) }}>{host?.head()}{host && !plain && <div style={{ height: ctx.nav && !ctx.nav.hidden && (ctx.nav.inline || !ctx.nav.title) ? 18 : 8 }} />}{sections}</div>);
  }

  // MARK: Navigation

  private navigation(n: Node, ctx: Ctx, path: string): Box {
    const bound = named(n.args, 'path') as Binding | undefined;
    const stack: { link: string; value?: any }[] = bound ? (bound.get() as any[]).map((value) => ({ link: '', value })) : this.local.get(path) ?? [];
    const pop = (to = stack.length - 1) => { this.event('Back'); if (bound) this.interp.run(() => bound.set((bound.get() as any[]).slice(0, to))); else { this.local.set(path, stack.slice(0, to)); this.changed(); } };
    const links: Nav['links'] = new Map();
    const levels: { nav: Nav; box: Box; safe: Ctx['safe'] }[] = [];
    const outer = ctx.edge ? ctx.safe : { top: 0, bottom: 0 };
    const hasFooter = (nav: Nav) => nav.toolbar.some((t) => t.place === 'bottomBar') || Boolean(nav.search && !ctx.tabbed && this.ios26);
    const bar = this.ios26 ? 54 : 44;
    const isInline = (nav: Nav, i: number): boolean => Boolean(nav.inline || (i > 0 && nav.inline === undefined && levels[i - 1]?.nav.inline));
    const destinations: Nav['destinations'] = [];
    const level = (i: number, build: (c: Ctx, p: string) => Box): (typeof levels)[number] => {
      const nav: Nav = { toolbar: [], destinations, links, push: (link, value) => {
        if (bound && value !== undefined) this.interp.run(() => bound.set([...(bound.get() as any[]), value]));
        else { this.local.set(path, [...stack.slice(0, i), { link, value }]); this.changed(); }
      } };
      // Content runs under the bars, so they become part of its safe area. Getters,
      // because the title, toolbar and search are only known once the content has been built.
      const inline = () => isInline(nav, i);
      const safe = {
        get top() { return outer.top + (nav.hidden ? 0 : bar + (nav.title && !inline() && !nav.scroll ? 34 * ctx.scale * 1.2 + 11 : 0)); },
        get bottom() { return outer.bottom + (hasFooter(nav) ? bar + 2 : 0); },
      };
      const c: Ctx = { ...ctx, nav, safe, edge: true, env: { ...ctx.env, values: { ...ctx.env.values, dismiss: i ? native(() => pop(i - 1)) : ctx.env.values.dismiss } } };
      const box = build(c, `${path}#${i}`);
      return { nav, box, safe };
    };
    const root = named(n.args, 'root') ?? named(n.args, 'sidebar') ?? named(n.args, '{}');
    levels.push(level(0, (c, p) => this.closure(root, c, p)));
    stack.forEach((s, i) => {
      const dest = s.value !== undefined ? [...destinations].reverse().find((d) => this.interp.isType(s.value, { n: d.type }))?.build : undefined;
      const link = links.get(s.link);
      if (dest) levels.push(level(i + 1, (c, p) => this.closure(dest, c, p, [s.value])));
      else if (link) levels.push(level(i + 1, link));
    });
    const top = levels.at(-1)!;
    const below = levels.at(-2);
    const { nav } = top;
    const inline = nav.inline || (levels.length > 1 && nav.inline === undefined && Boolean(below?.nav.inline));
    return this.bars(levels, ctx, outer, inline, pop);
  }

  private search(nav: Nav, ctx: Ctx) {
    return <div className="sw-search" style={{ alignSelf: 'stretch', background: systemColor('systemGray5', ctx.dark), color: systemColor('secondary', ctx.dark) }}>{this.searchField(nav, ctx)}</div>;
  }
  private searchField(nav: Nav, ctx: Ctx) {
    return <><Symbol name="magnifyingglass" size={14} weight={400} /><Field value={String(nav.search!.text.get())} onChange={(v) => this.interp.run(() => nav.search!.text.set(v))} placeholder={nav.search!.prompt} style={{ flex: 1, color: systemColor('primary', ctx.dark), fontSize: 17 }} /></>;
  }
  /** Content fills the screen and runs under the bars, which float on glass from iOS 26 and blur when scrolled before that. */
  private bars(levels: { nav: Nav; box: Box; safe: Ctx['safe'] }[], ctx: Ctx, outer: { top: number; bottom: number }, inline: boolean, pop: () => void): Box {
    const { nav, box, safe } = levels.at(-1)!;
    const below = levels.at(-2);
    const classic = !this.ios26;
    const pill = (key: string, children: ReactNode, o: { cls?: string; tint?: string } = {}) => classic ? <div key={key} className="lg-bar" style={{ color: ctx.tint }}>{children}</div> : (
      <div key={key} className={this.lg(ctx, ` lg-interactive lg-bar${o.cls ?? ''}`)} style={{ color: o.tint ? '#fff' : systemColor('primary', ctx.dark) }}>{children}<Surface tint={o.tint} /></div>
    );
    const groups = (...places: string[]) => {
      const out: ReactNode[] = [];
      let run: ReactElement[] = [];
      let kind = '';
      const flush = () => { if (run.length) out.push(pill(`g${out.length}`, run)); run = []; };
      nav.toolbar.forEach((t, i) => {
        if (!places.includes(t.place)) return;
        // Cancel and confirm buttons always get glass of their own.
        const solo = /^(confirm|cancel)/.test(t.place);
        if (t.gap || t.own || solo || kind !== t.place) flush();
        kind = t.place;
        if (t.gap) { if (places[0] === 'bottomBar') out.push(<span key={`s${i}`} style={{ flex: 1 }} />); return; }
        if (t.own) { out.push(t.box.el({}, `o${i}`)); return; }
        run.push(t.box.el({}, String(i)));
        if (solo) flush();
      });
      flush();
      return out;
    };
    const middle = nav.toolbar.filter((t) => t.place === 'principal').map((t, i) => t.box.el({}, String(i)));
    const leading = groups('topBarLeading', 'navigationBarLeading', 'cancellationAction', 'navigation');
    const trailing = groups('automatic', 'topBarTrailing', 'navigationBarTrailing', 'primaryAction', 'confirmationAction');
    const footer = groups('bottomBar');
    const search = nav.search && !ctx.tabbed && !classic;
    const bg = systemColor(nav.grouped ? 'systemGroupedBackground' : 'systemBackground', ctx.dark);
    const title = nav.title && <h1 className="sw-title" style={{ fontSize: 34 * ctx.scale }}>{nav.title}</h1>;
    // Each page gets its own key, so nothing such as the scrolled title carries over to the next one.
    return { h: true, v: true, el: (st, key) => (
      <div key={`${key ?? ''}:${levels.length}`} className={`lg-nav${classic ? ' classic' : ''}${ctx.dark ? ' lg-dark' : ''}${levels.length > 1 ? ' sw-push' : ''}`} style={{ ...st, '--lg-page': bg, background: this.ios26 && ctx.sheet && ctx.sheet.detent !== LARGE_SHEET && !nav.grouped ? 'transparent' : bg, marginTop: -outer.top, marginBottom: -outer.bottom } as CSSProperties}>
        <div style={{ ...cellGrid, position: 'absolute', inset: 0, paddingTop: safe.top, paddingBottom: safe.bottom }}>{box.el(place(box, 'center', 'center'), 'body')}</div>
        {!nav.hidden && (
          <header className="lg-header" style={{ paddingTop: outer.top }}>
            <div>
              <div>{below && !nav.hideBack && pill('back', <button type="button" className="sw-button" aria-label={below.nav.title ?? 'Back'} style={classic ? { gap: 3, color: ctx.tint } : { width: 44, height: 44, justifyContent: 'center' }} onClick={() => pop()}><span className="sw-mirror" style={{ display: 'flex' }}><Symbol name="chevron.left" size={19} weight={600} /></span>{classic && (below.nav.title ?? 'Back')}</button>, { cls: ' lg-back' })}{leading}</div>
              {middle.length ? <strong>{middle}</strong> : <strong data-collapsed={!inline || undefined} aria-hidden={!inline || undefined}>{inline || nav.scroll ? nav.title : ''}</strong>}
              <div>{trailing}</div>
            </div>
            {!inline && !nav.scroll && title}
          </header>
        )}
        {(footer.length > 0 || search) && <footer className="lg-footer" style={classic ? { paddingBottom: outer.bottom } : { bottom: Math.max(outer.bottom - 8, 8) }}>{search && pill('search', this.searchField(nav, ctx), { cls: ' lg-search' })}{footer}</footer>}
      </div>
    ) };
  }

  private tabs(n: Node, ctx: Ctx, path: string): Box {
    const sel = named(n.args, 'selection') as Binding | undefined;
    const items = this.flat(this.content(n), path).map((it, i) => {
      let label: Node[] = [];
      let badge: any;
      for (let x: Node | undefined = it.node; x; x = x.child) {
        if (x.kind === '.tabItem') label = this.interp.build(x.args[0].v);
        if (x.kind === '.badge') badge = x.args[0]?.v;
        if (x.kind === 'Tab') {
          this.has('Tab', 18);
          label = [new Node('Label', nameOf(named(x.args, 'role')) === 'search' && named(x.args, 'systemImage') === undefined ? [{ v: 'Search' }, { label: 'systemImage', v: 'magnifyingglass' }] : x.args)];
        }
      }
      const value = it.node.kind === 'Tab' ? named(it.node.args, 'value') : undefined;
      return { it, label, badge, tag: value ?? (sel ? this.tagOf(it) : i) };
    });
    const current = sel ? sel.get() : this.local.get(path) ?? 0;
    const at = Math.max(0, items.findIndex((t) => eq(t.tag, current) || hash(t.tag) === hash(current)));
    const pick = (i: number) => {
      this.event(`Select tab ${i + 1}`);
      // Tapping the current tab goes back to its first screen.
      if (i === at) { let moved = false; for (const [k, v] of this.local) if (k.startsWith(items[i].it.path) && Array.isArray(v) && v.length) { this.local.delete(k); moved = true; } if (moved) this.changed(); return; }
      if (sel) this.interp.run(() => sel.set(items[i].tag)); else { this.local.set(path, i); this.changed(); }
    };
    const paged = nameOf(ctx.styles.tabViewStyle) === 'page';
    if (paged) {
      const boxes = items.map((t) => this.view(t.it.node, { ...ctx, edge: false, axis: undefined }, t.it.path));
      return this.leaf(true, true, (st) => (
        <div style={{ ...st, position: 'relative', minHeight: 0, display: 'grid' }}>
          <div className="sw-pages" onScrollEnd={(e) => { const i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth); if (i !== at) pick(i); }}>{boxes.map((b, i) => <div key={items[i].it.path} style={cellGrid}>{b.el(place(b, 'center', 'center'))}</div>)}</div>
          <div className="sw-dots">{items.map((t, i) => <i key={t.it.path} style={{ opacity: i === at ? 1 : 0.3, background: ctx.color }} />)}</div>
        </div>
      ));
    }
    if (this.ios26) return this.glassTabs(items, at, pick, ctx, path);
    const { top, bottom } = ctx.edge ? ctx.safe : { top: 0, bottom: 0 };
    const safe = { top, bottom: bottom + 49 };
    const b = items[at] ? this.view(items[at].it.node, { ...ctx, axis: undefined, tabbed: true, edge: true, safe }, items[at].it.path) : this.view(new Node('EmptyView', []), ctx, path);
    return this.leaf(true, true, (st) => (
      <div style={{ ...st, position: 'relative', minHeight: 0, marginTop: -top, marginBottom: -bottom }}>
        <div style={{ ...cellGrid, position: 'absolute', inset: 0, paddingTop: safe.top, paddingBottom: safe.bottom }}>{b.el(place(b, 'center', 'center'), items[at]?.it.path)}</div>
        <nav className="sw-tabs" role="tablist" style={{ paddingBottom: bottom, background: ctx.dark ? 'rgba(22,22,22,.8)' : 'rgba(249,249,249,.8)', borderTop: `0.5px solid ${systemColor('separator', ctx.dark)}` }}>
          {items.map((t, i) => {
            const c = i === at ? ctx.tint : systemColor('gray', ctx.dark);
            const label = t.label.flatMap((l) => (l.kind === 'Label' ? [tabIcon(named(l.args, 'systemImage')), new Node('Text', [{ v: positional(l.args)[0] }])] : l.kind === 'Group' ? this.content(l) : [l]));
            return (
              <button key={t.it.path} type="button" role="tab" aria-selected={i === at} style={{ color: c }} {...tapped(() => pick(i))}>
                {label.map((l, k) => this.view(l, { ...ctx, color: c, inList: false, font: { size: l.kind === 'Image' ? 21 : 10, weight: 500, line: 1.2 } }, `${t.it.path}/tab${k}`).el({}, String(k)))}
                {t.badge !== undefined && num(t.badge) !== 0 && <b>{describe(this.interp, t.badge)}</b>}
              </button>
            );
          })}
        </nav>
      </div>
    ));
  }

  /** iOS 26 tab bar: a glass capsule floating above the content, with search split off to the right. */
  private glassTabs(items: { it: Item; label: Node[]; badge: any }[], at: number, pick: (i: number) => void, ctx: Ctx, path: string): Box {
    const { top, bottom } = ctx.edge ? ctx.safe : { top: 0, bottom: 0 };
    const lift = Math.max(bottom - 13, 12);
    const accessory = ctx.styles.accessory;
    const minimize = ctx.styles.minimize === 'onScrollDown' || ctx.styles.minimize === 'onScrollUp' ? ctx.styles.minimize : undefined;
    const safe = { top, bottom: lift + 62 + (accessory ? 56 : 0) };
    const isSearch = (i: number) => items[i].it.node.kind === 'Tab' && nameOf(named(items[i].it.node.args, 'role')) === 'search';
    // A search tab takes its page's search field down into the bar (iOS 26).
    let search: Nav['search'];
    const inner = { ...ctx, axis: undefined, tabbed: true, edge: true, safe, styles: { ...ctx.styles, accessory: undefined, minimize: undefined }, takeSearch: isSearch(at) ? (s: NonNullable<Nav['search']>) => { search = s; } : undefined };
    const b = items[at] ? this.view(items[at].it.node, inner, items[at].it.path) : this.view(new Node('EmptyView', []), ctx, path);
    const all = items.map((_, i) => i);
    const main = all.filter((i) => !isSearch(i));
    const extra = all.filter(isSearch);
    if (!isSearch(at)) this.local.set(`${path}#main`, at);
    const button = (i: number, solo: boolean) => {
      const t = items[i];
      const c = i === at ? ctx.tint : systemColor('primary', ctx.dark);
      const label = t.label.flatMap((l) => (l.kind === 'Label' ? [tabIcon(named(l.args, 'systemImage')), new Node('Text', [{ v: positional(l.args)[0] }])] : l.kind === 'Group' ? this.content(l) : [l])).filter((l) => !solo || l.kind === 'Image');
      const content = <>
        {label.map((l, k) => this.view(l, { ...ctx, color: c, inList: false, lines: 1, font: { size: l.kind === 'Image' ? 21 : 10, weight: 600, line: 1.2 } }, `${t.it.path}/tab${k}`).el({ maxWidth: '100%' }, String(k)))}
        {t.badge !== undefined && num(t.badge) !== 0 && <b>{describe(this.interp, t.badge)}</b>}
      </>;
      return { key: t.it.path, color: c, content, name: label.filter((l) => l.kind === 'Text').map((l) => plainText(this.interp, l)).join(' ') || undefined };
    };
    const chosen = main.indexOf(at);
    const back = main.includes(this.local.get(`${path}#main`)) ? this.local.get(`${path}#main`) : main[0];
    const extraBox = accessory ? this.closure(accessory, { ...ctx, edge: false, axis: undefined, inList: false, bar: true, styles: { ...ctx.styles, accessory: undefined, minimize: undefined } }, `${path}/accessory`) : null;
    return this.leaf(true, true, (st) => (
      <TabArea style={{ ...st, position: 'relative', minHeight: 0, marginTop: -top, marginBottom: -bottom, '--lift': `${lift}px`, '--right': `${extra.length && !search ? 83 : 21}px` } as CSSProperties} minimize={search ? undefined : minimize}>
        <div style={{ ...cellGrid, position: 'absolute', inset: 0, paddingTop: safe.top, paddingBottom: safe.bottom }}>{b.el(place(b, 'center', 'center'), items[at]?.it.path)}</div>
        {extraBox && !search && <div className={this.lg(ctx, ' lg-interactive sw-accessory')} role="region" aria-label="Accessory"><Surface /><div style={{ ...cellGrid, flex: 1, minWidth: 0 }}>{extraBox.el(place(extraBox, 'center', 'center'))}</div></div>}
        {search ? (
          <nav className="lg-tabs sw-searchbar" style={{ bottom: lift }}>
            <div className={this.lg(ctx, ' lg-interactive lg-tabbar')}><button type="button" role="tab" aria-selected={false} aria-label={plainText(this.interp, items[back].label[0] ?? new Node('Text', [{ v: 'Back' }]))} className="lg-tabsearch" style={{ color: systemColor('primary', ctx.dark) }} {...tapped(() => pick(back))}>{button(back, true).content}</button><Surface shape={new Implicit('circle')} /></div>
            <div className={this.lg(ctx, ' sw-searchfield')} style={{ color: systemColor('secondary', ctx.dark) }}><Surface />{this.searchField({ search } as Nav, ctx)}{String(search.text.get()) !== '' && <button type="button" aria-label="Clear Text" onClick={() => this.interp.run(() => search!.text.set(''))}><Symbol name="xmark.circle.fill" size={17} weight={400} /></button>}</div>
          </nav>
        ) : (
          <nav className="lg-tabs" role="tablist" data-split={extra.length > 0 || undefined} style={{ bottom: lift }}>
            <GlassTabBar className={this.lg(ctx, ' lg-interactive lg-tabbar')} tint={ctx.tint} ink={systemColor('primary', ctx.dark)} at={chosen} onPick={(i) => pick(main[i])} surface={<Surface />} lens={<Surface clear thin />} tabs={main.map((i) => button(i, false))} />
            {extra.map((i) => { const t = button(i, true); return <div key={t.key} className={this.lg(ctx, ' lg-interactive lg-tabbar')}><button type="button" role="tab" aria-selected={i === at} aria-label="Search" className="lg-tabsearch" style={{ color: t.color }} {...tapped(() => pick(i))}>{t.content}</button><Surface shape={new Implicit('circle')} /></div>; })}
          </nav>
        )}
      </TabArea>
    ));
  }

  // MARK: Modifiers

  /** Modifiers that only change the environment of their content. */
  private environment(n: Node, ctx: Ctx): Ctx | null {
    const a = n.args;
    const v = a[0]?.v;
    const on = v !== false;
    const over = (f: Partial<FontSpec>): Ctx => ({ ...ctx, font: { ...ctx.font, ...f }, fontOver: { ...ctx.fontOver, ...f } });
    const style = (name: string, value: any = v): Ctx => ({ ...ctx, styles: { ...ctx.styles, [name]: value } });
    switch (n.kind) {
      case '.font': return { ...ctx, font: { ...((v && font(v, ctx.scale)) || ctx.font), ...ctx.fontOver } };
      case '.fontWeight': return over({ weight: weight(v) });
      case '.fontDesign': return over({ family: design(v) });
      case '.bold': return on ? over({ weight: 700 }) : ctx;
      case '.italic': return on ? over({ italic: true }) : ctx;
      case '.monospaced': return over({ family: design(new Implicit('monospaced')) });
      case '.monospacedDigit': return over({ tabular: true });
      case '.foregroundStyle': case '.foregroundColor': {
        const flat = color(v, ctx);
        if (flat || v === null) return { ...ctx, color: flat ?? ctx.color };
        return { ...ctx, text: { ...ctx.text, background: fill(v, ctx), WebkitBackgroundClip: 'text', color: 'transparent' }, color: color(firstStop(v), ctx) ?? ctx.color };
      }
      case '.tint': case '.accentColor': return v ? { ...ctx, tint: color(v, ctx) ?? ctx.tint, styles: { ...ctx.styles, tinted: true } } : ctx;
      case '.underline': return on ? { ...ctx, text: { ...ctx.text, textDecoration: 'underline' } } : ctx;
      case '.strikethrough': return on ? { ...ctx, text: { ...ctx.text, textDecoration: 'line-through' } } : ctx;
      case '.kerning': case '.tracking': return { ...ctx, text: { ...ctx.text, letterSpacing: num(v) } };
      case '.textCase': return { ...ctx, text: { ...ctx.text, textTransform: (nameOf(v) || 'none') as 'uppercase' } };
      case '.lineSpacing': return { ...ctx, font: { ...ctx.font, line: ctx.font.line + num(v) / ctx.font.size } };
      case '.lineLimit': return { ...ctx, lines: v === null ? undefined : isNum(v) ? num(v) : num(v?.hi ?? 1) };
      case '.multilineTextAlignment': return { ...ctx, align: side(v) };
      case '.truncationMode': case '.minimumScaleFactor': return ctx;
      case '.imageScale': return { ...ctx, imageScale: { small: 0.8, large: 1.3 }[nameOf(v)] ?? 1 };
      case '.disabled': return { ...ctx, disabled: ctx.disabled || Boolean(v), env: { ...ctx.env, values: { ...ctx.env.values, isEnabled: !(ctx.disabled || v) } } };
      case '.buttonStyle': case '.listStyle': case '.pickerStyle': case '.datePickerStyle': case '.textFieldStyle': case '.toggleStyle': case '.progressViewStyle': case '.tabViewStyle': case '.labelStyle': case '.controlSize': case '.buttonBorderShape': case '.keyboardType':
        return style(n.kind.slice(1));
      case '.scrollContentBackground': return style('scrollContentBackground', nameOf(v));
      case '.labelsHidden': return style('labelsHidden', true);
      case '.onSubmit': return { ...ctx, submit: named(a, '{}') ?? v };
      case '.productViewStyle': return { ...ctx, env: { ...ctx.env, values: { ...ctx.env.values, productViewStyle: nameOf(v) } } };
      case '.onInAppPurchaseStart': return { ...ctx, env: { ...ctx.env, values: { ...ctx.env.values, _purchaseStart: named(a, '{}') ?? v } } };
      case '.onInAppPurchaseCompletion': return { ...ctx, env: { ...ctx.env, values: { ...ctx.env.values, _purchaseDone: named(a, '{}') ?? v } } };
      case '.environmentObject': return { ...ctx, env: { ...ctx.env, objects: { ...ctx.env.objects, [v.t]: v } } };
      case '.environment': {
        if (!(v instanceof KeyPath)) return { ...ctx, env: { ...ctx.env, objects: { ...ctx.env.objects, [v.t]: v } } };
        const name = v.path[0];
        const value = a[1].v;
        let key = name;
        // Custom keys are written through `self[Key.self] = newValue` in their setter.
        const d = this.interp.info('EnvironmentValues')?.computed.get(name);
        const set = JSON.stringify(d?.set?.body ?? d?.get ?? '');
        const custom = /"base":\{"k":"id","name":"(\w+)"/.exec(set)?.[1];
        if (custom && custom !== 'self') key = `key:${custom}`;
        const next = { ...ctx, env: { ...ctx.env, values: { ...ctx.env.values, [key]: value } } };
        return name === 'colorScheme' ? this.scheme(next, nameOf(value) === 'dark') : next;
      }
      case '.focused': {
        const b = v as Binding;
        const target = named(a, 'equals');
        return { ...ctx, focus: target === undefined ? { get: () => Boolean(b.get()), set: (f) => b.set(f) } : { get: () => eq(b.get(), target), set: (f) => { if (f) b.set(target); else if (eq(b.get(), target)) b.set(null); } } };
      }
    }
    return null;
  }
  private scheme(ctx: Ctx, dark: boolean): Ctx {
    return { ...ctx, dark, color: systemColor('primary', dark), env: { ...ctx.env, values: { ...ctx.env.values, colorScheme: new Implicit(dark ? 'dark' : 'light') } } };
  }

  private modifier(n: Node, ctx: Ctx, path: string): Box {
    const a = n.args;
    const v = a[0]?.v;
    const child = n.child!;
    if (['.fill', '.stroke', '.strokeBorder', '.trim'].includes(n.kind)) return this.shape(n, ctx);
    const env = this.environment(n, ctx);
    const key = n.kind === '.environment' && v instanceof KeyPath ? v.path[0] : '';
    if (env && key === 'layoutDirection') {
      const b = this.view(child, env, path);
      return { ...b, el: (style, k) => <div key={k} dir={nameOf(a[1].v) === 'rightToLeft' ? 'rtl' : 'ltr'} style={{ ...cellGrid, ...style }}>{b.el(place(b, 'center', 'center'), 'c')}</div> };
    }
    if (env && key === 'locale') {
      const id = a[1].v instanceof Struct ? a[1].v.f.identifier : named(a[1].v?.args ?? [], 'identifier');
      const before = this.interp.locale;
      if (typeof id === 'string') this.interp.locale = id.replace(/_/g, '-');
      try { return this.view(child, env, path); } finally { this.interp.locale = before; }
    }
    if (env) return this.view(child, env, path);
    const opt = (l: string) => { const x = named(a, l); return x === undefined || x === null ? undefined : num(x); };
    const inner = (over: Partial<Ctx> = {}) => this.view(child, { ...ctx, ...over }, path);
    const builder = () => named(a, 'content') ?? a.filter((x) => x.v instanceof Closure).at(-1)?.v;
    const layer = (b: Box, at: [Align, Align], behind: boolean) => <div key={behind ? 'bg' : 'ov'} style={{ position: 'absolute', inset: 0, ...cellGrid, zIndex: behind ? -1 : undefined, pointerEvents: 'none' }}>{b.el({ ...place(b, ...at), ...(behind ? {} : { pointerEvents: 'auto' }) })}</div>;

    switch (n.kind) {
      // Layout
      case '.padding': {
        const insets = v instanceof Node && v.kind === 'EdgeInsets' ? insetCss(v) : null;
        const amount = num(isNum(v) ? v : a[1]?.v ?? 16);
        const e = isNum(v) || v === undefined ? { t: true, r: true, b: true, l: true } : edges(v);
        return this.wrap(inner({ edge: false }), insets ?? logical(amount < 0 ? 'margin' : 'padding', [e.t, e.r, e.b, e.l].map((x) => (x ? amount : 0))));
      }
      case '.frame': {
        const [w, h, mw, mh] = ['width', 'height', 'maxWidth', 'maxHeight'].map(opt);
        // A fixed or limited size bounds what is inside, even within a scroll view.
        const bounded = (ctx.free === 'v' && (h !== undefined || (mh !== undefined && Number.isFinite(mh)))) || (ctx.free === 'h' && (w !== undefined || (mw !== undefined && Number.isFinite(mw))));
        const b = inner({ edge: false, axis: undefined, ...(bounded ? { free: undefined } : {}) });
        const css: CSSProperties = { minWidth: opt('minWidth'), minHeight: opt('minHeight') };
        if (w !== undefined) Object.assign(css, { width: w, minWidth: w, maxWidth: w, flexShrink: 0 });
        if (h !== undefined) Object.assign(css, { height: h, minHeight: h, flexShrink: 0 });
        if (mw !== undefined && Number.isFinite(mw)) css.maxWidth = mw;
        if (mh !== undefined && Number.isFinite(mh)) css.maxHeight = mh;
        const full = { ...b, h: b.h || false, v: b.v || false };
        const box = this.wrap(full, css, { h: w !== undefined ? false : mw !== undefined ? mw === Infinity || b.h : b.h, v: h !== undefined ? false : mh !== undefined ? mh === Infinity || b.v : b.v }, alignment(named(a, 'alignment')));
        // A fixed height on an otherwise flexible axis must not be stretched by the parent.
        return { ...box, el: (st, key) => box.el({ ...st, ...(w !== undefined && st.alignSelf === 'stretch' && st.flex ? { alignSelf: undefined } : {}) }, key) };
      }
      case '.fixedSize': { const h = named(a, 'horizontal') ?? true; const b = inner({ lines: undefined }); return { h: h ? false : b.h, v: false, el: (st, key) => b.el({ ...st, ...(h ? { whiteSpace: 'nowrap', flexShrink: 0, maxWidth: 'none' } : {}) }, key) }; }
      case '.offset': { const [x, y] = v instanceof Struct ? sizeOf(v) : [opt('x') ?? 0, opt('y') ?? 0]; return this.wrap(inner(), { transform: `translate(${x}px, ${y}px)` }); }
      case '.position': { const b = inner(); return this.leaf(true, true, (st) => <div style={{ ...st, position: 'relative' }}><div style={{ position: 'absolute', left: opt('x') ?? (v?.f ? num(v.f.x) : 0), top: opt('y') ?? (v?.f ? num(v.f.y) : 0), transform: 'translate(-50%,-50%)' }}>{b.el({})}</div></div>); }
      case '.zIndex': return this.wrap(inner(), { zIndex: num(v), position: 'relative' });
      case '.resizable': return this.image(baseImage(child), ctx, true);
      case '.scaledToFit': case '.scaledToFill': case '.aspectRatio': {
        const contain = n.kind === '.scaledToFit' || (n.kind === '.aspectRatio' && nameOf(named(a, 'contentMode')) !== 'fill');
        const img = baseImage(child);
        if (img.kind === 'Image' && chainHas(child, '.resizable')) {
          const b = this.image(img, ctx, true, contain ? 'contain' : 'cover');
          return { ...this.wrap(b, { overflow: contain ? undefined : 'hidden' }), fit: contain && n.kind !== '.aspectRatio' };
        }
        const ratio = isNum(v) ? num(v) : v instanceof Struct ? sizeOf(v)[0] / sizeOf(v)[1] : chainHas(child, '.resizable') || child.kind === 'Circle' ? 1 : undefined;
        const b = inner({ edge: false });
        if (!ratio) return b;
        return this.leaf(true, false, (st) => <div style={{ ...st, aspectRatio: String(ratio), maxHeight: '100%', ...cellGrid }}>{b.el(place(b, 'center', 'center'))}</div>);
      }
      case '.ignoresSafeArea': case '.edgesIgnoringSafeArea': {
        const e = a.length ? edges(named(a, 'edges') ?? v) : { t: true, b: true, l: true, r: true };
        const { top, bottom } = ctx.safe;
        // A scroll view under bars lets its content start at the screen's edge, while the large title keeps its place over it.
        if (ctx.edge && ['ScrollView', 'List', 'Form'].includes(baseImage(child).kind)) return inner({ bleed: { t: e.t, b: e.b } });
        return this.wrap(inner(), ctx.edge ? { marginTop: e.t ? -top : 0, marginBottom: e.b ? -bottom : 0 } : {}, {});
      }
      case '.safeAreaInset': {
        const b = inner();
        const isTop = nameOf(named(a, 'edge')) === 'top';
        const bar = this.closure(builder(), { ...ctx, edge: false, dock: ctx.edge && !isTop ? ctx.safe.bottom : undefined }, `${path}/inset`);
        const bar1 = bar.el({ flex: 'none', alignSelf: bar.h ? 'stretch' : 'center' }, 'bar');
        return { h: b.h, v: b.v, el: (st, key) => <div key={key} style={{ ...st, display: 'flex', flexDirection: 'column' }}>{isTop && bar1}{b.el({ flex: b.v ? '1 1 0' : 'none', minHeight: 0, alignSelf: b.h ? 'stretch' : 'center' }, 'c')}{!isTop && bar1}</div> };
      }

      // Appearance
      case '.background': case '.overlay': case '.containerBackground': {
        const behind = n.kind !== '.overlay';
        const at = alignment(named(a, 'alignment'));
        const b = inner({ dock: undefined });
        const css = { position: 'relative', isolation: 'isolate' } as CSSProperties;
        const isBuilder = v instanceof Closure || named(a, 'content') || a[0]?.label === 'alignment';
        const flat = !isBuilder && behind ? (v === undefined ? systemColor('systemBackground', ctx.dark) : fill(v, ctx)) : undefined;
        if (flat) {
          const shape = named(a, 'in');
          const blur = isMaterial(v) ? { backdropFilter: 'blur(20px) saturate(1.6)' } : {};
          if (this.ownShape(shape)) return this.wrap(b, css, {}, ['center', 'center'], this.shape(new Node('.fill', [{ v: v ?? new Implicit('background') }], this.interp.toNode(shape)), ctx).el({ position: 'absolute', inset: 0, zIndex: -1 }, 'bg'));
          if (shape) return this.wrap(b, css, {}, ['center', 'center'], <div key="bg" style={{ position: 'absolute', inset: 0, zIndex: -1, background: flat, ...blur, ...this.clip(shape) }} />);
          if (ctx.dock && b.h) return this.wrap(b, css, {}, ['center', 'center'], <div key="bg" style={{ position: 'absolute', inset: `0 0 ${-ctx.dock}px`, zIndex: -1, background: flat, ...blur }} />);
          if (ctx.edge && b.h && b.v) { const { top, bottom } = ctx.safe; return this.wrap(b, css, {}, ['center', 'center'], <div key="bg" style={{ position: 'absolute', inset: `${-top}px 0 ${-bottom}px`, zIndex: -1, background: flat, ...blur }} />); }
          return this.wrap(b, { ...css, background: flat, ...blur });
        }
        const over = isBuilder ? this.closure(builder(), { ...ctx, edge: ctx.edge && b.h && b.v, axis: undefined }, `${path}/${behind ? 'bg' : 'ov'}`) : this.group(this.interp.toNodes(v), { ...ctx, axis: undefined, edge: ctx.edge && b.h && b.v }, `${path}/${behind ? 'bg' : 'ov'}`);
        return this.wrap(b, css, {}, ['center', 'center'], layer(over, at, behind));
      }
      case '.glassEffect': {
        const g = readGlass(positional(a)[0]);
        if (!this.has('.glassEffect', 26) || g.identity) return inner();
        return this.glass(inner({ edge: false }), ctx, { shape: named(a, 'in'), tint: g.tint && color(g.tint, ctx), clear: g.clear, interactive: g.interactive });
      }
      case '.opacity': return this.wrap(inner(), { opacity: num(v) });
      case '.hidden': return this.wrap(inner(), { visibility: 'hidden' });
      case '.cornerRadius': return this.wrap(inner({ edge: false }), { borderRadius: num(v), overflow: 'hidden' });
      case '.clipShape':
        if (this.ownShape(v)) { const b = inner({ edge: false }); return { ...b, el: (st, key) => <Clipped key={key} style={{ ...cellGrid, ...st }} path={(w, h) => this.shapePath(this.interp.toNode(v), w, h, 0, 0)}>{b.el(place(b, 'center', 'center'))}</Clipped> }; }
        return this.wrap(inner({ edge: false }), this.clip(v));
      case '.clipped': return this.wrap(inner({ edge: false }), { overflow: 'hidden' });
      case '.mask': {
        const b = inner();
        const maskFn = builder() ?? named(a, 'mask');
        const m = maskFn instanceof Closure ? this.closure(maskFn, { ...ctx, axis: undefined, edge: false }, `${path}/mask`) : this.group(this.interp.toNodes(v), { ...ctx, axis: undefined, edge: false }, `${path}/mask`);
        const at = alignment(named(a, 'alignment'));
        return { ...b, el: (st, key) => <Masked key={key} style={{ ...cellGrid, ...st }} mask={m.el(place(m, ...at))}>{b.el(place(b, 'center', 'center'))}</Masked> };
      }
      case '.border': return this.wrap(inner({ edge: false }), { boxShadow: `inset 0 0 0 ${num(named(a, 'width') ?? a[1]?.v ?? 1)}px ${color(v, ctx)}` });
      case '.shadow': return this.wrap(inner(), { filter: `drop-shadow(${opt('x') ?? 0}px ${opt('y') ?? 0}px ${opt('radius') ?? 0}px ${color(named(a, 'color'), ctx) ?? 'rgba(0,0,0,.33)'})` });
      case '.blur': return this.wrap(inner(), { filter: `blur(${opt('radius') ?? 0}px)` });
      case '.grayscale': return this.wrap(inner(), { filter: `grayscale(${num(v)})` });
      case '.brightness': return this.wrap(inner(), { filter: `brightness(${1 + num(v)})` });
      case '.contrast': return this.wrap(inner(), { filter: `contrast(${num(v)})` });
      case '.saturation': return this.wrap(inner(), { filter: `saturate(${num(v)})` });
      case '.hueRotation': return this.wrap(inner(), { filter: `hue-rotate(${angle(v)}deg)` });
      case '.rotationEffect': return this.wrap(inner(), { transform: `rotate(${angle(v)}deg)`, transformOrigin: origin(named(a, 'anchor')) });
      case '.rotation3DEffect': { const ax = named(a, 'axis')?.items?.map(num) ?? [0, 1, 0]; return this.wrap(inner(), { transform: `perspective(600px) rotate3d(${ax.join()}, ${angle(v)}deg)` }); }
      case '.scaleEffect': return this.wrap(inner(), { transform: isNum(v) ? `scale(${num(v)})` : `scale(${opt('x') ?? 1}, ${opt('y') ?? 1})`, transformOrigin: origin(named(a, 'anchor')) });
      case '.preferredColorScheme': if (v) this.preferred = nameOf(v) === 'dark'; return this.view(child, v ? this.scheme(ctx, nameOf(v) === 'dark') : ctx, path);
      case '.animation': {
        const t = transition(v);
        const b = inner();
        return t ? { ...b, el: (st, key) => <div key={key} className="sw-anim" style={{ ...cellGrid, ...st, '--t': t } as CSSProperties}>{b.el(place(b, 'center', 'center'))}</div> } : b;
      }

      // Interaction
      case '.onTapGesture': return this.gestures(inner(), { onTap: () => this.act(named(a, 'perform') ?? named(a, '{}'), [], 'Tap'), taps: opt('count') ?? 1 });
      case '.onLongPressGesture': return this.gestures(inner(), { onLongPress: () => this.act(named(a, 'perform') ?? named(a, '{}'), [], 'Long press'), holdMs: (opt('minimumDuration') ?? 0.5) * 1000 });
      case '.gesture': case '.simultaneousGesture': case '.highPriorityGesture': return this.gesture(inner(), v, path);
      case '.onAppear': case '.task': case '.onDisappear': {
        const fn = named(a, 'perform') ?? a.at(-1)?.v;
        const b = inner();
        const run = () => { if (!(fn instanceof Closure)) return; if (n.kind === '.task') this.interp.callAsync(fn, []).catch((e) => this.interp.report(e)); else this.act(fn); };
        return { ...b, el: (st, key) => <Lifecycle key={key} style={{ ...cellGrid, ...st }} {...(n.kind === '.onDisappear' ? { onDisappear: run } : { onAppear: run })}>{b.el(place(b, 'center', 'center'))}</Lifecycle> };
      }
      case '.onChange': {
        const b = inner();
        const fn = a.at(-1)!.v as Closure;
        const value = copy(named(a, 'of'));
        const old = fn instanceof Closure && fn.params?.length === 1;
        return { ...b, el: (st, key) => <Watch key={key} style={{ ...cellGrid, ...st }} value={value} same={eq} initial={Boolean(named(a, 'initial'))} onChange={(x, y) => this.act(fn, old ? [y] : [x, y])}>{b.el(place(b, 'center', 'center'))}</Watch> };
      }
      case '.onReceive': return inner();
      case '.scrollTargetBehavior': case '.scrollPosition': return inner({ styles: { ...ctx.styles, [n.kind.slice(1)]: n.kind === '.scrollPosition' ? named(a, 'id') : v } });
      case '.contentMargins': {
        const length = a.find((x) => !x.label && isNum(x.v))?.v;
        const placement = nameOf(named(a, 'for'));
        if (placement === 'scrollIndicators' || length === undefined) return inner();
        return inner({ styles: { ...ctx.styles, contentMargins: { edges: a[0]?.v === length ? edges(undefined) : edges(v), length: num(length) } } });
      }
      case '.scrollTargetLayout': return inner();
      case '.containerRelativeFrame': {
        const axes = [v].flat().map(nameOf);
        const across = axes.includes('horizontal') || axes.length === 0;
        const fn = named(a, '{}');
        // Container units already leave out the scroll view's content margins, as SwiftUI does.
        const unit = across ? '100cqw' : '100cqh';
        let size: string;
        if (fn instanceof Closure) {
          // Closures such as `{ length, _ in length * 0.8 }` are linear, so two samples describe them.
          const at = (x: number) => num(this.interp.run(() => this.interp.call(fn, [{ v: new Dbl(x) }, { v: new Implicit(across ? 'horizontal' : 'vertical') }])));
          const [y1, y2] = [at(100), at(200)];
          size = `calc((${unit}) * ${(y2 - y1) / 100} + ${y1 - (y2 - y1)}px)`;
        } else {
          const [count, span, spacing] = [num(named(a, 'count') ?? 1), num(named(a, 'span') ?? 1), num(named(a, 'spacing') ?? 0)];
          size = `calc((${unit} - ${(count - 1) * spacing}px) / ${count} * ${span} + ${(span - 1) * spacing}px)`;
        }
        const b = inner({ edge: false });
        return this.wrap(b, across ? { width: size, minWidth: size, maxWidth: size, flexShrink: 0 } : { height: size, minHeight: size, flexShrink: 0 }, across ? { h: false } : { v: false });
      }
      case '.scrollTransition': {
        const fn = named(a, 'transition') ?? a.filter((x) => x.v instanceof Closure).at(-1)?.v;
        const axis = nameOf(named(a, 'axis'));
        const b = inner();
        const style = (p: Place) => { const t = phaseOf(p); return this.effect(fn, [new Struct('_Effect', { ops: [] }), scrollPhase(t)]); };
        return { ...b, el: (st, key) => <Placed key={key} base={{ ...cellGrid, ...st }} axis={axis === 'horizontal' ? 'h' : axis === 'vertical' ? 'v' : undefined} style={style}>{b.el(place(b, 'center', 'center'))}</Placed> };
      }
      case '.visualEffect': {
        const fn = named(a, '{}') ?? v;
        const b = inner();
        const style = (p: Place) => this.effect(fn, [new Struct('_Effect', { ops: [] }), geometry(p)]);
        return { ...b, el: (st, key) => <Placed key={key} base={{ ...cellGrid, ...st }} style={style}>{b.el(place(b, 'center', 'center'))}</Placed> };
      }
      case '.keyframeAnimator': return this.keyframes(a, ctx, path, (value) => this.interp.build(named(a, 'content') ?? a.filter((x) => x.v instanceof Closure)[0]?.v, [new Node('_Box', [{ v: (c: Ctx) => this.view(child, c, path) }]), value]));
      case '.symbolEffect': {
        const effect = nameOf(v);
        const b = inner();
        const value = named(a, 'value');
        if (value === undefined) return named(a, 'isActive') === false ? b : this.wrap(b, {}, {}, ['center', 'center'], undefined, `sw-symbol-${effect}`);
        return { ...b, el: (st, key) => <Bump key={key} style={{ ...cellGrid, ...st }} value={hash(value)} effect={effect}>{b.el(place(b, 'center', 'center'))}</Bump> };
      }
      case '.contentTransition': return nameOf(v) === 'symbolEffect' ? inner({ styles: { ...ctx.styles, symbolReplace: true } }) : inner();
      case '.transition': {
        const b = inner();
        const from = this.transitionFrame(v);
        return { ...b, el: (st, key) => <Enter key={key} style={{ ...cellGrid, ...st }} from={from}>{b.el(place(b, 'center', 'center'))}</Enter> };
      }
      case '.id': {
        const b = inner();
        const id = hash(v);
        const was = this.local.get(`${path}#id`) as { id: string; node: Node; ghost?: Ghost } | undefined;
        const root = document.documentElement;
        const timing = root.classList.contains('animating') ? getComputedStyle(root).getPropertyValue('--t').trim() : '';
        let ghost = was?.ghost && was.ghost.until > Date.now() ? was.ghost : undefined;
        if (was && was.id !== id && timing) {
          // A new identity is a new view: the old one leaves with its transition while the new one arrives.
          const ms = (parseFloat(timing) || 0.35) * 1000;
          let t: Node | undefined = child;
          while (t && t.kind !== '.transition') t = t.child;
          ghost = { path: `${path}#${was.id}`, node: was.node, index: 0, until: Date.now() + ms, ms, to: t ? this.transitionFrame(t.args[0]?.v, true) : { opacity: 0 } };
          setTimeout(() => this.changed(), ms + 60);
        }
        this.local.set(`${path}#id`, { id, node: child, ghost });
        if (!ghost) return { ...b, el: (st, key) => b.el(st, `${key ?? ''}#${id}`) };
        const g = this.view(ghost.node, ctx, ghost.path);
        return { ...b, el: (st, key) => <div key={key} style={{ ...cellGrid, ...st }}>{b.el({ gridArea: '1/1', ...place(b, 'center', 'center') }, `#${id}`)}<Exit key={ghost!.path} style={{ ...cellGrid, gridArea: '1/1', ...place(g, 'center', 'center') }} to={ghost!.to} ms={ghost!.ms}>{g.el(place(g, 'center', 'center'))}</Exit></div> };
      }
      case '.matchedTransitionSource': { const b = inner(); const id = hash(named(a, 'id') ?? v); return { ...b, el: (st, key) => <div key={key} data-zoom-source={id} style={{ ...cellGrid, ...st }}>{b.el(place(b, 'center', 'center'))}</div> }; }
      case '.navigationTransition': {
        const b = inner();
        const zoom = nameOf(v) === 'zoom' ? hash(named(v.args ?? [], 'sourceID')) : null;
        return zoom ? { ...b, el: (st, key) => <Zoom key={key} style={{ ...cellGrid, ...st }} source={zoom}>{b.el(place(b, 'center', 'center'))}</Zoom> } : b;
      }
      case '.blendMode': return this.wrap(inner(), { mixBlendMode: (nameOf(v) === 'plusLighter' ? 'plus-lighter' : nameOf(v).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)) as CSSProperties['mixBlendMode'] });
      case '.tabViewBottomAccessory': return inner({ styles: { ...ctx.styles, accessory: builder() } });
      case '.tabBarMinimizeBehavior': return inner({ styles: { ...ctx.styles, minimize: nameOf(v) } });
      case '.phaseAnimator': return this.phases(a, ctx, path, (phase) => this.interp.build(named(a, 'content') ?? named(a, '{}'), [new Node('_Box', [{ v: (c: Ctx) => this.view(child, c, path) }]), phase]));
      case '.preference': {
        const b = inner();
        const sinks = ctx.prefs?.[(named(a, 'key') as TypeVal).name] ?? [];
        const value = named(a, 'value');
        return { ...b, el: (st, key) => <Prefer key={key} style={{ ...cellGrid, ...st }} sinks={sinks} id={path} value={value} name={hash(value)}>{b.el(place(b, 'center', 'center'))}</Prefer> };
      }
      case '.onPreferenceChange': {
        const key = (v as TypeVal).name;
        return inner({ prefs: { ...ctx.prefs, [key]: [...(ctx.prefs?.[key] ?? []), this.sink(key, path, () => named(a, 'perform') ?? named(a, '{}'))] } });
      }
      case '.onGeometryChange': {
        const of = named(a, 'of') ?? named(a, '{}');
        const act = named(a, 'action') as Closure;
        return this.wrap(inner(), {}, {}, ['center', 'center'], <Measured key="size" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} render={(w, h) => this.guard(() => {
          const value = this.interp.call(of, [{ v: new Struct('GeometryProxy', { size: new Struct('CGSize', { width: new Dbl(w), height: new Dbl(h) }) }) }]);
          return <Watch style={{}} value={value} same={eq} initial onChange={(x, y) => this.act(act, act.params?.length === 2 ? [x, y] : [y])}>{null}</Watch>;
        })} />);
      }
      case '.contextMenu': {
        const b = inner();
        return { ...b, el: (st, key) => <ContextMenu key={key} style={{ ...cellGrid, ...st }} items={this.flat(this.interp.build(named(a, 'menuItems') ?? named(a, '{}')), `${path}/menu`).map((it) => this.menuItem(it, ctx))}>{b.el(place(b, 'center', 'center'))}</ContextMenu> };
      }
      case '.accessibilityHint': case '.accessibilityValue': case '.accessibilityAddTraits': {
        const b = inner();
        if (!this.opts.selectable) return b;
        const name = { '.accessibilityHint': 'hint', '.accessibilityValue': 'value', '.accessibilityAddTraits': 'traits' }[n.kind];
        const words = v instanceof Node ? plainText(this.interp, v) : typeof v === 'string' ? v : (Array.isArray(v) ? v : [v]).map((t) => nameOf(t).replace(/^is/, '')).join(',');
        return { ...b, el: (st, key) => <span key={key} style={{ display: 'contents' }} {...{ [`data-a11y-${name}`]: words }}>{b.el(st, 'c')}</span> };
      }
      case '.accessibilityLabel': case '.accessibilityIdentifier': case '.accessibilityHidden': {
        const text = v instanceof Node ? plainText(this.interp, v) : String(v);
        const a11y = n.kind === '.accessibilityLabel' ? { label: text, used: false } : undefined;
        const b = inner(a11y ? { a11y } : {});
        if (a11y?.used) return b;
        const props = n.kind === '.accessibilityLabel' ? { role: 'img', 'aria-label': text } : n.kind === '.accessibilityHidden' ? { 'aria-hidden': Boolean(v) } : { 'data-testid': String(v) };
        return { ...b, el: (st, key) => <div key={key} style={{ ...cellGrid, ...st }} {...props}>{b.el(place(b, 'center', 'center'))}</div> };
      }
      case '.modifier': return this.group(this.interp.toNodes(this.interp.callMethod(this.attached(v, path, ctx), 'body', [{ label: 'content', v: new Node('_Box', [{ v: (c: Ctx) => this.view(child, c, path) }]) }])), ctx, `${path}~${v.t}`);

      // Navigation and presentation
      case '.navigationTitle': if (ctx.nav) ctx.nav.title = describe(this.interp, v instanceof Binding ? v.get() : v instanceof Node ? plainText(this.interp, v) : v); return inner();
      case '.navigationBarTitleDisplayMode': if (ctx.nav) ctx.nav.inline = nameOf(v) === 'inline'; return inner();
      case '.navigationBarHidden': if (ctx.nav) ctx.nav.hidden = Boolean(v); return inner();
      case '.navigationBarBackButtonHidden': if (ctx.nav) ctx.nav.hideBack = v !== false; return inner();
      case '.navigationDestination': {
        const type = named(a, 'for') as TypeVal | undefined;
        if (type) ctx.nav?.destinations.push({ type: type.name, build: named(a, 'destination') ?? named(a, '{}') });
        return inner();
      }
      case '.searchable': if (ctx.nav) { ctx.nav.search = { text: named(a, 'text'), prompt: String(named(a, 'prompt') ?? 'Search') }; if (ctx.takeSearch) { ctx.takeSearch(ctx.nav.search); ctx.nav.bottom = true; } } return inner();
      case '.toolbar': {
        const c: Ctx = { ...ctx, inList: false, edge: false, bar: this.ios26, font: { ...textStyle('body', ctx.scale), ...(this.ios26 ? { weight: 500 } : {}) }, color: this.ios26 && !ctx.styles.tinted ? systemColor('primary', ctx.dark) : ctx.tint, styles: { labelStyle: new Implicit('iconOnly'), ...ctx.styles } };
        if (v instanceof Closure) for (const it of this.flat(this.interp.build(v), `${path}/bar`)) {
          const place = nameOf(named(it.node.args, 'placement')) || 'automatic';
          // iOS 26 puts neighbouring items on one piece of glass, split by spacers.
          const parts = this.ios26 && /^ToolbarItem/.test(it.node.kind) ? this.flat(this.content(it.node), it.path) : [it];
          for (const p of parts) ctx.nav?.toolbar.push({ place, box: this.view(p.node, c, p.path), gap: /Spacer$/.test(p.node.kind), own: chainHas(p.node, '.buttonStyle') || chainHas(p.node, '.glassEffect') });
        }
        return inner();
      }
      case '.sheet': case '.fullScreenCover': case '.popover': {
        const shown = named(a, 'isPresented') as Binding | undefined;
        const item = named(a, 'item') as Binding | undefined;
        const value = (shown ?? item)!.get();
        const b = inner();
        if (value) this.sheet(n, ctx, path, value, () => { this.interp.run(() => (shown ?? item)!.set(shown ? false : null)); const d = named(a, 'onDismiss'); if (d) this.act(d); }, Boolean(item));
        return b;
      }
      case '.presentationDetents': {
        const list = iterate(this.interp, v) as Implicit[];
        const size = (d: Implicit) => (d.name === 'medium' ? '50%' : d.name === 'height' ? `${num(d.args![0].v)}px` : d.name === 'fraction' ? `${num(d.args![0].v) * 100}%` : LARGE_SHEET);
        if (ctx.sheet && list.length) { ctx.sheet.detents = list.map(size); ctx.sheet.detent = ctx.sheet.detents[0]; ctx.sheet.handle ||= list.length > 1; }
        return inner();
      }
      case '.presentationDragIndicator': if (ctx.sheet) ctx.sheet.handle = nameOf(v) === 'visible'; return inner();
      case '.alert': case '.confirmationDialog': {
        const shown = named(a, 'isPresented') as Binding;
        const b = inner();
        if (shown?.get()) this.alert(n, ctx, path, () => this.interp.run(() => shown.set(false)));
        return b;
      }
    }
    if (!IGNORED.has(n.kind)) this.unsupported.add(n.kind);
    return inner();
  }

  private attached(s: Struct, path: string, ctx: Ctx): Struct {
    const c = copy(s) as Struct;
    this.interp.attach(c, `${path}~${s.t}`, ctx.env);
    return c;
  }
  private gestures(b: Box, props: Partial<Parameters<typeof Gestures>[0]>): Box {
    return { ...b, el: (st, key) => <Gestures key={key} style={{ ...cellGrid, ...st }} {...props}>{b.el(place(b, 'center', 'center'))}</Gestures> };
  }
  private gesture(b: Box, g: any, path: string): Box {
    const changed: any[] = [];
    const ended: any[] = [];
    let updating: { state: Binding; fn: any } | undefined;
    let base = g as Node;
    while (base instanceof Node && base.kind.startsWith('.') && base.child) {
      const fn = base.args.at(-1)?.v;
      if (base.kind === '.onChanged') changed.unshift(fn);
      if (base.kind === '.onEnded') ended.unshift(fn);
      if (base.kind === '.updating') updating = { state: base.args[0].v, fn };
      base = base.child;
    }
    const fire = (list: any[], v?: any) => list.forEach((f) => this.act(f, [v]));
    if (base?.kind === 'TapGesture') return this.gestures(b, { onTap: () => fire(ended), taps: num(named(base.args, 'count') ?? 1) });
    if (base?.kind === 'LongPressGesture') return this.gestures(b, { onLongPress: () => fire(ended, true), holdMs: num(named(base.args, 'minimumDuration') ?? 0.5) * 1000 });
    if (base?.kind !== 'DragGesture') { this.unsupported.add(base?.kind ?? 'gesture'); return b; }
    const value = (d: DragInfo) => new Struct('DragGesture.Value', {
      location: point(d.x, d.y), startLocation: point(d.startX, d.startY),
      translation: new Struct('CGSize', { width: new Dbl(d.dx), height: new Dbl(d.dy) }), predictedEndTranslation: new Struct('CGSize', { width: new Dbl(d.dx * 1.4), height: new Dbl(d.dy * 1.4) }),
    });
    const initial = `${path}/gesture`;
    return this.gestures(b, { drag: {
      min: num(named(base.args, 'minimumDistance') ?? 10),
      changed: (d) => {
        if (updating) {
          if (!this.local.has(initial)) this.local.set(initial, copy(updating.state.get()));
          this.interp.run(() => this.interp.call(updating!.fn, [{ v: value(d) }, { v: inoutOf(updating!.state) }, { v: null }]));
        }
        fire(changed, value(d));
      },
      ended: (d) => {
        if (updating && this.local.has(initial)) { const was = this.local.get(initial); this.local.delete(initial); this.interp.run(() => updating!.state.set(was)); }
        this.event('Drag ended');
        fire(ended, value(d));
      },
    } });
  }

  private sheet(n: Node, ctx: Ctx, path: string, value: any, close: () => void, passes: boolean) {
    const full = n.kind === '.fullScreenCover';
    const env = { ...ctx.env, values: { ...ctx.env.values, dismiss: native(() => { this.event('Dismiss'); close(); }) } };
    const nodes = this.interp.build(named(n.args, 'content') ?? n.args.filter((x) => x.v instanceof Closure).at(-1)!.v, passes ? [value] : []);
    const options = { detent: LARGE_SHEET, detents: [LARGE_SHEET], handle: false };
    const safe = { top: full ? this.opts.safe.top : 16, bottom: this.opts.safe.bottom };
    const b = this.group(nodes, { ...ctx, nav: undefined, tabbed: false, bar: false, merge: false, sheet: options, edge: true, safe, fontOver: {}, axis: undefined, inList: false, styles: {}, disabled: false, env, font: textStyle('body', ctx.scale), color: systemColor('primary', ctx.dark) }, `${path}/sheet`);
    const body = <div style={{ ...cellGrid, flex: 1, minHeight: 0, paddingTop: safe.top, paddingBottom: safe.bottom, color: systemColor('primary', ctx.dark) }}>{b.el(place(b, 'center', 'center'))}</div>;
    this.screen.overlays.unshift(<Sheet key={`${path}/sheet`} onClose={close} full={full} glass={this.ios26} handle={options.handle} detents={options.detents} background={ctx.dark ? '#1C1C1E' : '#fff'}>{body}</Sheet>);
  }
  private alert(n: Node, ctx: Ctx, path: string, close: () => void) {
    const sheet = n.kind === '.confirmationDialog';
    const actions = named(n.args, 'actions') ?? named(n.args, '{}');
    const message = named(n.args, 'message');
    const buttons = actions ? this.flat(this.interp.build(actions), `${path}/alert`) : [];
    const list = buttons.length ? buttons : [{ node: new Node('Button', [{ v: 'OK' }]), path: `${path}/ok` }];
    const look = (role: string): CSSProperties => {
      const ordinary = list.filter((it) => it.node.kind === 'Button' && !nameOf(named(it.node.args, 'role')));
      if (!this.ios26) return { color: systemColor(role === 'destructive' ? 'red' : 'blue', ctx.dark), fontWeight: role === 'cancel' ? 600 : 400, order: role === 'cancel' && list.length === 2 && !sheet ? -1 : undefined };
      // A single ordinary action is the suggested one, so it is filled.
      if (!role && ordinary.length === 1) return { background: systemColor('blue', ctx.dark), color: '#fff', fontWeight: 600 };
      return { background: 'rgba(118,118,128,.16)', color: systemColor(role === 'destructive' ? 'red' : 'primary', ctx.dark), fontWeight: 500, order: role === 'cancel' && list.length === 2 ? -1 : undefined };
    };
    const isCancel = (it: Item) => it.node.kind === 'Button' && nameOf(named(it.node.args, 'role')) === 'cancel';
    // Before iOS 26, action sheets keep Cancel on a card of its own.
    const cards = sheet && !this.ios26;
    const header = <header style={{ order: cards ? undefined : -2 }}><strong style={cards ? { fontSize: 13, color: systemColor('secondary', ctx.dark) } : undefined}>{positional(n.args)[0]}</strong>{message && this.closure(message, { ...ctx, align: this.ios26 ? 'start' : 'center', inList: false, font: { size: this.ios26 ? 15 : 13, weight: 400, line: 1.3 } }, `${path}/msg`).el({})}</header>;
    const action = (it: Item) => {
      if (it.node.kind !== 'Button') return <div key={it.path} style={{ padding: '4px 16px 10px' }}>{this.view(it.node, { ...ctx, inList: false }, it.path).el({})}</div>;
      const act = named(it.node.args, 'action') ?? it.node.args.find((x) => x.label === '{}')?.v;
      return <button key={it.path} type="button" style={look(nameOf(named(it.node.args, 'role')))} onClick={(e) => { e.stopPropagation(); close(); if (act) this.act(act, [], `Tap ${plainText(this.interp, it.node)}`); }}>{plainText(this.interp, it.node)}</button>;
    };
    this.screen.overlays.push(
      <div key={`${path}/alert`} className="sw-overlay" style={{ background: 'rgba(0,0,0,.25)', alignItems: 'center' }} onClick={() => sheet && close()}>
        <div className={sheet ? 'sw-actions' : 'sw-alert'} role="alertdialog" data-pair={(list.length === 2 && list.every((it) => it.node.kind === 'Button')) || undefined} style={{ background: this.ios26 ? undefined : ctx.dark ? 'rgba(44,44,46,.95)' : 'rgba(245,245,247,.97)', color: systemColor('primary', ctx.dark), marginBottom: sheet ? this.opts.safe.bottom + 8 : 0 }}>
          {cards
            ? <><div className="sw-group">{(named(n.args, 'titleVisibility') === undefined ? Boolean(message) : nameOf(named(n.args, 'titleVisibility')) === 'visible') && header}{list.filter((it) => !isCancel(it)).map(action)}</div>
              {list.some(isCancel) ? list.filter(isCancel).map(action) : <button type="button" style={look('cancel')} onClick={(e) => { e.stopPropagation(); close(); }}>Cancel</button>}</>
            : <>{header}{list.map(action)}</>}
        </div>
      </div>,
    );
  }
}

// MARK: Helpers

const cellGrid: CSSProperties = { display: 'grid', gridTemplate: 'minmax(0,1fr)/minmax(0,1fr)' };
/** Bar items on iOS 26 are drawn in the label colour instead of the tint. */
const ink = (ctx: Ctx) => (ctx.bar ? ctx.color! : ctx.tint);
/** “Time” beside a graphical date picker. */
const TIME: Record<string, string> = { it: 'Ora', fr: 'Heure', de: 'Uhrzeit', es: 'Hora', pt: 'Hora', nl: 'Tijd', ar: 'الوقت', ja: '時刻', zh: '时间', ko: '시간', ru: 'Время', tr: 'Saat', pl: 'Godzina' };
/** True for closures that use their argument, such as `{ editing = $0 }`. */
const takesValue = (f: any): f is Closure => f instanceof Closure && (f.params ? f.params.length > 0 : JSON.stringify(f.body).includes('"$0"'));
const rowCss: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12 };
const place = (b: Box, h: Align, v: Align): CSSProperties => ({ justifySelf: b.h ? 'stretch' : h, alignSelf: b.v ? 'stretch' : v, minWidth: 0, minHeight: b.v ? 0 : undefined, maxWidth: '100%' });
const fontCss = (f: FontSpec): CSSProperties => ({ fontSize: f.size, fontWeight: f.weight, lineHeight: f.line, fontFamily: f.family, fontStyle: f.italic ? 'italic' : undefined, fontVariantNumeric: f.tabular ? 'tabular-nums' : undefined });
/** A Spacer expands its own stack but not across it. */
const isSpacer = (n: Node, axis: 'h' | 'v', dir: 'h' | 'v') => n.kind === 'Spacer' && axis !== dir;
const point = (x: number, y: number) => new Struct('CGPoint', { x: new Dbl(x), y: new Dbl(y) });
const origin = (v: any) => (v ? unitPoint(v).map((n) => `${n * 100}%`).join(' ') : undefined);
/** Tab bars use the filled version of a symbol when it has one. Symbols made of lines have none. */
const tabIcon = (name: any) => new Node('Image', [{ label: 'systemName', v: typeof name === 'string' && !/fill|^(magnifyingglass|list|chart|plus|minus|arrow|line|xmark|checkmark|ellipsis|chevron|waveform|text|number|infinity|wifi|slider|square\.and|scribble|figure)/.test(name) ? `${name}.fill` : name }]);
/** Top, trailing, bottom and leading lengths that swap sides in right-to-left layouts. */
const logical = (kind: 'padding' | 'margin', [t, r, b, l]: number[]): CSSProperties => ({ [`${kind}Block`]: `${t}px ${b}px`, [`${kind}Inline`]: `${l}px ${r}px` });
const insetCss = (n: Node) => logical('padding', ['top', 'trailing', 'bottom', 'leading'].map((l) => num(named(n.args, l) ?? 0)));
const firstStop = (v: any): any => (named(v?.args ?? [], 'colors') ?? named(named(v?.args ?? [], 'gradient')?.args ?? [], 'colors') ?? [])[0];
const baseImage = (n: Node): Node => { while (n.kind.startsWith('.') && n.child) n = n.child; return n; };
const chainHas = (n: Node | undefined, kind: string): boolean => { for (; n; n = n.child) if (n.kind === kind) return true; return false; };
const inoutOf = (b: Binding) => new InOut({ get: () => b.get(), set: (v) => b.set(v) });



const indexes = new WeakMap<Node, number>();
function withIndex(n: Node, i: number): Node { indexes.set(baseImage(n), i); return n; }
const indexOf = (n: Node) => indexes.get(baseImage(n));
const ids = new WeakMap<Node, any>();
function withId(n: Node, id: any): Node { ids.set(n, id); return n; }

/** Text content of a label-like node, for menus, alerts and accessibility. */
function plainText(interp: Interp, n: Node): string {
  const b = baseImage(n);
  if (b.kind === '_User') return plainText(interp, interp.toNode(interp.getMember(b.args[0].v, 'body')));
  const t = positional(b.args)[0];
  if (typeof t === 'string' || isNum(t)) return inflect(describe(interp, t), interp.locale);
  for (const l of ['label', 'title', 'content', '{}']) {
    const c = named(b.args, l);
    if (c instanceof Closure) return interp.build(c).map((x) => plainText(interp, x)).join(' ').trim();
  }
  return b.args.filter((x) => x.v instanceof Node).map((x) => plainText(interp, x.v)).join(' ');
}

/** Mask shaped like a stroked path, so a gradient can be seen through it. */
function strokeMask(d: string, w: number, h: number, stroke: { width: number; cap?: string; dash?: string }, trim: [number, number] | null): CSSProperties {
  const pad = stroke.width;
  const dash = trim ? ` pathLength="1" stroke-dasharray="${Math.max(0, trim[1] - trim[0])} 2" stroke-dashoffset="${-trim[0]}"` : stroke.dash ? ` stroke-dasharray="${stroke.dash}"` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w + pad * 2}" height="${h + pad * 2}" viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}"><path d="${d}" fill="none" stroke="#000" stroke-width="${stroke.width}" stroke-linecap="${stroke.cap ?? 'butt'}"${dash}/></svg>`;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / 100% 100% no-repeat`;
  return { mask, WebkitMask: mask };
}

/** Automatic plurals: `^[3 stop](inflect: true)` reads “3 stops”. Only English words change. */
function inflect(text: string, locale: string): string {
  return text.includes('](inflect:') ? text.replace(/\^\[([^\]]*)\]\(inflect:\s*true\)/g, (_, words: string) => {
    const n = /[\d.,]+/.exec(words)?.[0];
    if (n === undefined || n === '1' || !locale.startsWith('en')) return words;
    return words.replace(/[A-Za-z]+(?=\W*$)/, (w) => IRREGULAR[w] ?? (/[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`));
  }) : text;
}
const IRREGULAR: Record<string, string> = { person: 'people', child: 'children', man: 'men', woman: 'women', mouse: 'mice', foot: 'feet', tooth: 'teeth', fish: 'fish', sheep: 'sheep' };

/** Inline Markdown, which SwiftUI applies to string literals. */
function markdown(text: string): ReactNode {
  if (!/[*`\[~]/.test(text)) return text;
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|~~[^~]+~~)/g).map((p, i) =>
    p.startsWith('**') && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b>
      : p.startsWith('~~') && p.length > 4 ? <s key={i}>{p.slice(2, -2)}</s>
        : /^\*[^*]+\*$/.test(p) ? <em key={i}>{p.slice(1, -1)}</em>
          : /^`[^`]+`$/.test(p) ? <code key={i}>{p.slice(1, -1)}</code> : p);
}

/** The phase a scrollTransition closure receives. */
function scrollPhase(t: number) {
  const p = new Implicit(t < 0 ? 'topLeading' : t > 0 ? 'bottomTrailing' : 'identity', null, null, 'ScrollTransitionPhase');
  phaseValues.set(p, t);
  return p;
}
/** A GeometryProxy that knows where the view is, for visualEffect. */
function geometry(p: Place) {
  const r = (x: number, y: number) => makeRect(x, y, p.self.width, p.self.height);
  return new Struct('GeometryProxy', { size: new Struct('CGSize', { width: new Dbl(p.self.width), height: new Dbl(p.self.height) }), $frames: { local: r(0, 0), global: r(p.self.left - p.screen.left, p.self.top - p.screen.top), scrollView: r(p.self.left - (p.scroll?.left ?? p.screen.left), p.self.top - (p.scroll?.top ?? p.screen.top)) } });
}
