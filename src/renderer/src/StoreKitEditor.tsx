// Visual editor for StoreKit configuration files (.storekit). Fields it does not know are kept.
import { XcodeTooltip } from './Tooltip';
import { useState } from 'react';
import { CalendarSync, Package, Plus, Repeat2, ShoppingBag, Trash2 } from 'lucide-react';
import { docFor } from './editor';
import { resetPurchases } from './preview';
import { confirmed } from './store';
import { Check, Commit, Empty, Icon, MenuButton, Row, Section } from './ui';

const code = () => Math.floor(Math.random() * 0xffffffff).toString(16).toUpperCase().padStart(8, '0');
export const newStore = () => JSON.stringify({ identifier: code(), nonRenewingSubscriptions: [], products: [], settings: {}, subscriptionGroups: [], version: { major: 4, minor: 0 } }, null, 2);
const PERIODS = [['P3D', '3 days'], ['P1W', '1 week'], ['P2W', '2 weeks'], ['P1M', '1 month'], ['P2M', '2 months'], ['P3M', '3 months'], ['P6M', '6 months'], ['P1Y', '1 year']];
const KIND: Record<string, [string, typeof Package]> = { Consumable: ['Consumable', ShoppingBag], NonConsumable: ['Non-Consumable', Package], NonRenewingSubscription: ['Non-Renewing Subscription', CalendarSync], RecurringSubscription: ['Auto-Renewable Subscription', Repeat2] };

