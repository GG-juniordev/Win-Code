import { useEffect, useRef, useState } from 'react';
import { XcodeTooltip } from './Tooltip';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, CornerDownRight, Pause, Play, Tag, Trash2 } from 'lucide-react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { consoleInput, toggleAllBreakpoints } from './actions';
import { commands } from './commands';
import { isDark } from './editor';
import { api, attempt, set, useStore } from './store';
import { Empty, FilterField, MenuButton, Segmented, Tool, Twisty } from './ui';

export function DebugArea() {
  const tab = useStore((s) => s.debugTab);
  const paused = useStore((s) => s.paused);
  const running = useStore((s) => s.running);
  const on = useStore((s) => s.breakpointsOn);
  const frame = paused?.frames[paused.frame];
  return (
    <>
      <div className="debugbar">
        <Tool icon={Tag} size={14} label="Activate or deactivate breakpoints" shortcut="Ctrl+Y" on={on} onClick={toggleAllBreakpoints} />
        <Tool icon={paused ? Play : Pause} size={14} label={paused ? 'Continue' : 'Pause'} shortcut="F5" disabled={!running?.debug} onClick={commands.continue.run} />
        <Tool icon={CornerDownRight} size={14} label="Step Over" shortcut="F6" disabled={!paused} onClick={commands.stepOver.run} />
        <Tool icon={ArrowDownToLine} size={14} label="Step Into" shortcut="F7" disabled={!paused} onClick={commands.stepInto.run} />
        <Tool icon={ArrowUpFromLine} size={14} label="Step Out" shortcut="F8" disabled={!paused} onClick={commands.stepOut.run} />
        <span className="flex-1 truncate px-2 text-[11px] text-secondary">{running ? running.name : ''}{frame ? ` › Thread ${paused!.threadId} › ${paused!.frame} ${frame.name}` : ''}</span>
        <Segmented value={tab} onChange={(debugTab) => set({ debugTab })} options={[['console', 'Console'], ['terminal', 'Terminal']]} />
        <Tool icon={Trash2} size={13} label="Clear Console" shortcut="Ctrl+K" onClick={() => set({ console: [] })} />
      </div>
      <div className="flex min-h-0 flex-1" style={{ display: tab === 'console' ? 'flex' : 'none' }}>
        {running && !running.preview && <Variables />}
        <Console />
      </div>
      <Terminal visible={tab === 'terminal'} />
    </>
  );
}

// MARK: Variables

interface Variable { name: string; value: string; type?: string; variablesReference: number }
const fetchVariables = async (ref: number) => ((await api.invoke('debug:request', 'variables', { variablesReference: ref }).catch(() => ({ variables: [] }))) as { variables: Variable[] }).variables;

function Variables() {
  const paused = useStore((s) => s.paused);
  const [list, setList] = useState<Variable[]>([]);
  const [filter, setFilter] = useState('');
  const frame = paused?.frames[paused.frame]?.id;
  useEffect(() => {
    let live = true;
    setList([]);
    if (frame !== undefined) void (api.invoke('debug:request', 'scopes', { frameId: frame }) as Promise<{ scopes: { name: string; variablesReference: number }[] }>).then(async (r) => {
      // Show locals, or globals for top-level code, where variables have no function to belong to.
      let all: Variable[] = [];
      for (const s of r.scopes.filter((x) => !/register/i.test(x.name))) if (!all.length) all = await fetchVariables(s.variablesReference);
      if (live) setList(all);
    }).catch(() => {});
    return () => { live = false; };
  }, [frame]);
  return (
    <div className="flex w-[42%] min-w-40 flex-col border-r border-divider">
      <div className="scroll list min-h-0 flex-1 py-1" aria-label="Variables">{paused ? list.filter((v) => v.name.toLowerCase().includes(filter.toLowerCase())).map((v) => <VariableRow key={v.name} v={v} depth={0} />) : <Empty title="Running">Variables appear when the program pauses.</Empty>}</div>
      <div className="filterbar"><FilterField value={filter} onChange={setFilter} /></div>
    </div>
  );
}
function VariableRow({ v, depth }: { v: Variable; depth: number }) {
  const [children, setChildren] = useState<Variable[] | null>(null);
  const can = v.variablesReference > 0;
  const toggle = async () => { if (can) setChildren(children ? null : await fetchVariables(v.variablesReference)); };
  return (
    <>
      <XcodeTooltip label={`${v.name}: ${v.type ?? ''} = ${v.value}`}><button type="button" className="row font-mono" style={{ paddingLeft: 6 + depth * 14, fontSize: 11 }} onClick={() => void toggle()}>{can ? <Twisty open={Boolean(children)} /> : <span className="twisty" />}<b className="font-medium">{v.name}</b><span className="meta">{v.type && `(${v.type})`}</span><span className="label">{v.value}</span></button></XcodeTooltip>
      {children?.map((c, i) => <VariableRow key={`${c.name}${i}`} v={c} depth={depth + 1} />)}
    </>
  );
}

