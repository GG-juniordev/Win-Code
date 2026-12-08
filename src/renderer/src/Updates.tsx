// Software Update window, and the toolbar button that leads to it.
import { useMemo } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { updateSettings } from './actions';
import { settle, unsavedFiles } from './editor';
import { api, attempt, confirmed, get, set, useStore } from './store';
import { XcodeTooltip } from './Tooltip';
import { Check, Empty, Icon, Logo, Modal } from './ui';

interface Line { kind: 'heading' | 'item' | 'text'; text: string }
/** Release notes as plain lines. They come from the internet, so none of their HTML is ever shown. */
export function readNotes(source: string): Line[] {
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (!/<(h\d|p|li|ul)\b/i.test(source)) return source.split('\n').map((l): Line => ({ kind: /^#+ /.test(l) ? 'heading' : /^\s*[-*] /.test(l) ? 'item' : 'text', text: tidy(l.replace(/^#+ |^\s*[-*] /, '').replace(/[*`]/g, '')) })).filter((l) => l.text && !/^-+$/.test(l.text));
  const body = new DOMParser().parseFromString(source, 'text/html').body;
  return [...body.querySelectorAll('h1, h2, h3, h4, li, p')].filter((e) => !e.parentElement?.closest('li')).map((e): Line => ({ kind: /^H/.test(e.tagName) ? 'heading' : e.tagName === 'LI' ? 'item' : 'text', text: tidy(e.textContent ?? '') })).filter((l) => l.text);
}

async function restart() {
  if (!(await settle(unsavedFiles()))) return;
  const { running, busy } = get();
  if ((busy || (running && !running.preview)) && !(await confirmed({ title: 'Restart WinCode now?', message: busy ? 'The build in progress will be stopped.' : `${running!.name} is still running and will be stopped.`, action: 'Restart' }))) return;
  set({ activity: 'Installing Update…' });
  await attempt(api.invoke('update:install'));
}

export function UpdateButton() {
  const u = useStore((s) => s.update);
  if (!['available', 'downloading', 'ready'].includes(u.status)) return null;
  const label = u.status === 'ready' ? 'Restart to Update' : u.status === 'downloading' ? `${u.percent ?? 0}%` : 'Update';
  return <XcodeTooltip label={`WinCode ${u.version} ${u.status === 'ready' ? 'is ready to install' : 'is available'}`}><button type="button" className="update-button" onClick={() => set({ dialog: 'update' })}><Icon as={ArrowDownToLine} size={12} />{label}</button></XcodeTooltip>;
}

export function UpdateWindow() {
  const u = useStore((s) => s.update);
  const automatic = useStore((s) => s.settings.autoUpdate);
  const notes = useMemo(() => readNotes(u.notes ?? ''), [u.notes]);
  const close = () => set({ dialog: null });
  const fresh = u.version && ['available', 'downloading', 'ready', 'error'].includes(u.status);
  const title = u.status === 'checking' ? 'Checking for Updates…' : u.status === 'error' && !u.version ? 'Couldn’t Check for Updates' : fresh ? `WinCode ${u.version}` : 'WinCode Is Up to Date';
  const about = u.status === 'ready' ? 'Downloaded. It installs when you quit, or restart now.' : u.status === 'error' ? u.message : fresh ? `You have ${u.current}.${u.size ? ` The download is ${Math.round(u.size / 1048576)} MB.` : ''}` : u.status === 'checking' ? `You have ${u.current}.` : `Version ${u.current} is the newest.`;
  return (
    <Modal title="Software Update" width={520} height={fresh ? 470 : 230} footer={<><span className="flex flex-1 items-center"><Check checked={automatic} onChange={(v) => void updateSettings({ autoUpdate: v })}>Check automatically</Check></span>
      <button type="button" className="button" onClick={close}>{fresh ? 'Later' : 'Done'}</button>
      {u.status === 'ready' ? <button type="button" className="button primary" onClick={() => void restart()}>Restart to Update</button>
        : fresh ? <button type="button" className="button primary" disabled={u.status === 'downloading'} onClick={() => void attempt(api.invoke('update:download'))}>{u.status === 'error' ? 'Try Again' : 'Download'}</button>
          : <button type="button" className="button primary" disabled={u.status === 'checking'} onClick={() => void attempt(api.invoke('update:check'))}>Check Now</button>}</>}>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-4 p-4"><Logo size={48} /><div className="min-w-0 flex-1"><h2 className="text-[17px] font-semibold">{title}</h2><p className={u.status === 'error' ? 'text-error select-text' : 'text-secondary'}>{about}</p></div></div>
        {u.status === 'downloading' && <div className="mx-4 mb-3"><i className="meter block" style={{ width: '100%' }} role="progressbar" aria-label="Download" aria-valuenow={u.percent ?? 0}><i style={{ width: `${u.percent ?? 0}%`, background: 'var(--accent)' }} /></i></div>}
        {fresh && <div className="scroll min-h-0 flex-1 border-t border-divider px-4 py-3 leading-[1.5] select-text">{notes.length ? notes.map((l, i) => (l.kind === 'heading' ? <h3 key={i} className="mt-3 mb-1 font-semibold first:mt-0">{l.text}</h3> : l.kind === 'item' ? <p key={i} className="flex gap-2 pl-1"><span aria-hidden>•</span><span>{l.text}</span></p> : <p key={i} className="mb-1 text-secondary">{l.text}</p>)) : <Empty>No release notes</Empty>}</div>}
      </div>
    </Modal>
  );
}
