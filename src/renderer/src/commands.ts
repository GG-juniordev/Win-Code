// Every menu command and its keyboard shortcut. Ctrl stands in for Xcode's Command key.
import { archive, build, canReload, clean, closeProject, debugStep, hotReload, previews, refreshGit, runApp, runOnPhone, runTests, stopApp, toggleAllBreakpoints, toggleBookmark, toggleBreakpoint, toggleProfile, updateSettings } from './actions';
import { docFor, saveAll, saveDoc, trigger } from './editor';
import { formatActive } from './formatting';
import { closeTab, go, openTab, splitEditor } from './navigate';
import { resetPurchases, restartPreview, runAudit } from './preview';
import { activeTab, api, attempt, get, isFile, NAVIGATORS, set, toast } from './store';
import type { MenuItem } from './ui';

export interface Command { title: string; key?: string; /** Second shortcut, not shown in menus. */ alias?: string; run: () => void; enabled?: () => boolean; checked?: () => boolean }

const open = () => Boolean(get().project);
const editing = () => isFile(activeTab(get()));
const paused = () => Boolean(get().paused);
const caret = () => { const c = get().cursor; return c && editing() ? c : null; };
const pull = async (kind: 'git:pull' | 'git:push', done: string) => { if ((await attempt(api.invoke(kind))) !== undefined) toast(done); void refreshGit(); };
const NAV_TITLES: Record<string, string> = { project: 'Project', source: 'Source Control', bookmarks: 'Bookmarks', find: 'Find', issues: 'Issues', tests: 'Tests', debug: 'Debug', breakpoints: 'Breakpoints', reports: 'Reports' };

