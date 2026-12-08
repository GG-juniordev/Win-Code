// Call tree of the last Time Profiler recording.
import { XcodeTooltip } from './Tooltip';
import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { openFile } from './navigate';
import { callTree, heaviest, hideSystem, invert, type CallNode } from './profile';
import { baseName, useStore } from './store';
import { Check, Empty } from './ui';

export function TimeProfiler() {
  const profile = useStore((s) => s.profile);
  const root = useStore((s) => s.project!.root.toLowerCase());
  const [hidden, setHidden] = useState(true);
  const [inverted, setInverted] = useState(false);
  const [toggled, setToggled] = useState<{ of: CallNode[]; keys: Set<string> } | null>(null);
  const tree = useMemo(() => {
    if (!profile) return [];
    const mine = hidden ? hideSystem(profile.root, (n) => Boolean(n.file?.toLowerCase().startsWith(`${root}\\`) && !/\\\.build\\|<compiler-generated>/.test(n.file))) : profile.root;
    return callTree(inverted ? invert(mine) : mine);
  }, [profile, hidden, inverted, root]);
  const first = useMemo(() => heaviest(tree), [tree]);
  if (!profile) return <Empty title="No Recording">Choose Product › Profile to see where time is spent.</Empty>;
  const all = tree.reduce((n, t) => n + t.total, 0);
  if (!all) return <Empty title="Nothing Recorded">{profile.kind === 'program' ? 'The program finished or was idle before any samples were taken.' : 'Use the app in the canvas while recording.'}</Empty>;
  const open = toggled?.of === tree ? toggled.keys : first;
  const flip = (n: CallNode) => { const keys = new Set(open); if (!keys.delete(n.key)) keys.add(n.key); setToggled({ of: tree, keys }); };
  const amount = (n: number) => (profile.unit === 'ms' ? `${n.toFixed(1)} ms` : String(n));
  const rows = (list: CallNode[], depth: number): React.ReactNode[] => list.flatMap((n) => [
    <tr key={n.key} onDoubleClick={() => { if (n.file) void openFile(n.file, n.line); }}>
      <td><i className="weight" style={{ width: `${(n.total / all) * 100}%` }} /><span>{((n.total / all) * 100).toFixed(1)}%</span></td>
      <td>{amount(n.total)}</td><td>{n.self ? amount(n.self) : ''}</td>
      <td><div className="flex items-center" style={{ paddingLeft: depth * 14 }}><button type="button" className="twist" aria-label={open.has(n.key) ? `Collapse ${n.name}` : `Expand ${n.name}`} style={{ visibility: n.children.length ? 'visible' : 'hidden', rotate: open.has(n.key) ? '90deg' : undefined }} onClick={() => flip(n)}><ChevronRight size={11} /></button>{n.file?.toLowerCase().startsWith(root) ? <XcodeTooltip label={`${n.name}, ${n.file}`}><button type="button" className="symbol own" onClick={() => void openFile(n.file!, n.line)}>{n.name}</button></XcodeTooltip> : <span className="symbol text-secondary">{n.name}</span>}</div></td>
      <td className="text-tertiary">{n.file ? `${baseName(n.file)}${n.line ? `:${n.line}` : ''}` : ''}</td>
    </tr>,
    ...(open.has(n.key) ? rows(n.children, depth + 1) : []),
  ]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-4 border-b border-divider px-3 py-1.5">
        <b>{profile.name}</b><span className="text-secondary">{profile.seconds.toFixed(1)} s, {profile.samples} {profile.unit === 'ms' ? 'screens drawn' : 'samples'}</span><span className="flex-1" />
        <Check checked={hidden} onChange={setHidden}>Hide System Code</Check><Check checked={inverted} onChange={setInverted}>Invert Call Tree</Check>
      </div>
      <div className="scroll min-h-0 flex-1"><table className="calls"><thead><tr><th>Weight</th><th>{profile.unit === 'ms' ? 'Time' : 'Samples'}</th><th>Self</th><th>Function</th><th>Location</th></tr></thead><tbody>{rows(tree, 0)}</tbody></table></div>
      <div className="statusline">{profile.kind === 'preview' ? 'Measured in the preview engine, not on an iPhone' : `Release build, ${Math.round(profile.samples / Math.max(0.1, profile.seconds))} samples a second. Recording slows the program.`}</div>
    </div>
  );
}
