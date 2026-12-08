// Table editor for String Catalogs (.xcstrings).
import { XcodeTooltip } from './Tooltip';
import { useState } from 'react';
import { Minus, Plus, RefreshCw } from 'lucide-react';
import { canonical, extractKeys } from '@preview/localize';
import { docFor } from './editor';
import { parsed } from './preview';
import { confirmed, toast } from './store';
import { languageName, writeCatalog, type Catalog, type Localization } from './stringCatalog';
import { Commit, contextMenu, Empty, FilterField, MenuButton, Tool } from './ui';

const COMMON = ['ar', 'zh-Hans', 'zh-Hant', 'da', 'nl', 'fi', 'fr', 'de', 'el', 'he', 'hi', 'id', 'it', 'ja', 'ko', 'nb', 'pl', 'pt-BR', 'pt-PT', 'ro', 'ru', 'es', 'sv', 'th', 'tr', 'uk', 'vi', 'en'];
const PLURALS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const STATES: Record<string, [string, string]> = { new: ['New', 'new'], translated: ['Translated', 'done'], needs_review: ['Needs Review', 'review'], stale: ['Stale', 'stale'] };

const stateOf = (l: Localization | undefined): string => {
  const units = l?.variations?.plural ? Object.values(l.variations.plural) : l ? [l] : [];
  const states = units.map((u) => u.stringUnit?.state ?? 'new');
  return !states.length || states.includes('new') ? 'new' : states.includes('needs_review') ? 'needs_review' : 'translated';
};