export const commands: Record<string, Command> = {
  newProject: { title: 'New Project…', key: 'Ctrl+Alt+N', run: () => set({ dialog: 'new-project' }) },
  newWindow: { title: 'New Window', key: 'Ctrl+Shift+N', run: () => void api.invoke('window:new') },
  newFile: { title: 'New File…', key: 'Ctrl+N', run: () => set({ dialog: 'new-file' }), enabled: open },
  openProject: { title: 'Open…', key: 'Ctrl+O', run: () => void api.invoke('project:pick').then(async (p) => { if (p) (await import('./actions')).openProject(p); }) },
  quickOpen: { title: 'Open Quickly…', key: 'Ctrl+Shift+O', run: () => set({ dialog: 'quick-open' }), enabled: open },
  library: { title: 'Show Library', key: 'Ctrl+Shift+L', run: () => document.getElementById('library-button')?.click(), enabled: open },
  save: { title: 'Save', key: 'Ctrl+S', run: () => { const t = activeTab(get()); if (t) void attempt(saveDoc(t)); }, enabled: editing },
  saveAll: { title: 'Save All', key: 'Ctrl+Alt+S', run: () => void attempt(saveAll()), enabled: open },
  closeTab: { title: 'Close Tab', key: 'Ctrl+W', run: () => { const t = activeTab(get()); if (t) closeTab(t); }, enabled: () => Boolean(activeTab(get())) },
  closeProject: { title: 'Close Project', run: () => void closeProject(), enabled: open },
  settings: { title: 'Settings…', key: 'Ctrl+,', run: () => set({ dialog: 'settings' }) },
  closeWindow: { title: 'Close Window', key: 'Ctrl+Shift+W', run: () => void api.invoke('window:close') },
  quit: { title: 'Quit WinCode', key: 'Ctrl+Q', run: () => void api.invoke('app:quit') },

  undo: { title: 'Undo', run: () => trigger('undo'), enabled: editing },
  redo: { title: 'Redo', run: () => trigger('redo'), enabled: editing },
  format: { title: 'Format Document', key: 'Shift+Alt+F', alias: 'Ctrl+Shift+I', run: () => void formatActive(), enabled: editing },
  formatOnSave: { title: 'Format on Save', run: () => void updateSettings({ formatOnSave: !get().settings.formatOnSave }), checked: () => get().settings.formatOnSave },
  update: { title: 'Check for Updates…', run: () => { set({ dialog: 'update' }); void api.invoke('update:check'); } },
  organizer: { title: 'Organizer', key: 'Ctrl+Alt+Shift+O', run: () => set({ dialog: 'organizer' }) },
  archive: { title: 'Archive', run: () => void archive(), enabled: () => open() && !get().busy },
  extensions: { title: 'Extensions…', key: 'Ctrl+Shift+X', run: () => set({ dialog: 'extensions' }) },
  comment: { title: 'Comment Selection', key: 'Ctrl+/', run: () => trigger('editor.action.commentLine'), enabled: editing },
  moveUp: { title: 'Move Line Up', key: 'Ctrl+Alt+[', run: () => trigger('editor.action.moveLinesUpAction'), enabled: editing },
  moveDown: { title: 'Move Line Down', key: 'Ctrl+Alt+]', run: () => trigger('editor.action.moveLinesDownAction'), enabled: editing },
  rename: { title: 'Rename…', key: 'Ctrl+Alt+E', run: () => trigger('editor.action.rename'), enabled: editing },
  actions: { title: 'Show Code Actions', key: 'Ctrl+Shift+A', run: () => trigger('editor.action.quickFix'), enabled: editing },
  find: { title: 'Find in File…', key: 'Ctrl+F', run: () => trigger('actions.find'), enabled: editing },
  replace: { title: 'Find and Replace in File…', key: 'Ctrl+Alt+F', run: () => trigger('editor.action.startFindReplaceAction'), enabled: editing },
  findProject: { title: 'Find in Project…', key: 'Ctrl+Shift+F', run: () => set({ navigator: 'find', navigatorOpen: true }), enabled: open },

  definition: { title: 'Jump to Definition', key: 'Ctrl+Alt+J', run: () => trigger('editor.action.revealDefinition'), enabled: editing },
  references: { title: 'Find Call Hierarchy and References', key: 'Ctrl+Alt+H', run: () => trigger('editor.action.goToReferences'), enabled: editing },
  line: { title: 'Jump to Line…', key: 'Ctrl+L', run: () => trigger('editor.action.gotoLine'), enabled: editing },
  back: { title: 'Go Back', key: 'Alt+Left', run: () => go('back'), enabled: open },
  forward: { title: 'Go Forward', key: 'Alt+Right', run: () => go('forward'), enabled: open },
  bookmark: { title: 'Bookmark Line', key: 'Ctrl+Alt+B', run: () => { const c = caret(); if (c) toggleBookmark(c.file, c.line, docFor(c.file)?.model.getLineContent(c.line) ?? ''); }, enabled: editing },

  navigator: { title: 'Navigator', key: 'Ctrl+0', run: () => set((s) => ({ navigatorOpen: !s.navigatorOpen })), checked: () => get().navigatorOpen, enabled: open },
  inspector: { title: 'Inspector', key: 'Ctrl+Alt+0', run: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })), checked: () => get().inspectorOpen, enabled: open },
  debugArea: { title: 'Debug Area', key: 'Ctrl+Shift+Y', run: () => set((s) => ({ debugOpen: !s.debugOpen })), checked: () => get().debugOpen, enabled: open },
  canvas: { title: 'Canvas', key: 'Ctrl+Alt+Enter', run: () => set((s) => ({ canvasOpen: !s.canvasOpen })), checked: () => get().canvasOpen, enabled: () => previews(get().project) },
  resetPurchases: { title: 'Reset Simulated Purchases', run: () => void resetPurchases(), enabled: () => Boolean(get().project?.usesSwiftUI && get().project?.trusted) },
  audit: { title: 'Audit Accessibility', run: runAudit, enabled: () => Boolean(get().project?.usesSwiftUI && get().project?.trusted) },
  refreshCanvas: { title: 'Refresh Canvas', key: 'Ctrl+Alt+P', run: () => { if (get().project?.framework) void hotReload(true); else restartPreview(); }, enabled: () => Boolean(get().project?.usesSwiftUI) || canReload() },
  hotReload: { title: 'Hot Reload', key: 'Ctrl+Shift+R', run: () => void hotReload(false), enabled: canReload },
  hotRestart: { title: 'Hot Restart', key: 'Ctrl+Alt+Shift+R', run: () => void hotReload(true), enabled: canReload },
  minimap: { title: 'Minimap', key: 'Ctrl+Shift+M', run: () => void updateSettings({ minimap: !get().settings.minimap }), checked: () => get().settings.minimap },
  wrap: { title: 'Wrap Lines', run: () => void updateSettings({ wordWrap: !get().settings.wordWrap }), checked: () => get().settings.wordWrap },
  authors: { title: 'Authors', run: () => set((s) => ({ blame: !s.blame })), checked: () => get().blame, enabled: () => Boolean(get().git?.isRepo) },
  split: { title: 'Add Editor on Right', key: 'Ctrl+Alt+T', run: splitEditor, enabled: editing },
  terminal: { title: 'Terminal', key: 'Ctrl+`', run: () => set((s) => ({ debugOpen: s.debugTab !== 'terminal' || !s.debugOpen, debugTab: 'terminal' })), enabled: open },
  light: { title: 'Light', run: () => void updateSettings({ appearance: 'light' }), checked: () => get().settings.appearance === 'light' },
  dark: { title: 'Dark', run: () => void updateSettings({ appearance: 'dark' }), checked: () => get().settings.appearance === 'dark' },
  system: { title: 'Match System', run: () => void updateSettings({ appearance: 'system' }), checked: () => get().settings.appearance === 'system' },

  run: { title: 'Run', key: 'Ctrl+R', run: () => void runApp(), enabled: () => open() && !get().busy },
  test: { title: 'Test', key: 'Ctrl+U', run: () => void runTests(), enabled: () => open() && !get().busy },
  build: { title: 'Build', key: 'Ctrl+B', run: () => void build(), enabled: () => open() && !get().busy },
  clean: { title: 'Clean Build Folder', key: 'Ctrl+Shift+K', run: () => void clean(), enabled: () => open() && !get().busy },
  profile: { title: 'Profile', key: 'Ctrl+I', run: () => void toggleProfile(), enabled: () => open() && !get().busy, checked: () => get().recording },
  stop: { title: 'Stop', key: 'Ctrl+.', run: () => { if (get().busy) void api.invoke('build:stop'); else void stopApp(); }, enabled: () => Boolean(get().running || get().busy || [get().session, get().exactSession].some((s) => s && !['stopped', 'failed'].includes(s.state))) },
  scheme: { title: 'Edit Scheme…', key: 'Ctrl+Shift+,', run: () => set({ dialog: 'scheme' }), enabled: open },
  cloud: { title: 'iOS Cloud Builds…', run: () => set({ dialog: 'cloud' }), enabled: open },
  // Swift apps run on a phone as a preview; this builds and installs the real app, as for Flutter and React Native.
  runOnDevice: { title: 'Build and Install on Device', run: () => { const d = get().destination; if (d.kind === 'device') void runOnPhone(d.id); else set({ dialog: 'devices' }); }, enabled: open },
  runProgress: { title: 'Show Device Run', run: () => set({ dialog: 'deploy' }), enabled: () => Boolean(get().deploy) },
  appIcon: { title: 'App Icon…', run: () => set({ composerOpen: true, dialog: null }) },
  iconComposer: { title: 'Icon Composer', key: 'Ctrl+Alt+I', run: () => set((s) => ({ composerOpen: !s.composerOpen, dialog: null })), checked: () => get().composerOpen },
  buildSettings: { title: 'Project Settings', run: () => openTab('settings:'), enabled: () => Boolean(get().project?.projectFile) },

  continue: { title: 'Continue', key: 'F5', run: () => void debugStep(get().paused ? 'continue' : 'pause'), enabled: () => Boolean(get().running?.debug) },
  stepOver: { title: 'Step Over', key: 'F6', run: () => void debugStep('next'), enabled: paused },
  stepInto: { title: 'Step Into', key: 'F7', run: () => void debugStep('stepIn'), enabled: paused },
  stepOut: { title: 'Step Out', key: 'F8', run: () => void debugStep('stepOut'), enabled: paused },
  breakpoint: { title: 'Breakpoint at Current Line', key: 'Ctrl+\\', run: () => { const c = caret(); if (c) toggleBreakpoint(c.file, c.line); }, enabled: editing },
  breakpoints: { title: 'Breakpoints Active', key: 'Ctrl+Y', run: toggleAllBreakpoints, checked: () => get().breakpointsOn },
  clearConsole: { title: 'Clear Console', key: 'Ctrl+K', run: () => set({ console: [] }) },

  commit: { title: 'Commit…', key: 'Ctrl+Alt+C', run: () => set({ navigator: 'source', navigatorOpen: true }), enabled: open },
  pull: { title: 'Pull', run: () => void pull('git:pull', 'Pull finished'), enabled: () => Boolean(get().git?.isRepo) },
  push: { title: 'Push', run: () => void pull('git:push', 'Push finished'), enabled: () => Boolean(get().git?.isRepo) },
  devices: { title: 'Devices and Simulators', key: 'Ctrl+Shift+2', run: () => set({ dialog: 'devices' }) },
  shortcuts: { title: 'Keyboard Shortcuts', run: () => set({ dialog: 'shortcuts' }) },
  ...Object.fromEntries(NAVIGATORS.map((n, i) => [`nav-${n}`, { title: NAV_TITLES[n], key: `Ctrl+${i + 1}`, run: () => set((s) => ({ navigator: n, navigatorOpen: !(s.navigatorOpen && s.navigator === n) })), enabled: open, checked: () => get().navigator === n }])),
};

