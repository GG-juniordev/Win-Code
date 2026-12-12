// Shared interface pieces: icons, menus, popovers and dialogs.
import { XcodeTooltip } from './Tooltip';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Braces, ChevronDown, ChevronRight, ChevronUp, File, FileText, Folder, Image as ImageIcon, Package, Search, Settings2, X, type LucideIcon } from 'lucide-react';
import { languageIcon } from './fileIcons';
import { set, useStore } from './store';

/** Projects get a small blue tile, like Xcode's. */
export const ProjectIcon = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <rect x="0.5" y="0.5" width="15" height="15" rx="3.6" fill="#2F8BFF" />
    <g transform="rotate(40 8 8)" fill="#fff"><rect x="4.6" y="3.2" width="6.8" height="3.4" rx="0.9" /><rect x="7.1" y="6" width="1.8" height="7" rx="0.8" fillOpacity=".85" /></g>
  </svg>
);

const GIT: Record<string, [string, string]> = { A: ['added', 'Added'], M: ['modified', 'Modified'], D: ['deleted', 'Deleted'], R: ['modified', 'Renamed'], U: ['deleted', 'Conflict'] };
export const GitBadge = ({ letter }: { letter: string }) => <XcodeTooltip label={GIT[letter]?.[1]}><span className={`badge ${GIT[letter]?.[0] ?? ''}`}>{letter}</span></XcodeTooltip>;


export const Icon = ({ as: As, size = 14, className }: { as: LucideIcon; size?: number; className?: string }) => <As size={size} strokeWidth={1.5} className={className} aria-hidden />;