export function StringsEditor({ path }: { path: string }) {
  const [, redraw] = useState(0);
  const [picked, setPicked] = useState('');
  const [filter, setFilter] = useState('');
  const model = docFor(path)?.model;
  if (!model) return <Empty>Loading…</Empty>;
  let catalog: Catalog;
  try { catalog = JSON.parse(model.getValue()); if (!catalog.strings) throw new Error(); } catch { return <Empty title="Not a String Catalog">Switch to Source to fix this file.</Empty>; }
  const source = catalog.sourceLanguage;
  const languages = [source, ...[...new Set(Object.values(catalog.strings).flatMap((e) => Object.keys(e.localizations ?? {})))].filter((l) => l !== source).sort()];
  const language = languages.includes(picked) ? picked : languages[1] ?? source;
  const keys = Object.keys(catalog.strings).sort((a, b) => a.localeCompare(b));
  const shown = keys.filter((k) => `${k} ${JSON.stringify(catalog.strings[k].localizations?.[language] ?? '')}`.toLowerCase().includes(filter.toLowerCase()));

  const save = () => { model.pushStackElement(); model.pushEditOperations([], [{ range: model.getFullModelRange(), text: writeCatalog(catalog) }], () => null); model.pushStackElement(); redraw((n) => n + 1); };
  const done = (l: string) => { const all = keys.filter((k) => catalog.strings[k].shouldTranslate !== false); return all.length ? Math.round((all.filter((k) => l === source || stateOf(catalog.strings[k].localizations?.[l]) === 'translated').length / all.length) * 100) : 100; };
  const at = (key: string) => ((catalog.strings[key].localizations ??= {})[language] ??= {});
  const setValue = (key: string, value: string, plural?: string) => {
    const l = at(key);
    const unit = { state: 'translated', value };
    if (plural) l.variations!.plural![plural] = { stringUnit: unit }; else l.stringUnit = unit;
    save();
  };
  const setState = (key: string, state: string) => {
    const l = at(key);
    for (const u of l.variations?.plural ? Object.values(l.variations.plural) : [l]) u.stringUnit = { state, value: u.stringUnit?.value ?? '' };
    save();
  };
  const vary = (key: string) => {
    const l = at(key);
    const value = l.stringUnit?.value ?? key;
    const needed = new Intl.PluralRules(language === 'zh-Hans' || language === 'zh-Hant' ? 'zh' : language).resolvedOptions().pluralCategories;
    catalog.strings[key].localizations![language] = { variations: { plural: Object.fromEntries(PLURALS.filter((p) => needed.includes(p as 'one')).map((p) => [p, { stringUnit: { state: 'new', value } }])) } };
    save();
  };
  const unvary = (key: string) => { const l = at(key); const value = l.variations?.plural?.other?.stringUnit?.value ?? ''; catalog.strings[key].localizations![language] = { stringUnit: { state: value ? 'translated' : 'new', value } }; save(); };
  const addLanguage = (code: string) => { for (const k of keys) ((catalog.strings[k].localizations ??= {})[code] ??= { stringUnit: { state: 'new', value: '' } }); if (!keys.length) { toast('Add a string first', true); return; } setPicked(code); save(); };
  const removeLanguage = async () => { if (!(await confirmed({ title: `Remove ${languageName(language)}?`, message: 'All translations in this language are deleted from the catalog.', action: 'Remove', danger: true }))) return; for (const k of keys) delete catalog.strings[k].localizations?.[language]; save(); };
  const addKey = () => { let name = 'New Key'; for (let i = 2; name in catalog.strings; i++) name = `New Key ${i}`; catalog.strings[name] = { extractionState: 'manual' }; save(); };
  const rename = (from: string, to: string) => { if (!to || to in catalog.strings) return; catalog.strings[to] = catalog.strings[from]; delete catalog.strings[from]; save(); };
  const sync = () => {
    const used = new Set<string>();
    for (const ast of parsed.values()) extractKeys(ast, used);
    const known = new Map(keys.map((k) => [canonical(k), k]));
    let added = 0;
    for (const k of used) if (!known.has(canonical(k))) { catalog.strings[k] = {}; added++; }
    const inCode = new Set([...used].map(canonical));
    let stale = 0;
    for (const k of keys) { const e = catalog.strings[k]; if (e.extractionState === 'manual') continue; if (!inCode.has(canonical(k))) { e.extractionState = 'stale'; stale++; } else if (e.extractionState === 'stale') delete e.extractionState; }
    save();
    toast(`${added} new, ${stale} no longer in code`);
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[132px_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col border-r border-divider bg-sidebar">
        <div className="scroll list min-h-0 flex-1 py-1" aria-label="Languages">{languages.map((l) => <button key={l} type="button" className={`row ${l === language ? 'selected' : ''}`} style={{ paddingLeft: 10 }} onClick={() => setPicked(l)}><span className="label">{languageName(l)}</span><span className="meta">{l === source ? 'Default' : `${done(l)}%`}</span></button>)}</div>
        <div className="filterbar"><MenuButton label="Add language" items={() => COMMON.filter((c) => !languages.includes(c)).map((c) => ({ label: languageName(c), run: () => addLanguage(c) }))}><Plus size={13} /></MenuButton><XcodeTooltip label="Remove language"><button type="button" className="tool" aria-label="Remove language" disabled={language === source} onClick={() => void removeLanguage()}><Minus size={13} /></button></XcodeTooltip></div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="scroll min-h-0 flex-1">
          <table className="strings">
            <thead><tr><th>Key</th>{language !== source && <th>{languageName(source)}</th>}<th>{languageName(language)}</th><th>Comment</th><th>State</th></tr></thead>
            <tbody>{shown.map((k) => {
              const e = catalog.strings[k];
              const l = e.localizations?.[language];
              const plural = l?.variations?.plural;
              const state = e.extractionState === 'stale' ? 'stale' : language === source ? 'translated' : stateOf(l);
              const numeric = /%(\d+\$)?(ll|l)?d|%@/.test(k);
              return (
                <tr key={k} onContextMenu={(ev) => contextMenu(ev, [
                  { label: 'Mark as Translated', run: () => setState(k, 'translated') }, { label: 'Mark as Needs Review', run: () => setState(k, 'needs_review') }, {},
                  plural ? { label: 'Remove Plural Variations', run: () => unvary(k) } : { label: 'Vary by Plural', disabled: !numeric, run: () => vary(k) }, {},
                  { label: 'Delete Key', run: () => { delete catalog.strings[k]; save(); } },
                ])}>
                  <td>{e.extractionState === 'manual' ? <Commit value={k} label={`Key ${k}`} className="field w-full" onCommit={(v) => rename(k, v)} /> : <span className="select-text">{k}</span>}</td>
                  {language !== source && <td className="text-secondary select-text">{e.localizations?.[source]?.stringUnit?.value ?? (e.localizations?.[source]?.variations?.plural ? 'Varies by plural' : k)}</td>}
                  <td>{plural ? PLURALS.filter((p) => plural[p]).map((p) => <label key={p} className="flex items-center gap-1.5"><span className="w-9 flex-none text-right text-tertiary">{p}</span><Commit value={plural[p].stringUnit?.value ?? ''} label={`${k}, ${p}, ${languageName(language)}`} className="field min-w-0 flex-1" onCommit={(v) => setValue(k, v, p)} /></label>) : <Commit value={l?.stringUnit?.value ?? ''} placeholder={language === source ? k : ''} label={`${k} in ${languageName(language)}`} className="field w-full" onCommit={(v) => setValue(k, v)} />}</td>
                  <td><Commit value={e.comment ?? ''} label={`Comment for ${k}`} className="field w-full" onCommit={(v) => { e.comment = v || undefined; save(); }} /></td>
                  <td><span className={`state ${STATES[state][1]}`}>{STATES[state][0]}</span></td>
                </tr>
              );
            })}</tbody>
          </table>
          {!shown.length && <Empty title={keys.length ? 'No Matches' : 'No Strings'}>{!keys.length && 'Add a key, or collect the strings used in your SwiftUI code.'}{!keys.length && <button type="button" className="button" onClick={sync}>Collect From Code</button>}</Empty>}
        </div>
        <div className="filterbar"><Tool icon={Plus} size={13} label="Add string" onClick={addKey} /><Tool icon={RefreshCw} size={12} label="Collect strings from code" onClick={sync} /><FilterField value={filter} onChange={setFilter} /></div>
      </div>
    </div>
  );
}