export const MENUS: [string, (string | null | [string, string[]])[]][] = [
  ['File', ['newWindow', 'newProject', 'newFile', 'openProject', 'quickOpen', null, 'save', 'saveAll', 'closeTab', 'closeProject', 'closeWindow', null, 'settings', 'quit']],
  ['Edit', ['undo', 'redo', null, 'format', 'formatOnSave', 'comment', 'moveUp', 'moveDown', null, 'rename', 'actions']],
  ['View', ['library', null, ['Navigators', ['navigator', null, ...NAVIGATORS.map((n) => `nav-${n}`)]] as [string, string[]], 'inspector', 'debugArea', 'canvas', 'terminal', null, 'minimap', 'wrap', 'authors', 'split', null, ['Appearance', ['light', 'dark', 'system']]]],
  ['Find', ['findProject', 'find', 'replace']],
  ['Navigate', ['back', 'forward', null, 'definition', 'references', 'line', 'bookmark']],
  ['Product', ['run', 'test', 'profile', 'archive', 'build', 'clean', 'stop', null, 'scheme', 'buildSettings', 'appIcon', 'cloud', 'runOnDevice', 'runProgress', null, 'hotReload', 'hotRestart', 'refreshCanvas', 'audit', 'resetPurchases']],
  ['Debug', ['continue', 'stepOver', 'stepInto', 'stepOut', null, 'breakpoint', 'breakpoints', 'clearConsole']],
  ['Source Control', ['commit', 'pull', 'push']],
  ['Window', ['devices', 'organizer', 'extensions', null, 'iconComposer']],
  ['Help', ['shortcuts', 'update']],
];