// MARK: Console and terminal

const SCOPES = { all: 'All Output', app: 'App Output', server: 'Preview Server' };

function Console() {
  const [scope, setScope] = useState<keyof typeof SCOPES>('all');
  const lines = useStore((s) => s.console);
  const running = useStore((s) => s.running);
  const paused = useStore((s) => s.paused);
  const [filter, setFilter] = useState('');
  const [input, setInput] = useState('');
  const history = useRef<string[]>([]);
  const at = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => { if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [lines]);
  const interactive = running && !running.preview;
  const shown = lines.filter((l) => (scope === 'all' || (l.origin === 'Preview Server') === (scope === 'server')) && l.text.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div ref={ref} className="console scroll" role="log" aria-label="Console" onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 20; }}>
        {!shown.length && !interactive && <Empty>{lines.length ? 'No matching output' : 'Output from print() and connected phones appears here.'}</Empty>}
        {shown.map((l, i) => <span key={i} className={l.kind}>{l.origin && <b className={`origin ${l.origin === 'Preview Server' ? 'server' : ''}`}>{l.origin}</b>}{l.text}</span>)}
      </div>
      {interactive && (
        <form className="console-input" onSubmit={(e) => { e.preventDefault(); if (input) history.current.push(input); at.current = history.current.length; void attempt(consoleInput(input)); setInput(''); }}>
          <span className="text-success">{paused ? '(lldb)' : '›'}</span>
          <input value={input} aria-label={paused ? 'Debugger command' : 'Program input'} placeholder={paused ? 'po expression' : 'Send input to the program'} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => {
            const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
            if (d) { at.current = Math.max(0, Math.min(history.current.length, at.current + d)); setInput(history.current[at.current] ?? ''); e.preventDefault(); }
          }} />
        </form>
      )}
      <div className="filterbar"><MenuButton className="tool label-tool" label="Console output" items={() => (Object.keys(SCOPES) as (keyof typeof SCOPES)[]).map((k) => ({ label: SCOPES[k], checked: k === scope, run: () => setScope(k) }))}><span>{SCOPES[scope]}</span><ChevronDown size={10} /></MenuButton><FilterField value={filter} onChange={setFilter} /></div>
    </div>
  );
}

function Terminal({ visible }: { visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(visible);
  const trusted = useStore((s) => s.project?.trusted);
  const root = useStore((s) => s.project?.root);
  const appearance = useStore((s) => s.settings.appearance);
  const term = useRef<XTerm | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const theme = () => { const css = getComputedStyle(document.documentElement); return { background: css.getPropertyValue('--editor').trim(), foreground: isDark() ? '#dfdfe0' : '#262626', cursor: css.getPropertyValue('--accent').trim(), cursorAccent: '#fff', selectionBackground: isDark() ? '#2E4D7B' : '#A4CDFF', ...(isDark() ? {} : { yellow: '#946800', brightYellow: '#7a5600', white: '#555', brightWhite: '#222', cyan: '#0f7f8f' }) }; };
  useEffect(() => { if (visible) { setStarted(true); requestAnimationFrame(() => { fit.current?.fit(); term.current?.focus(); }); } }, [visible]);
  useEffect(() => { if (term.current) term.current.options.theme = theme(); }, [appearance]);
  useEffect(() => {
    if (!started || !trusted || !host.current) return;
    const t = new XTerm({ fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--code-font'), fontSize: 12, lineHeight: 1.2, cursorBlink: true, theme: theme(), scrollback: 5000 });
    const f = new FitAddon();
    t.loadAddon(f);
    t.open(host.current);
    f.fit();
    term.current = t;
    fit.current = f;
    let id = 0;
    let closed = false;
    const off = [api.on('pty:data', (d) => { if (d.id === id) t.write(d.data); }), api.on('pty:exit', (d) => { if (d.id === id) t.write('\r\n[Process completed]\r\n'); })];
    void attempt(api.invoke('pty:start', t.cols, t.rows)).then((n) => { id = n ?? 0; if (closed && n) void api.invoke('pty:kill', n); });
    t.onData((d) => void api.invoke('pty:write', id, d));
    t.onResize(({ cols, rows }) => void api.invoke('pty:resize', id, cols, rows));
    const o = new ResizeObserver(() => { if (host.current?.clientHeight) f.fit(); });
    o.observe(host.current);
    return () => { closed = true; off.forEach((x) => x()); o.disconnect(); if (id) void api.invoke('pty:kill', id); t.dispose(); term.current = null; };
  }, [started, trusted, root]);
  return <div className="min-h-0 flex-1" style={{ display: visible ? 'block' : 'none' }}>{trusted ? <div ref={host} className="h-full" aria-label="Terminal" /> : <Empty>Trust this project to use the terminal.</Empty>}</div>;
}