/** Swift source files use the language's familiar orange bird. */
const SwiftFile = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <rect x="0.5" y="0.5" width="15" height="15" rx="3.6" fill="#F05138" />
    <path d="M2.8 9.3c2.4 2.2 5.2 3 7.6 1.9 1-.5 1.9-.4 2.8.8.2-1.3-.1-2.2-.8-2.9.6-2.1-.4-4.3-2.6-5.9.9 1.4 1.2 2.8.8 4.1C8.800 6 7 4.600 5.400 3c.9 1.500 1.900 2.700 3 3.900C6.700 5.900 5.200 4.800 3.700 3.500c1.300 2 3 3.800 5 5.300-1.700.8-3.800.9-5.900.5z" fill="#fff" />
  </svg>
);
/** WinCode's own mark: a hammer over a code bracket. */
export const Logo = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="WinCode logo">
    <defs><linearGradient id="logo" x2="1" y2="1"><stop stopColor="#4FB4FF" /><stop offset="1" stopColor="#0A5BE0" /></linearGradient></defs>
    <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#logo)" />
    <path d="M23 22 12 32l11 10M41 22l11 10-11 10" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" />
    <g transform="rotate(38 32 32)"><rect x="28.500" y="24" width="7" height="28" rx="2.500" fill="#FFD27A" /><rect x="20" y="14" width="24" height="12" rx="3" fill="#fff" /></g>
  </svg>
);
const AssetFile = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <rect x="1" y="1" width="14" height="14" rx="3" fill="#3A8DFF" />
    {[[3.6, 3.6], [8.7, 3.6], [3.6, 8.7], [8.7, 8.7]].map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width="3.7" height="3.7" rx="0.9" fill="#fff" />)}
  </svg>
);
const PackageFile = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <path d="M8 1 14.500 4.500 8 8 1.500 4.500z" fill="#FFC44D" /><path d="M1.500 4.500 8 8v7L1.500 11.500z" fill="#FF8A3D" /><path d="M14.500 4.500 8 8v7l6.500-3.500z" fill="#C96BFF" />
  </svg>
);
export function FileIcon({ name, dir, size = 14 }: { name: string; dir?: boolean; size?: number }) {
  if (dir) return <Folder size={size} strokeWidth={1.5} color="#4A9EFF" fill="#4A9EFF" fillOpacity={0.35} aria-hidden />;
  if (name === 'Package.swift') return <PackageFile size={size} />;
  const own = languageIcon(name, size);
  if (own) return own;
  const ext = name.split('.').at(-1)!.toLowerCase();
  if (ext === 'swift') return <SwiftFile size={size} />;
  if (ext === 'xcassets') return <AssetFile size={size} />;
  const [As, color] = (({ md: [FileText, '#8AB4F8'], txt: [FileText, '#9A9AA0'], json: [Braces, '#E5C07B'], plist: [Settings2, '#9A9AA0'], entitlements: [Settings2, '#E5C07B'], png: [ImageIcon, '#64D2FF'], jpg: [ImageIcon, '#64D2FF'], svg: [ImageIcon, '#64D2FF'], yml: [FileText, '#FF7B72'], resolved: [Package, '#9A9AA0'] }) as Record<string, [LucideIcon, string]>)[ext] ?? [File, '#9A9AA0'];
  return <As size={size} strokeWidth={1.5} color={color} aria-hidden />;
}
export const ErrorIcon = ({ size = 12 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden><path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z" fill="currentColor" /><path d="m5.500 5.500 5 5m0-5-5 5" stroke="#fff" strokeWidth="1.600" strokeLinecap="round" /></svg>;
export const WarningIcon = ({ size = 12 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden><path d="M8 1.500 15.200 14a.6.6 0 0 1-.5.900H1.300a.6.6 0 0 1-.5-.900z" fill="currentColor" /><path d="M8 6v4" stroke="#1F1F24" strokeWidth="1.600" strokeLinecap="round" /><circle cx="8" cy="12.300" r="0.950" fill="#1F1F24" /></svg>;
export const IssueIcon = ({ severity, size }: { severity: string; size?: number }) => <span className={severity === 'error' ? 'text-error' : 'text-warning'} style={{ display: 'flex', flex: 'none' }}>{severity === 'error' ? <ErrorIcon size={size} /> : <WarningIcon size={size} />}</span>;

// MARK: Popovers and menus

export function Popover({ anchor, onClose, children, align = 'start', className = '', hidden = false }: { hidden?: boolean; anchor: DOMRect; onClose: () => void; children: ReactNode; align?: 'start' | 'center' | 'end'; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current!;
    const left = align === 'start' ? anchor.left : align === 'end' ? anchor.right - w : anchor.left + anchor.width / 2 - w / 2;
    const below = anchor.bottom + 4 + h <= innerHeight - 6;
    setAt({ left: Math.max(6, Math.min(left, innerWidth - w - 6)), top: Math.max(6, below ? anchor.bottom + 4 : anchor.top - h - 4 > 6 ? anchor.top - h - 4 : innerHeight - h - 6) });
  }, [anchor, align, children]);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    addEventListener('blur', onClose);
    return () => { removeEventListener('keydown', key, true); removeEventListener('blur', onClose); };
  }, [onClose]);
  return createPortal(
    <>
      <div className="scrim" style={hidden ? { display: 'none' } : undefined} onMouseDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} className={`popover ${className}`} style={{ ...at, ...(hidden ? { opacity: 0, pointerEvents: 'none' } : {}) }}>{children}</div>
    </>,
    document.body,
  );
}

export interface MenuItem { label?: string; key?: string; icon?: ReactNode; run?: () => void; disabled?: boolean; checked?: boolean; title?: string; items?: MenuItem[]; note?: ReactNode }