const item = (id: string | null): MenuItem => {
  if (id === null) return {};
  const c = commands[id];
  return { label: c.title, key: c.key, run: c.run, disabled: c.enabled ? !c.enabled() : false, checked: c.checked?.() };
};
export const mainMenu = (): MenuItem[] => MENUS.map(([label, list]) => ({ label, items: list.map((x) => (Array.isArray(x) ? { label: x[0], items: x[1].map(item) } : item(x))) }));

const keyOf = (e: KeyboardEvent) => {
  const k = e.code.startsWith('Digit') ? e.code.slice(5) : e.code.startsWith('Key') ? e.code.slice(3) : { ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`' }[e.code] ?? e.key;
  return `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${k}`;
};
const normal = (key: string) => { const p = key.split('+'); const k = key.endsWith('++') ? '+' : p.at(-1)!; return `${p.includes('Ctrl') ? 'Ctrl+' : ''}${p.includes('Alt') ? 'Alt+' : ''}${p.includes('Shift') ? 'Shift+' : ''}${k}`; };
const byKey = new Map(Object.values(commands).flatMap((c) => [c.key, c.alias].filter((k) => k !== undefined).map((k) => [normal(k), c] as const)));

const COMPOSER_PASSES = new Set<Command>([commands.iconComposer, commands.newWindow, commands.newProject, commands.openProject, commands.settings, commands.closeWindow, commands.quit, commands.devices]);

export function setupKeys() {
  addEventListener('message', (e) => {
    const k = e.data?.wincodeKey;
    if (k && e.origin === new URL(get().server?.localUrl ?? 'http://none').origin) dispatchEvent(new KeyboardEvent('keydown', { key: String(k.key), code: String(k.code), ctrlKey: k.ctrlKey === true, altKey: k.altKey === true, shiftKey: k.shiftKey === true }));
  });
  addEventListener('keydown', (e) => {
    // AltGr types characters on many layouts, so it never triggers Ctrl+Alt commands.
    if (e.getModifierState('AltGraph')) return;
    const k = keyOf(e);
    const c = byKey.get(k) ?? byKey.get(k.replace('Shift+<', 'Shift+,').replace('Shift+;', 'Shift+,'));
    if (!c) return;
    // The Icon Composer has its own shortcuts (undo, copy, arrange, the grid); only window-wide commands pass it.
    if (get().composerOpen && !COMPOSER_PASSES.has(c)) return;
    const inTerminal = (e.target as Element).closest?.('.xterm');
    if (inTerminal && !e.shiftKey && !/^(F\d|Ctrl\+`)/.test(k)) return;
    // Leave text editing in plain fields alone.
    if (/^Ctrl\+(F|K|Y|\/|L)$/.test(k) && (e.target as Element).matches?.('input, textarea.field')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!c.enabled || c.enabled()) c.run();
  }, true);
}