export function StoreKitEditor({ path }: { path: string }) {
  const [, redraw] = useState(0);
  const [picked, setPicked] = useState('');
  const model = docFor(path)?.model;
  if (!model) return <Empty>Loading…</Empty>;
  let store: any;
  try { store = JSON.parse(model.getValue()); if (typeof store !== 'object' || !store) throw new Error(); } catch { return <Empty title="Not a StoreKit File">Switch to Source to fix this file.</Empty>; }
  const groups: any[] = (store.subscriptionGroups ??= []);
  const lists: [string, any[]][] = [['In-App Purchases', [...(store.products ??= []), ...(store.nonRenewingSubscriptions ??= [])]], ...groups.map((g): [string, any[]] => [g.name, (g.subscriptions ??= [])])];
  const all = lists.flatMap(([, l]) => l);
  const item = all.find((p) => p.internalID === picked) ?? all[0];
  const group = groups.find((g) => g.subscriptions.includes(item));
  const settings = (store.settings ??= {});
  const save = () => { model.pushStackElement(); model.pushEditOperations([], [{ range: model.getFullModelRange(), text: `${JSON.stringify(store, null, 2)}\n` }], () => null); model.pushStackElement(); redraw((n) => n + 1); };
  const add = (type: string, to: any[], extra: object = {}) => {
    let n = all.length + 1;
    while (all.some((p) => p.productID === `product${n}`)) n++;
    const p = { displayPrice: '0.99', familyShareable: false, internalID: code(), localizations: [{ description: '', displayName: type === 'RecurringSubscription' ? 'Monthly' : 'New Product', locale: 'en_US' }], productID: `product${n}`, referenceName: `Product ${n}`, type, ...extra };
    to.push(p);
    setPicked(p.internalID);
    save();
  };
  const subscribe = (g: any) => add('RecurringSubscription', g.subscriptions, { adHocOffers: [], codeOffers: [], groupNumber: g.subscriptions.length + 1, introductoryOffer: null, recurringSubscriptionPeriod: 'P1M', subscriptionGroupID: g.id, displayPrice: '4.99' });
  const addGroup = () => { const g = { id: code(), localizations: [], name: groups.length ? `Group ${groups.length + 1}` : 'Premium', subscriptions: [] }; groups.push(g); subscribe(g); };
  const remove = async () => {
    if (!(await confirmed({ title: `Delete ${item.referenceName || item.productID}?`, message: 'It is removed from this configuration. You can undo this in the editor.', action: 'Delete', danger: true }))) return;
    for (const l of [store.products, store.nonRenewingSubscriptions, ...groups.map((g) => g.subscriptions)]) if (l.includes(item)) l.splice(l.indexOf(item), 1);
    store.subscriptionGroups = groups.filter((g) => g.subscriptions.length);
    save();
  };
  if (item) item.localizations ??= [];
  const text = item?.localizations[0] ?? { description: '', displayName: '', locale: 'en_US' };
  const setText = (patch: object) => { item.localizations[0] = { ...text, ...patch }; save(); };
  const set = (patch: object) => { Object.assign(item, patch); save(); };
  const price = (v: string) => (/^\d+([.,]\d{1,2})?$/.test(v.trim()) ? v.trim().replace(',', '.') : null);
  const taken = item && all.some((p) => p !== item && p.productID === item.productID);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[200px_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col border-r border-divider bg-sidebar">
        <div className="scroll list min-h-0 flex-1 py-1" aria-label="Products">{lists.map(([name, list], i) => list.length > 0 && <div key={i}><div className="heading">{name}</div>{list.map((p) => <button key={p.internalID} type="button" className={`row ${p === item ? 'selected' : ''}`} style={{ paddingLeft: 10 }} onClick={() => setPicked(p.internalID)}><Icon as={KIND[p.type]?.[1] ?? Package} size={13} /><span className="label">{p.localizations?.[0]?.displayName || p.referenceName || p.productID}</span><span className="meta">{p.displayPrice}</span></button>)}</div>)}</div>
        <div className="filterbar"><MenuButton label="Add product" items={() => [{ label: 'Consumable', run: () => add('Consumable', store.products) }, { label: 'Non-Consumable', run: () => add('NonConsumable', store.products) }, { label: 'Non-Renewing Subscription', run: () => add('NonRenewingSubscription', store.nonRenewingSubscriptions) }, {}, ...groups.map((g) => ({ label: `Subscription in ${g.name}`, run: () => subscribe(g) })), { label: 'New Subscription Group', run: addGroup }]}><Plus size={13} /></MenuButton><XcodeTooltip label="Delete product"><button type="button" className="tool" aria-label="Delete product" disabled={!item} onClick={() => void remove()}><Trash2 size={12} /></button></XcodeTooltip></div>
      </div>
      <div className="scroll wide-rows min-h-0">
        {!item ? <Empty title="No Products">Add a product to test purchases in the preview.</Empty> : <>
          <Section title={KIND[item.type]?.[0] ?? item.type}>
            <Row name="Product ID"><Commit label="Product ID" className="field w-full" value={item.productID ?? ''} onCommit={(v) => v && set({ productID: v })} /></Row>
            {taken && <Row name=""><span className="text-error">Another product already uses this ID</span></Row>}
            <Row name="Reference"><Commit label="Reference name" className="field w-full" value={item.referenceName ?? ''} onCommit={(v) => set({ referenceName: v })} /></Row>
            <Row name="Price"><Commit label="Price" className="field w-28" value={String(item.displayPrice ?? '')} onCommit={(v) => { const p = price(v); if (p) set({ displayPrice: p }); else redraw((n) => n + 1); }} /></Row>
            <Row name=""><Check checked={item.familyShareable === true} onChange={(v) => set({ familyShareable: v })}>Family Sharing</Check></Row>
          </Section>
          <Section title="Shown to Customers">
            <Row name="Name"><Commit label="Display name" className="field w-full" value={text.displayName} onCommit={(v) => setText({ displayName: v })} /></Row>
            <Row name="Description"><Commit label="Description" className="field w-full" value={text.description} onCommit={(v) => setText({ description: v })} /></Row>
          </Section>
          {group && <Section title="Subscription">
            <Row name="Group"><Commit label="Group name" className="field w-full" value={group.name} onCommit={(v) => { if (v) { group.name = v; save(); } }} /></Row>
            <Row name="Group ID"><span className="select-text">{group.id}</span></Row>
            <Row name="Renews Every"><select className="field" aria-label="Renews every" value={item.recurringSubscriptionPeriod} onChange={(e) => set({ recurringSubscriptionPeriod: e.target.value })}>{PERIODS.slice(1, 8).filter(([v]) => v !== 'P2W').map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Row>
            <Row name="Intro Offer"><select className="field" aria-label="Introductory offer" value={item.introductoryOffer?.paymentMode ?? ''} onChange={(e) => set({ introductoryOffer: e.target.value ? { displayPrice: '0.99', internalID: code(), subscriptionPeriod: 'P1W', ...item.introductoryOffer, paymentMode: e.target.value } : null })}><option value="">None</option><option value="free">Free trial</option><option value="payAsYouGo">Pay as you go</option><option value="payUpFront">Pay up front</option></select></Row>
            {item.introductoryOffer && <Row name="Offer Lasts"><select className="field" aria-label="Offer lasts" value={item.introductoryOffer.subscriptionPeriod} onChange={(e) => set({ introductoryOffer: { ...item.introductoryOffer, subscriptionPeriod: e.target.value } })}>{PERIODS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Row>}
            {item.introductoryOffer && item.introductoryOffer.paymentMode !== 'free' && <Row name="Offer Price"><Commit label="Offer price" className="field w-28" value={String(item.introductoryOffer.displayPrice ?? '')} onCommit={(v) => { const p = price(v); if (p) set({ introductoryOffer: { ...item.introductoryOffer, displayPrice: p } }); else redraw((n) => n + 1); }} /></Row>}
          </Section>}
        </>}
        <Section title="Preview Purchases">
          <Row name=""><Check checked={settings._askToBuyEnabled === true} onChange={(v) => { settings._askToBuyEnabled = v; save(); }}>Ask to Buy (purchases stay pending)</Check></Row>
          <Row name=""><Check checked={settings._failTransactionsEnabled === true} onChange={(v) => { settings._failTransactionsEnabled = v; save(); }}>Fail every purchase</Check></Row>
          <Row name=""><button type="button" className="button" onClick={() => void resetPurchases()}>Reset Purchases</button></Row>
        </Section>
      </div>
    </div>
  );
}