export function Menu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const [sub, setSub] = useState<{ i: number; rect: DOMRect } | null>(null);
  const [at, setAt] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const usable = (i: number) => items[i] && items[i].label !== undefined && !items[i].disabled;
  const choose = (i: number) => { if (!usable(i) || items[i].items) return; onClose(); items[i].run?.(); };
  const key = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (dir) { let i = at; for (let n = 0; n < items.length; n++) { i = (i + dir + items.length) % items.length; if (usable(i)) break; } setAt(i); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); choose(at); }
  };
  return (
    <div ref={ref} role="menu" tabIndex={-1} onKeyDown={key} style={{ minWidth: 180, maxHeight: '75vh' }} className={items.length > 24 ? 'scroll' : ''}>
      {items.map((m, i) => {
        if (m.title) return <div key={i} className="menu-title">{m.title}</div>;
        if (m.label === undefined) return <div key={i} className="menu-sep" />;
        return (
          <button key={i} type="button" role="menuitem" disabled={m.disabled} className={`menu-item ${at === i || sub?.i === i ? 'active' : ''}`} onMouseEnter={(e) => { setAt(-1); setSub(m.items ? { i, rect: e.currentTarget.getBoundingClientRect() } : null); }} onClick={() => choose(i)}>
            <i style={{ width: 12, fontStyle: 'normal' }}>{m.checked ? '✓' : ''}</i>{m.icon}<span>{m.label}</span>{m.note}{m.key && <kbd className="key">{m.key}</kbd>}{m.items && <ChevronRight size={12} />}
          </button>
        );
      })}
      {sub && items[sub.i]?.items && createPortal(<div className="popover" style={{ left: Math.min(sub.rect.right - 2, innerWidth - 300), top: Math.max(6, Math.min(sub.rect.top - 5, innerHeight - items[sub.i].items!.length * 22 - 30)), animation: 'none' }}><Menu items={items[sub.i].items!} onClose={onClose} /></div>, document.body)}
    </div>
  );
}

/** A button that opens a menu or custom popover. */
export function MenuButton({ items, content, children, className = 'tool', label, shortcut, align, disabled }: { items?: () => MenuItem[]; content?: (close: () => void) => ReactNode; children: ReactNode; className?: string; label?: string; shortcut?: string; align?: 'start' | 'center' | 'end'; disabled?: boolean }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const close = () => setRect(null);
  return (
    <>
      <XcodeTooltip label={label} shortcut={shortcut}><button type="button" className={className} aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(rect)} disabled={disabled} onClick={(e) => setRect(e.currentTarget.getBoundingClientRect())}>{children}</button></XcodeTooltip>
      {rect && <Popover anchor={rect} onClose={close} align={align}>{content ? content(close) : <Menu items={items!()} onClose={close} />}</Popover>}
    </>
  );
}

let openContext: ((x: number, y: number, items: MenuItem[]) => void) | null = null;
export const contextMenu = (e: React.MouseEvent, items: MenuItem[]) => { e.preventDefault(); e.stopPropagation(); openContext?.(e.clientX, e.clientY, items); };
export function ContextMenuHost() {
  const [state, setState] = useState<{ rect: DOMRect; items: MenuItem[] } | null>(null);
  openContext = (x, y, items) => setState({ rect: new DOMRect(x, y - 4, 0, 0), items });
  return state && <Popover anchor={state.rect} onClose={() => setState(null)}><Menu items={state.items} onClose={() => setState(null)} /></Popover>;
}

/** Shows the current question above everything else. */
export function AskHost() {
  const q = useStore((s) => s.question);
  const main = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const before = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const now = document.activeElement as HTMLElement | null;
    if (q) {
      // A second question can follow at once, so only remember places outside the alert.
      if (now && now !== document.body && !now.closest('.ask')) before.current = now;
      // Return must never confirm something destructive by accident.
      (q.danger ? cancel : main).current?.focus();
    } else if (!now || now === document.body) { if (before.current?.isConnected) before.current.focus(); }
  }, [q]);
  if (!q) return null;
  return (
    <div className="modal-scrim ask">
      <div className="modal" role="alertdialog" aria-label={q.title} aria-describedby="ask-message" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); q.answer('cancel'); } }}>
        <Logo size={52} />
        <b>{q.title}</b>
        {q.message && <p id="ask-message">{q.message}</p>}
        <div>
          <button ref={main} type="button" className={`button ${q.danger ? 'danger' : 'primary'}`} onClick={() => q.answer('action')}>{q.action}</button>
          {q.other && <button type="button" className="button" onClick={() => q.answer('other')}>{q.other}</button>}
          <button ref={cancel} type="button" className="button" onClick={() => q.answer('cancel')}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function Modal({ title, width, height, children, footer, onClose = () => set({ dialog: null }) }: { title: string; width: number; height?: number; children: ReactNode; footer?: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!ref.current?.contains(document.activeElement)) ref.current?.focus(); }, []);
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="modal" role="dialog" aria-label={title} tabIndex={-1} style={{ width, height, outline: 'none' }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <header><span className="flex-1">{title}</span><button type="button" className="tool" aria-label="Close" onClick={onClose}><X size={14} /></button></header>
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

// MARK: Controls

export const Tool = ({ icon, label, shortcut, onClick, on, disabled, size = 15 }: { icon: LucideIcon; label: string; shortcut?: string; onClick: () => void; on?: boolean; disabled?: boolean; size?: number }) => <XcodeTooltip label={label} shortcut={shortcut}><button type="button" className={`tool ${on ? 'on' : ''}`} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}><Icon as={icon} size={size} /></button></XcodeTooltip>;

