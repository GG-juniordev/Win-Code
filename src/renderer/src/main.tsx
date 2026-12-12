import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { restoreWindow, setupEvents } from './actions';
import { Canvas } from './Canvas';
import { setupViewportEvents } from './simulator/viewports';
import { setupEmulatorEvents } from './simulator/emulators';
import { setupKeys } from './commands';
import { DebugArea } from './DebugArea';
import { Dialogs } from './Dialogs';
import { Welcome } from './Welcome';
import { applySettings, settle, setupEditor, unsavedFiles } from './editor';
import { EditorGroup } from './EditorArea';
import { Inspectors } from './Inspectors';
import { setupFormatting } from './formatting';
import { setupExtensions } from './installed';
import { registerSnippets } from './Library';
import { setupLanguageServer } from './lsp';
import { Navigators } from './Navigators';
import { setupPreview } from './preview';
import { api, get, set, useStore } from './store';
import { setupSymbols } from './symbolTools';
import { Toolbar } from './Toolbar';
import { TooltipHost } from './Tooltip';
import { AskHost, ContextMenuHost, resize, Sash } from './ui';
import './styles/app.css';

function Workspace() {
  const s = useStore((x) => x.sizes);
  const nav = useStore((x) => x.navigatorOpen);
  const insp = useStore((x) => x.inspectorOpen);
  const debug = useStore((x) => x.debugOpen);
  const canvas = useStore((x) => x.canvasOpen && Boolean(x.project?.usesSwiftUI || x.project?.framework));
  const groups = useStore((x) => x.groups.length);
  const root = useStore((x) => x.project!.root);
  return (
    <main className="workspace" key={root}>
      <div className="side left" style={{ width: nav ? s.left : 0, borderRightWidth: nav ? 1 : 0 }} inert={!nav}><Navigators /></div>
      {nav && <Sash axis="x" value={s.left} min={180} max={520} onChange={resize('left')} />}
      <div className="center">
        <div className="groups">
          {Array.from({ length: groups }, (_, i) => <EditorGroup key={i} index={i} />)}
          {canvas && <><Sash axis="x" value={s.canvas} min={260} max={1100} invert onChange={resize('canvas')} /><Canvas /></>}
        </div>
        {debug && <Sash axis="y" value={s.bottom} min={100} max={640} invert onChange={resize('bottom')} />}
        <div className="bottom" style={{ height: debug ? s.bottom : 0, borderTopWidth: debug ? 1 : 0 }} inert={!debug}><DebugArea /></div>
      </div>
      {insp && <Sash axis="x" value={s.right} min={200} max={460} invert onChange={resize('right')} />}
      <div className="side right" style={{ width: insp ? s.right : 0, borderLeftWidth: insp ? 1 : 0 }} inert={!insp}><Inspectors /></div>
    </main>
  );
}

// The Icon Composer and its glass renderer load the first time it opens.
const IconComposer = lazy(() => import('./IconComposer').then((m) => ({ default: m.IconComposer })));

function App() {
  const open = useStore((s) => s.project !== null);
  const focused = useStore((s) => s.window.focused);
  const composer = useStore((s) => s.composerOpen);
  return (
    <div className={`app ${focused ? '' : 'unfocused'} ${composer ? 'composing' : ''}`}>
      <Toolbar />
      {open ? <Workspace /> : <Welcome />}
      {composer && <Suspense fallback={<section className="lc composer-screen" aria-busy="true" />}><IconComposer /></Suspense>}
      <Dialogs /><ContextMenuHost /><AskHost /><TooltipHost />
    </div>
  );
}

// Small windows give the inspector's space to the editor, and return it when there is room again.
let tucked = false;
function fitWindow() {
  const small = innerWidth < 1240;
  if (small && get().inspectorOpen && !tucked) { tucked = true; set({ inspectorOpen: false }); }
  if (!small && tucked) { tucked = false; set({ inspectorOpen: true }); }
}
addEventListener('resize', fitWindow);
fitWindow();

// Closing the window, however it happens, first offers to save.
let leaving = false;
addEventListener('beforeunload', (e) => {
  if (leaving || !unsavedFiles().length) return;
  e.preventDefault();
  if (!get().question) void settle(unsavedFiles()).then((ok) => { if (ok) { leaving = true; void api.invoke('window:close'); } });
});

setupEditor();
setupLanguageServer();
setupFormatting();
registerSnippets();
setupSymbols();
setupPreview();
setupEvents();
setupKeys();
setupViewportEvents();
setupEmulatorEvents();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings);
void api.invoke('settings:get').then((settings) => {
  set({ settings });
  applySettings();
  setupExtensions();
  createRoot(document.getElementById('root')!).render(<App />);
  void restoreWindow();
});
