// GraphicsContext: records what a Canvas draws, so CanvasView can paint it.
import { copy, Dbl, Implicit, InOut, isNum, num, PathVal, Struct, type CallArg } from './values';

/** Affine transform in the order CSS and SVG use: a, b, c, d, e, f. */
export type Matrix = number[];
export interface Op {
  path?: string;
  /** Text, image or other view. */
  view?: any;
  stroke?: boolean;
  with?: any;
  args: CallArg[];
  at: Matrix;
  clip?: { path: string; at: Matrix };
  opacity: number;
  blend?: string;
  filters: Implicit[];
}
/** The list of drawing steps, shared by copies of a context. */
export class Drawing { readonly ops: Op[] = []; }

export const makeContext = (d: Drawing) => new Struct('GraphicsContext', { opacity: new Dbl(1), blendMode: null, $out: d, $at: [1, 0, 0, 1, 0, 0], $clip: null, $filters: [] });

const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
const arg = (args: CallArg[], label: string) => args.find((a) => a.label === label)?.v;

export const NOT_DRAWN = Symbol('not drawn');
export function graphicsMethod(call: (fn: any, args: CallArg[]) => any, v: Struct, name: string, args: CallArg[]): any {
  const a = args[0]?.v;
  const n = (l: string, d = 0) => num(arg(args, l) ?? d);
  const add = (op: Partial<Op>) => {
    (v.f.$out as Drawing).ops.push({ args, at: v.f.$at, clip: v.f.$clip ?? undefined, opacity: num(v.f.opacity), blend: v.f.blendMode?.name, filters: v.f.$filters, ...op });
  };
  const turn = (m: Matrix) => { v.f.$at = times(v.f.$at, m); };
  switch (name) {
    case 'fill': case 'stroke': add({ path: a instanceof PathVal ? a.d : '', with: arg(args, 'with'), stroke: name === 'stroke' }); return undefined;
    case 'draw': add({ view: a }); return undefined;
    case 'resolve': return a;
    case 'translateBy': turn([1, 0, 0, 1, n('x'), n('y')]); return undefined;
    case 'scaleBy': turn([n('x', 1), 0, 0, n('y', 1), 0, 0]); return undefined;
    case 'rotate': {
      const by = arg(args, 'by');
      const t = by instanceof Implicit ? num(by.args?.[0]?.v ?? 0) * (by.name === 'radians' ? 1 : Math.PI / 180) : 0;
      turn([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]);
      return undefined;
    }
    case 'clip': { const to = arg(args, 'to'); if (to instanceof PathVal) v.f.$clip = { path: to.d, at: v.f.$at }; return undefined; }
    case 'addFilter': if (a instanceof Implicit) v.f.$filters = [...v.f.$filters, a]; return undefined;
    case 'drawLayer': {
      let inner = copy(v);
      call(args.at(-1)!.v, [{ v: new InOut({ get: () => inner, set: (x) => { inner = x; } }) }]);
      return undefined;
    }
  }
  return NOT_DRAWN;
}

/** `Path(ellipseIn:)`, `Path(roundedRect:cornerRadius:)` and `Circle().path(in:)`. */
export function shapeIn(kind: string, rect: any, args: CallArg[]): PathVal | null {
  const r = rect?.f;
  if (!r) return null;
  const [x, y, w, h] = [num(r.minX), num(r.minY), num(r.width), num(r.height)];
  const ellipse = (rx: number, ry: number) => `M${x + w / 2 + rx} ${y + h / 2}a${rx} ${ry} 0 1 1 ${-2 * rx} 0a${rx} ${ry} 0 1 1 ${2 * rx} 0Z`;
  const rounded = (size: number) => {
    const c = Math.max(0, Math.min(size, w / 2, h / 2));
    return `M${x + c} ${y}h${w - 2 * c}a${c} ${c} 0 0 1 ${c} ${c}v${h - 2 * c}a${c} ${c} 0 0 1 ${-c} ${c}h${2 * c - w}a${c} ${c} 0 0 1 ${-c} ${-c}v${2 * c - h}a${c} ${c} 0 0 1 ${c} ${-c}Z`;
  };
  const corner = arg(args, 'cornerRadius');
  switch (kind) {
    case 'Circle': return new PathVal(ellipse(Math.min(w, h) / 2, Math.min(w, h) / 2));
    case 'Ellipse': return new PathVal(ellipse(w / 2, h / 2));
    case 'Capsule': return new PathVal(rounded(Math.min(w, h) / 2));
    case 'RoundedRectangle': return new PathVal(rounded(isNum(corner) ? num(corner) : num(arg(args, 'cornerSize')?.f?.width ?? 0)));
    case 'Rectangle': return new PathVal(`M${x} ${y}h${w}v${h}h${-w}Z`);
  }
  return null;
}
