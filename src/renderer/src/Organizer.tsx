// Archived builds with their size, and crash reports.
import { XcodeTooltip } from './Tooltip';
import { useEffect, useState } from 'react';
import { Bug, Monitor, Smartphone } from 'lucide-react';
import type { Archive, CrashReport, SizeReport } from '@shared/types';
import { archive as makeArchive } from './actions';
import { openFile } from './navigate';
import { api, attempt, baseName, confirmed, get, set, toast, useStore } from './store';
import { ago, Empty, Icon, IssueIcon, Modal, Segmented } from './ui';

const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function OrganizerWindow() {
  const [tab, setTab] = useState<'archives' | 'crashes'>('archives');
  const [items, setItems] = useState<{ archives: Archive[]; crashes: CrashReport[] } | null>(null);
  const [picked, setPicked] = useState('');
  const saved = useStore((s) => s.crashes);
  const project = useStore((s) => s.project);
  const load = async () => { const r = await attempt(api.invoke('organizer:list')); if (r) setItems(r); };
  useEffect(() => { void load(); }, [saved]);
  const archives = items?.archives ?? [];
  const crashes = items?.crashes ?? [];
  const archive = archives.find((a) => a.id === picked) ?? archives[0];
  const crash = crashes.find((c) => c.id === picked) ?? crashes[0];
  const remove = async (kind: 'archive' | 'crash', id: string, name: string) => {
    if (!(await confirmed({ title: `Delete this ${kind === 'crash' ? 'crash report' : 'archive'} of ${name}?`, message: 'You can’t undo this.', action: 'Delete', danger: true }))) return;
    await attempt(api.invoke('organizer:remove', kind, id));
    void load();
  };
  const importCrash = async () => { const c = await attempt(api.invoke('organizer:importCrash')); if (!c) return; await load(); setPicked(c.id); };
  return (
    <Modal title="Organizer" width={900} height={580}>
      <div className="grid h-full grid-cols-[250px_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col border-r border-divider">
          <div className="grid place-items-center py-2"><Segmented value={tab} onChange={setTab} options={[['archives', 'Archives'], ['crashes', 'Crashes']]} /></div>
          <div className="scroll list min-h-0 flex-1">
            {tab === 'archives' ? archives.map((a) => <button key={a.id} type="button" className={`row tall ${a === archive ? 'selected' : ''}`} onClick={() => setPicked(a.id)}><Icon as={a.kind === 'ios' ? Smartphone : Monitor} size={16} /><span className="label"><b>{a.name}</b><br /><span className="meta">{new Date(a.createdAt).toLocaleString()}</span></span></button>)
              : crashes.map((c) => <button key={c.id} type="button" className={`row tall ${c === crash ? 'selected' : ''}`} onClick={() => setPicked(c.id)}><Icon as={Bug} size={16} /><span className="label"><b>{c.app}</b> <span className="meta">{ago(c.createdAt)}</span><br /><span className="meta">{c.reason}</span></span></button>)}
          </div>
          <div className="grid border-t border-divider p-2">{tab === 'archives' ? <XcodeTooltip label={project?.usesSwiftUI ? 'iPhone apps are archived by cloud builds' : undefined}><button type="button" className="button" disabled={!project || project.usesSwiftUI} onClick={() => { set({ dialog: null }); void makeArchive(); }}>Archive Project</button></XcodeTooltip> : <button type="button" className="button" onClick={() => void importCrash()}>Import .ips File…</button>}</div>
        </div>
        {tab === 'archives' ? archive ? <ArchiveView key={archive.id} archive={archive} remove={() => void remove('archive', archive.id, archive.name)} /> : <Empty title="No Archives">Archive a command line tool, or download a cloud build of an iPhone app.</Empty>
          : crash ? <CrashView key={crash.id} crash={crash} remove={() => void remove('crash', crash.id, crash.app)} /> : <Empty title="No Crashes">Programs that crash while running from WinCode appear here. You can also import reports from an iPhone, found in Settings › Privacy & Security › Analytics & Improvements › Analytics Data.</Empty>}
      </div>
    </Modal>
  );
}

