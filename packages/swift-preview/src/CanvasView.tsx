// Paints the steps a Canvas recorded. Shapes become SVG; text and images are ordinary views placed over it.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Drawing, Matrix, Op } from './canvas';
import { color, gradientColors, named, nameOf, unitPoint, type StyleContext } from './style';
import { Implicit, Node, num, Struct } from './values';

let ids = 0;
const css = (m: Matrix) => `matrix(${m.map((x) => +x.toFixed(4)).join(',')})`;
const kebab = (s?: string) => (s === 'plusLighter' ? 'plus-lighter' : s?.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)) as CSSProperties['mixBlendMode'];

function effects(op: Op, c: StyleContext): CSSProperties {
  const filter = op.filters.map((f) => {
    const a = f.args ?? [];
    const n = (l: string) => num(named(a, l) ?? 0);
    return f.name === 'blur' ? `blur(${n('radius')}px)` : f.name === 'shadow' ? `drop-shadow(${n('x')}px ${n('y')}px ${n('radius')}px ${color(named(a, 'color'), c) ?? 'rgba(0,0,0,.33)'})` : '';
  }).join(' ').trim();
  return { opacity: op.opacity, mixBlendMode: kebab(op.blend), filter: filter || undefined };
}

/** SVG paint for a shading, with the gradient it refers to. */
function paint(v: any, c: StyleContext): { value: string; def?: ReactElement } {
  if (!(v instanceof Implicit)) return { value: c.color ?? 'currentColor' };
  const a = v.args ?? [];
  if (/Gradient$/.test(v.name)) {
    const id = `lgc${++ids}`;
    const stops = gradientColors(a[0]?.v?.args ?? [], c).map(([value, at], i) => <stop key={i} offset={at} stopColor={value} />);
    const p = (l: string) => { const x = named(a, l); return x instanceof Struct ? [num(x.f.x), num(x.f.y)] : [0, 0]; };
    if (v.name === 'linearGradient') { const [[x1, y1], [x2, y2]] = [p('startPoint'), p('endPoint')]; return { value: `url(#${id})`, def: <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" {...{ x1, y1, x2, y2 }}>{stops}</linearGradient> }; }
    if (v.name === 'radialGradient') { const [cx, cy] = p('center'); return { value: `url(#${id})`, def: <radialGradient key={id} id={id} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={num(named(a, 'endRadius') ?? 0)}>{stops}</radialGradient> }; }
    return { value: gradientColors(a[0]?.v?.args ?? [], c)[0]?.[0] ?? 'transparent' };
  }
  return { value: (v.name === 'style' ? color(a[0]?.v, c) : color(v, c)) ?? c.color ?? 'currentColor' };
}

function shape(op: Op, i: number, c: StyleContext): ReactNode {
  const { value, def } = paint(op.with, c);
  const style = named(op.args, 'style');
  const s = style instanceof Node ? style.args : [];
  const clip = op.clip && `lgc${++ids}`;
  const line = op.stroke && {
    fill: 'none', stroke: value, strokeWidth: num(named(s, 'lineWidth') ?? named(op.args, 'lineWidth') ?? 1), strokeDasharray: (named(s, 'dash') as any[] | undefined)?.map(num).join(' ') || undefined,
    strokeLinecap: (nameOf(named(s, 'lineCap')) || 'butt') as 'round', strokeLinejoin: (nameOf(named(s, 'lineJoin')) || 'miter') as 'round',
  };
  return (
    <g key={i} style={effects(op, c)} clipPath={clip && `url(#${clip})`}>
      {def}
      {clip && <clipPath id={clip}><path d={op.clip!.path} transform={css(op.clip!.at)} /></clipPath>}
      <path d={op.path} transform={css(op.at)} {...(line || { fill: value, fillRule: named(s, 'eoFill') ? 'evenodd' as const : undefined })} />
    </g>
  );
}

export function CanvasView({ drawing, c, view }: { drawing: Drawing; c: StyleContext; view: (node: any, key: string) => ReactElement }) {
  const out: ReactNode[] = [];
  let shapes: ReactNode[] = [];
  const flush = () => { if (shapes.length) out.push(<svg key={`s${out.length}`} width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>{shapes}</svg>); shapes = []; };
  drawing.ops.forEach((op, i) => {
    if (op.path !== undefined) { shapes.push(shape(op, i, c)); return; }
    flush();
    const at = named(op.args, 'at') as Struct | undefined;
    const box = named(op.args, 'in') as Struct | undefined;
    const [x, y] = at ? [num(at.f.x), num(at.f.y)] : box ? [num(box.f.minX), num(box.f.minY)] : [0, 0];
    const [ax, ay] = at ? unitPoint(named(op.args, 'anchor') ?? new Implicit('center')) : [0, 0];
    const size: CSSProperties = box ? { width: num(box.f.width), height: num(box.f.height), display: 'grid' } : { width: 'max-content' };
    out.push(<div key={`v${i}`} style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: `${css(op.at)} translate(${x}px, ${y}px) translate(${-ax * 100}%, ${-ay * 100}%)`, ...size, ...effects(op, c) }}>{view(op.view, `c${i}`)}</div>);
  });
  flush();
  return <>{out}</>;
}