export const FilterField = ({ value, onChange, placeholder = 'Filter' }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <label className="filter"><Search size={11} /><input value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />{value && <button type="button" aria-label="Clear" onClick={() => onChange('')}><X size={10} /></button>}</label>
);

export const Segmented = <T extends string>({ value, options, onChange }: { value: T; options: [T, ReactNode, string?][]; onChange: (v: T) => void }) => (
  <div className="segmented" role="group">{options.map(([v, label, title]) => <XcodeTooltip key={v} label={title}><button type="button" aria-pressed={v === value} aria-label={title} onClick={() => onChange(v)}>{label}</button></XcodeTooltip>)}</div>
);

/** Text field that commits on Enter or blur. */
export function Commit({ value, onCommit, className = 'field', placeholder, label }: { value: string; onCommit: (v: string) => void; className?: string; placeholder?: string; label: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <input className={className} value={text} placeholder={placeholder} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onCommit(text)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setText(value); } }} />;
}
export const NumberField = ({ value, onCommit, label }: { value: string; onCommit: (v: string) => void; label: string }) => (
  <div className="flex gap-1"><Commit value={value} label={label} placeholder="Auto" className="field flex-1" onCommit={onCommit} />
    <span className="stepper"><button type="button" aria-label={`Increase ${label}`} onClick={() => onCommit(String((Number(value) || 0) + 1))}><ChevronUp size={9} /></button><button type="button" aria-label={`Decrease ${label}`} onClick={() => onCommit(String(Math.max(0, (Number(value) || 0) - 1)))}><ChevronDown size={9} /></button></span></div>
);
export const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => <label className="flex items-center gap-1.5"><input type="checkbox" className="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>;
export const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="inspector-section"><h3>{title}</h3>{children}</section>;
export const Row = ({ name, children }: { name: string; children: ReactNode }) => <div className="inspector-row"><span className="name">{name}</span><div className="value">{children}</div></div>;
/** Says what belongs here and how to get it. */
export const Empty = ({ title, children }: { title?: string; children?: ReactNode }) => <div className="empty">{title && <b>{title}</b>}{children}</div>;
/** A path that wraps at folder boundaries instead of mid-word. */
export const Path = ({ path }: { path: string }) => <>{path.split('\\').map((p, i) => <span key={i}>{i > 0 && <>\<wbr /></>}{p}</span>)}</>;
export const Twisty = ({ open }: { open: boolean }) => <span className={`twisty ${open ? 'open' : ''}`}><ChevronRight size={11} strokeWidth={2} /></span>;

/** Drag handle for resizing a panel. */
export function Sash({ axis, value, min, max, invert, onChange }: { axis: 'x' | 'y'; value: number; min: number; max: number; invert?: boolean; onChange: (v: number) => void }) {
  return (
    <div className={`sash ${axis}`} role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} onPointerDown={(e) => {
      const start = axis === 'x' ? e.clientX : e.clientY;
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      document.body.classList.add('resizing');
      const move = (m: PointerEvent) => { const d = (axis === 'x' ? m.clientX : m.clientY) - start; onChange(Math.round(Math.max(min, Math.min(max, value + (invert ? -d : d))))); };
      const up = () => { el.removeEventListener('pointermove', move); document.body.classList.remove('resizing'); localStorage.setItem('sizes', JSON.stringify(useStore.getState().sizes)); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
    }} />
  );
}
export const resize = (k: 'left' | 'right' | 'bottom' | 'canvas') => (v: number) => set((s) => ({ sizes: { ...s.sizes, [k]: v } }));

export const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} hr ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