function ArchiveView({ archive, remove }: { archive: Archive; remove: () => void }) {
  const [report, setReport] = useState<SizeReport | null>(null);
  useEffect(() => { void attempt(api.invoke('organizer:size', archive.id)).then((r) => r && setReport(r)); }, [archive.id]);
  return (
    <div className="scroll min-h-0 p-4">
      <div className="mb-4 flex items-center gap-2"><div className="flex-1"><h2 className="text-[17px] font-semibold">{archive.name}</h2><span className="text-secondary">{archive.kind === 'ios' ? 'iPhone app from a cloud build' : 'Windows program. Other PCs need the Swift runtime to run it.'}</span></div><button type="button" className="button" onClick={() => void api.invoke('organizer:reveal', archive.id)}>Show in Explorer</button><button type="button" className="button text-error" onClick={remove}>Delete</button></div>
      {!report ? <span className="text-tertiary">Measuring…</span> : <>
        <p className="mb-2"><b>{size(report.total)}</b> installed{report.download !== undefined && <>, <b>{size(report.download)}</b> to download</>}</p>
        <table className="sizes"><tbody>{report.kinds.map((k) => <tr key={k.name}><td>{k.name}</td><td><i style={{ width: `${(k.size / Math.max(1, report.kinds[0].size)) * 100}%` }} /></td><td>{size(k.size)}</td></tr>)}</tbody></table>
        <h3 className="mt-5 mb-1 font-semibold">Largest Files</h3>
        <table className="sizes"><tbody>{report.files.map((f) => <tr key={f.name}><td colSpan={2} className="select-text">{f.name}</td><td>{size(f.size)}</td></tr>)}</tbody></table>
      </>}
    </div>
  );
}

function CrashView({ crash, remove }: { crash: CrashReport; remove: () => void }) {
  const [raw, setRaw] = useState(false);
  const jump = async (file: string, line?: number) => {
    const path = get().project ? await api.invoke('organizer:locate', file).catch(() => null) : null;
    if (path) { set({ dialog: null }); void openFile(path, line); } else toast(`${baseName(file.replace(/\//g, '\\'))} is not in the open project`, true);
  };
  return (
    <div className="scroll min-h-0 p-4">
      <div className="mb-3 flex items-start gap-2"><div className="min-w-0 flex-1"><h2 className="text-[17px] font-semibold">{crash.reason}</h2><span className="text-secondary">{[crash.app + (crash.version ? ` ${crash.version}` : ''), crash.device ?? 'This PC', new Date(crash.createdAt).toLocaleString()].join(', ')}</span></div><Segmented value={raw ? 'raw' : 'stack'} onChange={(v) => setRaw(v === 'raw')} options={[['stack', 'Threads'], ['raw', 'Full Report']]} /><button type="button" className="button text-error" onClick={remove}>Delete</button></div>
      {crash.note && <p className="mb-3 flex gap-2"><IssueIcon severity="warning" /><span>{crash.note}</span></p>}
      {raw ? <pre className="m-0 font-mono text-[11px] leading-[1.45] whitespace-pre-wrap select-text">{crash.raw}</pre> : [...crash.threads].sort((a, b) => Number(b.crashed) - Number(a.crashed)).map((t) => (
        <details key={t.name} open={t.crashed}><summary className="py-1 font-semibold">{t.name}{t.crashed && <span className="text-error"> crashed</span>}</summary>
          <table className="frames"><tbody>{t.frames.map((f, i) => <tr key={i} className={f.file ? '' : 'text-tertiary'}><td>{i}</td><td className="select-text">{f.name}</td><td>{f.file ? <button type="button" className="text-accent" onClick={() => void jump(f.file!, f.line)}>{baseName(f.file.replace(/\//g, '\\'))}{f.line ? `:${f.line}` : ''}</button> : f.image}</td></tr>)}</tbody></table>
        </details>
      ))}
    </div>
  );
}
