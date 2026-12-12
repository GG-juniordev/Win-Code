// The Icon Composer: Liquid Composer's Liquid Glass icon editor (github.com/frontedu/liquid-composer, MIT), covering
// the window. With a project open it keeps the project's own icon document and writes the icon into every place the
// app keeps one; with none, it keeps one document in WinCode and exports icon sets to a folder.
import { useEffect, useRef, useState } from 'react';
import { useStore as useAtom } from '@nanostores/react';
import type { ComposerState, IconTarget, IconTargetId } from '@shared/icons';
import { refreshTree } from './actions';
import { AppLayout } from './composer/components/layout/AppLayout';
import { exportIconDocument, importIconDocument } from './composer/engine/IconDocument';
import { $notice, $project, composedArt, notify, report } from './composer/host';
import { FolderSimplePlus, Square, X } from './composer/icons';
import { $background, $iconModified, $iconName, $layers, loadDocument, resetDocument, setIconName } from './composer/store/iconStore';
import { restoreState, saveState, startAutosave } from './composer/store/persistence';
import { $persistenceEnabled } from './composer/store/uiStore';
import { api, set, useStore } from './store';
import './composer/composer.css';

/** Whose document is in the editor: a project's root, null for WinCode's own, undefined before the first. */
let loadedFor: string | null | undefined;
/** The person's Auto-save choice for WinCode's own document, kept while a project's document is open. */
let ownAutosave = true;

async function openDocument(state: ComposerState, projectName: string | undefined) {
  if (loadedFor === state.project) return;
  if (state.project) {
    if (loadedFor === null || loadedFor === undefined) { ownAutosave = $persistenceEnabled.get(); if (loadedFor === null) await saveState(); }
    $persistenceEnabled.set(false);
    if (state.document) loadDocument(await importIconDocument(new Blob([state.document as Uint8Array<ArrayBuffer>]), 'AppIcon.icon.zip'));
    else { resetDocument(); setIconName(projectName ?? 'App Icon'); }
    $iconModified.set(false);
  } else {
    // Back to WinCode's own document, as it was kept.
    if (loadedFor !== undefined) resetDocument();
    await restoreState();
    $persistenceEnabled.set(ownAutosave);
  }
  startAutosave();
  loadedFor = state.project;
  $project.set(state.project);
}

/** Keeps a project's document in its .wincode folder a moment after each change, and when the composer closes. */
function useProjectAutosave(root: string | null, ready: boolean) {
  useEffect(() => {
    if (!root || !ready) return;
    let timer = 0;
    let dirty = false;
    const save = async () => {
      if (!dirty) return;
      dirty = false;
      try {
        const blob = await exportIconDocument($iconName.get(), $layers.get(), $background.get());
        await api.invoke('composer:save', root, new Uint8Array(await blob.arrayBuffer()));
      } catch (err) { report(err); }
    };
    const changed = () => { dirty = true; window.clearTimeout(timer); timer = window.setTimeout(() => void save(), 1200); };
    const off = [$layers.listen(changed), $background.listen(changed), $iconName.listen(changed)];
    return () => { off.forEach((f) => f()); window.clearTimeout(timer); void save(); };
  }, [root, ready]);
}

const summary = (t: IconTarget) => {
  const changed = t.files.filter((f) => f.exists && !f.removed).length;
  const removed = t.files.filter((f) => f.removed).length;
  const written = t.files.length - removed;
  return [`${written} ${written === 1 ? 'file' : 'files'}`, changed && `replaces ${changed}`, removed && `removes ${removed}`].filter(Boolean).join(' · ');
};

const hasArtwork = () => $layers.get().some((l) => l.type === 'layer' && l.visible && (l.blobUrl || l.fill.type !== 'none'));

