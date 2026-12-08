// Outline editor for XML property lists such as Info.plist and entitlements.
import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { docFor } from './editor';
import { Commit, Empty, Twisty } from './ui';

const TYPES: [string, string][] = [['string', 'String'], ['true', 'Boolean'], ['integer', 'Number'], ['array', 'Array'], ['dict', 'Dictionary'], ['date', 'Date'], ['data', 'Data']];
const typeOf = (e: Element) => (e.tagName === 'false' ? 'true' : e.tagName === 'real' ? 'integer' : e.tagName);

/** Re-indents the tree the way Xcode writes it. */
function write(e: Element, depth = 0): string {
  const pad = '\t'.repeat(depth);
  if (e.tagName === 'dict' || e.tagName === 'array') return e.children.length ? `${pad}<${e.tagName}>\n${[...e.children].map((c) => write(c, depth + 1)).join('')}${pad}</${e.tagName}>\n` : `${pad}<${e.tagName}/>\n`;
  if (e.tagName === 'true' || e.tagName === 'false') return `${pad}<${e.tagName}/>\n`;
  return `${pad}<${e.tagName}>${e.textContent!.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</${e.tagName}>\n`;
}
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n';

export function PlistEditor({ path }: { path: string }) {
  const [, redraw] = useState(0);
  const [closed] = useState(() => new Set<string>());
  const model = docFor(path)?.model;
  if (!model) return <Empty>Loading…</Empty>;
  const xml = new DOMParser().parseFromString(model.getValue(), 'application/xml');
  const root = xml.querySelector('plist > dict, plist > array');
  if (!root || xml.querySelector('parsererror')) return <Empty>This property list cannot be shown as an outline. Switch to Source to fix it.</Empty>;

  const save = () => { model.pushEditOperations([], [{ range: model.getFullModelRange(), text: `${HEAD}${write(root)}</plist>\n` }], () => null); redraw((n) => n + 1); };
  const make = (type: string, text = '') => { const e = xml.createElement(type); if (!['dict', 'array', 'true', 'false'].includes(type)) e.textContent = text || (type === 'integer' ? '0' : type === 'date' ? new Date().toISOString().replace(/\.\d+/, '') : ''); return e; };
  const add = (into: Element) => {
    if (into.tagName === 'dict') {
      const used = new Set([...into.children].filter((c) => c.tagName === 'key').map((c) => c.textContent));
      let name = 'New Item';
      for (let i = 2; used.has(name); i++) name = `New Item ${i}`;
      const key = xml.createElement('key');
      key.textContent = name;
      into.append(key, make('string'));
    } else into.append(make('string'));
    save();
  };
  const row = (key: Element | string, value: Element, id: string, depth: number) => {
    const type = typeOf(value);
    const container = type === 'dict' || type === 'array';
    const open = container && !closed.has(id);
    const name = typeof key === 'string' ? key : key.textContent!;
    const count = value.tagName === 'dict' ? value.children.length / 2 : value.children.length;
    const items = value.tagName === 'dict' ? [...value.children].filter((c) => c.tagName === 'key').map((k) => [k, k.nextElementSibling!] as const) : [...value.children].map((c, i) => [`Item ${i}`, c] as const);
    const text = (v: string) => { value.textContent = type === 'integer' && !Number.isFinite(Number(v)) ? '0' : v; save(); };
    return (
      <div key={id}>
        <div className="grid h-6 grid-cols-[minmax(0,1.2fr)_110px_minmax(0,1.4fr)_44px] items-center gap-2 border-b border-divider px-2">
          <span className="flex min-w-0 items-center gap-1" style={{ paddingLeft: depth * 16 }}>
            {container ? <button type="button" aria-label={open ? `Collapse ${name}` : `Expand ${name}`} onClick={() => { if (open) closed.add(id); else closed.delete(id); redraw((n) => n + 1); }}><Twisty open={open} /></button> : <span className="twisty" />}
            {typeof key === 'string' ? <span className="text-secondary">{key}</span> : <Commit value={name} label={`Key ${name}`} className="field flex-1" onCommit={(v) => { if (v) { key.textContent = v; save(); } }} />}
          </span>
          {depth ? <select className="field" aria-label={`Type of ${name}`} value={type} onChange={(e) => { value.replaceWith(make(e.target.value, container || type === 'true' ? '' : value.textContent!)); save(); }}>{TYPES.map(([t, label]) => <option key={t} value={t}>{label}</option>)}</select> : <span className="text-secondary">{type === 'dict' ? 'Dictionary' : 'Array'}</span>}
          {container ? <span className="text-tertiary">({count} items)</span> : type === 'true' ? <select className="field w-20" aria-label={`Value of ${name}`} value={value.tagName} onChange={(e) => { value.replaceWith(make(e.target.value)); save(); }}><option value="true">YES</option><option value="false">NO</option></select> : <Commit value={value.textContent!} label={`Value of ${name}`} onCommit={text} />}
          <span className="flex justify-end gap-1 text-tertiary">{container && <button type="button" aria-label={`Add to ${name}`} onClick={() => add(value)}><Plus size={12} /></button>}{depth > 0 && <button type="button" aria-label={`Remove ${name}`} onClick={() => { if (typeof key !== 'string') key.remove(); value.remove(); save(); }}><Minus size={12} /></button>}</span>
        </div>
        {open && items.map(([k, v], i) => row(k, v, `${id}/${i}`, depth + 1))}
      </div>
    );
  };
  return <div className="scroll min-h-0 flex-1 text-[11.5px]" aria-label="Property list">{row(path.endsWith('.entitlements') ? 'Entitlements File' : 'Information Property List', root, 'root', 0)}</div>;
}
