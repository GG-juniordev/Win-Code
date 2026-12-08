// Stand-in for the system purchase sheet.
import { periodText, type StoreProduct } from './storekit';
import { Symbol } from './symbols';

export interface Asking { product: StoreProduct; trial: boolean; price: (p: string) => string; answer: (yes: boolean) => void }

export function PurchaseSheet({ product: p, trial, price, answer }: Asking) {
  const every = p.period ? ` per ${periodText(p.period)}` : '';
  const free = trial && p.intro?.mode === 'free';
  return (
    <div className="sw-overlay sw-buy" onClick={(e) => e.target === e.currentTarget && answer(false)}>
      <section className="sw-sheet" role="dialog" aria-label="App Store purchase">
        <header><strong>App Store</strong><button type="button" aria-label="Close" onClick={() => answer(false)}><Symbol name="xmark" size={13} weight={700} /></button></header>
        <div className="sw-buyitem"><span><Symbol name={p.type === 'autoRenewable' ? 'arrow.triangle.2.circlepath' : 'bag'} size={24} weight={500} /></span><div><b>{p.name}</b><small>{p.groupName ?? p.description}</small><small>{p.type === 'autoRenewable' ? 'Subscription' : 'In-App Purchase'}</small></div></div>
        <div className="sw-buyprice">{trial && p.intro ? <><b>{free ? `${periodText(p.intro.period)} free` : `${price(p.intro.price)} for ${periodText(p.intro.period)}`}</b><small>Then {price(p.price)}{every}</small></> : <b>{price(p.price)}{every}</b>}</div>
        <small className="sw-buynote">Simulated purchase. Nothing is charged.</small>
        <button type="button" className="sw-buybutton" onClick={() => answer(true)}>{p.type === 'autoRenewable' ? 'Subscribe' : 'Purchase'}</button>
      </section>
    </div>
  );
}