/** Writing the icon into the project, and exporting every size to a folder. */
function Actions({ targets, project }: { targets: IconTarget[]; project: boolean }) {
  const [open, setOpen] = useState(false);
  const [off, setOff] = useState<Set<IconTargetId>>(new Set());
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const chosen = targets.filter((t) => !off.has(t.id));
  const art = () => {
    if (!hasArtwork()) throw new Error('Add artwork first: drop an SVG or PNG on the canvas, or press + in Layers.');
    return composedArt($layers.get(), $background.get());
  };
  const write = async () => {
    setBusy(true);
    try {
      const r = await api.invoke('composer:export', await art(), chosen.map((t) => t.id));
      setOpen(false);
      void refreshTree();
      notify(`Wrote ${r.written} icon files${r.removed ? ` and removed ${r.removed}` : ''}${r.shown ? '; the phones show the new icon' : ''}.`);
    } catch (err) { report(err); } finally { setBusy(false); }
  };
  const exportTo = async () => {
    setBusy(true);
    try {
      const r = await api.invoke('composer:exportTo', await art());
      if (r) notify(`Wrote ${r.written} icon files to ${r.folder}.`);
    } catch (err) { report(err); } finally { setBusy(false); }
  };
  return (
    <div className="lc-actions">
      {project && (
        <div ref={ref} className="relative">
          <button type="button" className="lc-use" aria-haspopup="dialog" aria-expanded={open} disabled={busy} onClick={() => setOpen((v) => !v)}>
            <Square size={14} weight="bold" aria-hidden="true" />
            {busy ? 'Writing…' : 'Use as App Icon'}
          </button>
          {open && (
            <div role="dialog" aria-label="Use as App Icon" className="editor-popover lc-targets">
              <p className="lc-targets-title">Write the icon into</p>
              {targets.length === 0
                ? <p className="lc-targets-empty">This project has no iOS, Android, Expo or web app folder for an icon. Use Export Icon Sets… to save every size to a folder.</p>
                : targets.map((t) => (
                  <label key={t.id} className="lc-target">
                    <input type="checkbox" checked={!off.has(t.id)} onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(t.id); else n.add(t.id); return n; })} />
                    <span>
                      <b>{t.name}</b>
                      <code title={t.folder}>{t.folder}</code>
                      <small>{summary(t)}</small>
                      {t.notes.map((n) => <small key={n} className="lc-warning">{n}</small>)}
                    </span>
                  </label>
                ))}
              <p className="lc-targets-note">Phones cut the icon to their own shape and add their own edge light, so the icon is written square.</p>
              <button type="button" className="lc-write" disabled={busy || !chosen.length} onClick={() => void write()}>{busy ? 'Writing…' : 'Write Icons'}</button>
            </div>
          )}
        </div>
      )}
      <button type="button" className="editor-tool-button" disabled={busy} onClick={() => void exportTo()} title="Every iOS, Android and store size, in a folder you choose">
        <FolderSimplePlus size={15} aria-hidden="true" />
        Export Icon Sets…
      </button>
      <button type="button" className="editor-icon-button" aria-label="Close the Icon Composer" title="Close (Ctrl+Alt+I)" onClick={() => set({ composerOpen: false })}>
        <X size={16} />
      </button>
    </div>
  );
}

function Notice() {
  const notice = useAtom($notice);
  return <div className="lc-notice" role="status" data-error={notice?.error || undefined} hidden={!notice}>{notice?.text}</div>;
}

export function IconComposer() {
  const project = useStore((s) => s.project);
  const root = project?.root ?? null;
  const [ready, setReady] = useState(false);
  const [targets, setTargets] = useState<IconTarget[]>([]);
  useEffect(() => {
    let live = true;
    setReady(false);
    void (async () => {
      try {
        const state = await api.invoke('composer:state');
        await openDocument(state, project?.name);
        if (live) setTargets(state.targets);
      } catch (err) { report(err); }
      if (live) setReady(true);
    })();
    return () => { live = false; };
  }, [root]);
  useProjectAutosave(root, ready);
  return (
    <section className="lc composer-screen" aria-label="Icon Composer">
      {ready && <AppLayout actions={<Actions targets={targets} project={Boolean(root)} />} />}
      <Notice />
    </section>
  );
}
