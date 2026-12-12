// The app icon editor: an image on a solid or gradient background, sized and placed against Android's safe zone,
// previewed in the shapes iOS and Android launchers cut it to, then written into every place the project keeps icons.
import { useEffect, useId, useRef, useState } from 'react';
import { Crosshair, FolderOutput, ImagePlus } from 'lucide-react';
import { DEFAULT_ICON, fillGeometry, hexColor, imageBox, SAFE_ZONE, safeScale, SHAPE_PATHS, SHAPES, type IconFill, type IconShape, type IconSource, type IconSpec, type IconTarget, type IconTargetId } from '@shared/icons';
import { refreshTree } from './actions';
import { api, attempt, set, toast } from './store';
import { Check, Icon, Modal, Segmented } from './ui';

/** The icon as a launcher draws it: the background, the image, cut to `shape`, with the safe zone as a guide. */
export function IconPreview({ spec, source, shape, size, guides, label }: { spec: IconSpec; source: IconSource | null; shape: IconShape; size: number; guides?: boolean; label: string }) {
  const id = useId().replace(/:/g, '');
  const g = fillGeometry(spec.background, 0, 0, 100);
  const box = source ? imageBox(spec, source.width, source.height) : null;
  const paint = g.kind === 'solid' ? g.color : `url(#fill${id})`;
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox="0 0 100 100" className="icon-preview" data-shape={shape}>
      <defs>
        {g.kind === 'linear' && <linearGradient id={`fill${id}`} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}><stop offset="0" stopColor={g.from} /><stop offset="1" stopColor={g.to} /></linearGradient>}
        {g.kind === 'radial' && <radialGradient id={`fill${id}`} gradientUnits="userSpaceOnUse" cx={g.cx} cy={g.cy} r={g.r}><stop offset="0" stopColor={g.from} /><stop offset="1" stopColor={g.to} /></radialGradient>}
        <clipPath id={`shape${id}`}><path d={SHAPE_PATHS[shape]} /></clipPath>
      </defs>
      <g clipPath={`url(#shape${id})`}>
        <rect width="100" height="100" fill={paint} />
        {box && source && <image href={source.preview} x={box.x * 100} y={box.y * 100} width={box.width * 100} height={box.height * 100} preserveAspectRatio="none" />}
      </g>
      {guides && <circle className="safe-zone" cx="50" cy="50" r={SAFE_ZONE * 50} fill="none" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

const FILLS: [IconFill['kind'], string][] = [['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']];

/** A colour well with its hex value beside it. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => { const c = hexColor(text); if (c) onChange(c); else setText(value); };
  return (
    <div className="icon-row">
      <span>{label}</span>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <input className="field w-20" aria-label={`${label} Hex`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
    </div>
  );
}

function Slider({ label, value, min, max, step = 0.01, unit = '%', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="icon-row">
      <span>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{unit === '%' ? `${Math.round(value * 100)}%` : `${Math.round(value)}${unit}`}</output>
    </label>
  );
}

const summary = (t: IconTarget) => {
  const changed = t.files.filter((f) => f.exists && !f.removed).length;
  const removed = t.files.filter((f) => f.removed).length;
  const written = t.files.length - removed;
  return [`${written} ${written === 1 ? 'file' : 'files'}`, changed && `replaces ${changed}`, removed && `removes ${removed}`].filter(Boolean).join(' · ');
};

export function IconMakerDialog() {
  const [spec, setSpec] = useState<IconSpec>(DEFAULT_ICON);
  const [source, setSource] = useState<IconSource | null>(null);
  const [targets, setTargets] = useState<IconTarget[] | null>(null);
  const [off, setOff] = useState<Set<IconTargetId>>(new Set());
  const [guides, setGuides] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    void attempt(api.invoke('icon:state')).then((s) => {
      if (!s) return;
      setSpec(s.spec);
      setSource(s.source);
      setTargets(s.targets);
      loaded.current = true;
    });
  }, []);
  // Which files are written depends on the background's kind, and on whether the image has see-through parts.
  useEffect(() => {
    if (!loaded.current) return;
    void api.invoke('icon:targets', spec).then(setTargets).catch(() => {});
  }, [spec.background.kind, source?.transparent, source?.name]);

  const patch = (p: Partial<IconSpec>) => setSpec((s) => ({ ...s, ...p }));
  const fill = (f: Partial<{ color: string; from: string; to: string; angle: number }>) => setSpec((s) => ({ ...s, background: { ...s.background, ...f } as IconFill }));
  const kind = (k: IconFill['kind']) => setSpec((s) => {
    const b = s.background;
    const first = b.kind === 'solid' ? b.color : b.from;
    const second = b.kind === 'solid' ? b.color : b.to;
    return { ...s, background: k === 'solid' ? { kind: 'solid', color: first } : k === 'linear' ? { kind: 'linear', from: first, to: second, angle: b.kind === 'linear' ? b.angle : 160 } : { kind: 'radial', from: first, to: second } };
  });

  const use = (picked: IconSource | null | undefined) => {
    if (!picked) return;
    setSource(picked);
    // A new image starts centred, as large as the safe zone allows.
    setSpec((s) => ({ ...s, x: 0, y: 0, scale: safeScale(picked.width, picked.height) }));
  };
  const choose = async () => use(await attempt(api.invoke('icon:import')));
  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) use(await attempt(api.invoke('icon:import', { name: file.name, data: new Uint8Array(await file.arrayBuffer()) })));
  };

  const chosen = (targets ?? []).filter((t) => !off.has(t.id));
  const generate = async () => {
    setBusy(true);
    try {
      const r = await attempt(api.invoke('icon:export', spec, chosen.map((t) => t.id)));
      if (!r) return;
      set({ dialog: null });
      void refreshTree();
      // Notes were shown under Write To before generating.
      toast(`Wrote ${r.written} icon files${r.removed ? ` and removed ${r.removed}` : ''}${r.shown ? '; the phones show the new icon' : ''}.`);
    } finally {
      setBusy(false);
    }
  };
  const exportTo = async () => {
    setBusy(true);
    try {
      const r = await attempt(api.invoke('icon:exportTo', spec));
      if (r) toast(`Wrote ${r.written} icon files to ${r.folder}.`);
    } finally {
      setBusy(false);
    }
  };

  const bg = spec.background;
  return (
    <Modal
      title="App Icon"
      width={920}
      footer={(
        <>
          <button type="button" className="button mr-auto" disabled={!source || busy} onClick={() => void exportTo()}><Icon as={FolderOutput} size={12} /> Export to Folder…</button>
          <button type="button" className="button" onClick={() => set({ dialog: null })}>Cancel</button>
          <button type="button" className="button primary" disabled={!source || !chosen.length || busy} onClick={() => void generate()}>{busy ? 'Generating…' : 'Generate Icons'}</button>
        </>
      )}
    >
      <div className={`icon-maker ${dragging ? 'dragging' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={(e) => void drop(e)}>
        <div className="icon-controls">
          <section aria-label="Image">
            <h3>Image</h3>
            <button type="button" className="icon-source" onClick={() => void choose()}>
              <Icon as={ImagePlus} size={18} />
              {source ? <span><b>{source.name}</b><small>{source.format.toUpperCase()} · {source.width} × {source.height}</small></span> : <span><b>Choose Image…</b><small>or drop a PNG, JPEG, SVG or WebP here</small></span>}
            </button>
          </section>
          <section aria-label="Background">
            <h3>Background</h3>
            <Segmented value={bg.kind} options={FILLS.map(([k, name]) => [k, name, `${name} Background`])} onChange={kind} />
            {bg.kind === 'solid'
              ? <ColorField label="Color" value={bg.color} onChange={(color) => fill({ color })} />
              : (
                <>
                  <ColorField label={bg.kind === 'radial' ? 'Center' : 'Start'} value={bg.from} onChange={(from) => fill({ from })} />
                  <ColorField label={bg.kind === 'radial' ? 'Edge' : 'End'} value={bg.to} onChange={(to) => fill({ to })} />
                  {bg.kind === 'linear' && <Slider label="Angle" value={bg.angle} min={0} max={360} step={1} unit="°" onChange={(angle) => fill({ angle })} />}
                </>
              )}
          </section>
          <section aria-label="Size and Position">
            <h3>Size and Position</h3>
            <Slider label="Scale" value={spec.scale} min={0.1} max={1.5} onChange={(scale) => patch({ scale })} />
            <Slider label="Horizontal" value={spec.x} min={-0.5} max={0.5} onChange={(x) => patch({ x })} />
            <Slider label="Vertical" value={spec.y} min={-0.5} max={0.5} onChange={(y) => patch({ y })} />
            <div className="flex gap-2">
              <button type="button" className="button" disabled={!source} onClick={() => source && patch({ scale: safeScale(source.width, source.height), x: 0, y: 0 })}><Icon as={Crosshair} size={12} /> Fit Safe Zone</button>
              <button type="button" className="button" onClick={() => patch({ x: 0, y: 0 })}>Center</button>
            </div>
            <Check checked={guides} onChange={setGuides}>Show Safe Zone</Check>
          </section>
        </div>
        <div className="icon-stage">
          <div className="icon-shapes">
            {SHAPES.map((s) => (
              <figure key={s.id}>
                <IconPreview spec={spec} source={source} shape={s.id} size={150} guides={guides} label={`${s.name} icon`} />
                <figcaption>{s.name}</figcaption>
              </figure>
            ))}
          </div>
          <div className="icon-small" aria-label="Small sizes">
            {[60, 40, 29].map((n) => <IconPreview key={`i${n}`} spec={spec} source={source} shape="ios" size={n} label={`iOS icon at ${n} points`} />)}
            <span className="divider" />
            {[48, 36].map((n) => <IconPreview key={`a${n}`} spec={spec} source={source} shape="circle" size={n} label={`Android icon at ${n} dp`} />)}
          </div>
          <section className="icon-targets" aria-label="Write To">
            <h3>Write To</h3>
            {targets === null ? <p className="text-secondary">Looking for the app’s icon folders…</p>
              : targets.length === 0 ? <p className="text-secondary">This project has no iOS, Android or Expo app folder to put an icon in. Export to a folder instead.</p>
                : targets.map((t) => (
                  <div key={t.id} className="icon-target">
                    <Check checked={!off.has(t.id)} onChange={(on) => setOff((o) => { const n = new Set(o); if (on) n.delete(t.id); else n.add(t.id); return n; })}>
                      <b>{t.name}</b>
                    </Check>
                    <code title={t.folder}>{t.folder}</code>
                    <span className="text-secondary">{summary(t)}</span>
                    {t.notes.map((n) => <p key={n} className="text-warning">{n}</p>)}
                  </div>
                ))}
          </section>
        </div>
      </div>
    </Modal>
  );
}
