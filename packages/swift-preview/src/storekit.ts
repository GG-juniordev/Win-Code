// A simulated StoreKit for previews. The API is written in Swift and interpreted like the app's own code.
// Products come from the project's .storekit file. Nothing here contacts Apple or charges anyone.
import { parseSwift } from './parser';
import { DateVal, Dbl, Dict } from './values';

export interface StoreProduct {
  id: string;
  type: 'consumable' | 'nonConsumable' | 'autoRenewable' | 'nonRenewable';
  name: string;
  description: string;
  price: string;
  family: boolean;
  /** ISO 8601 duration such as P1M, for subscriptions. */
  period?: string;
  group?: string;
  groupName?: string;
  level?: number;
  intro?: { mode: 'free' | 'payAsYouGo' | 'payUpFront'; period: string; price: string };
}
export interface StoreConfig { products: StoreProduct[]; currency: string; askToBuy: boolean; fail: boolean }
export const NO_STORE: StoreConfig = { products: [], currency: 'USD', askToBuy: false, fail: false };

/** Reads the parts of an Xcode StoreKit configuration file that previews use. */
export function readStore(json: any): StoreConfig {
  const text = (p: any, key: string) => p.localizations?.find((l: any) => /^en/i.test(l.locale ?? ''))?.[key] || p.localizations?.[0]?.[key] || '';
  const base = (p: any, type: StoreProduct['type']): StoreProduct => ({ id: p.productID ?? '', type, name: text(p, 'displayName') || p.referenceName || p.productID || '', description: text(p, 'description'), price: String(p.displayPrice ?? '0'), family: p.familyShareable === true });
  return {
    currency: currencyOf(json.settings?._storefront, json.settings?._locale), askToBuy: json.settings?._askToBuyEnabled === true, fail: json.settings?._failTransactionsEnabled === true,
    products: [
      ...(json.products ?? []).map((p: any) => base(p, p.type === 'Consumable' ? 'consumable' : 'nonConsumable')),
      ...(json.nonRenewingSubscriptions ?? []).map((p: any) => base(p, 'nonRenewable')),
      ...(json.subscriptionGroups ?? []).flatMap((g: any) => (g.subscriptions ?? []).map((p: any): StoreProduct => ({ ...base(p, 'autoRenewable'), period: p.recurringSubscriptionPeriod ?? 'P1M', group: g.id, groupName: g.name, level: p.groupNumber ?? 1, intro: p.introductoryOffer ? { mode: p.introductoryOffer.paymentMode ?? 'free', period: p.introductoryOffer.subscriptionPeriod ?? 'P1W', price: String(p.introductoryOffer.displayPrice ?? '0') } : undefined }))),
    ].filter((p) => p.id),
  };
}
const currencyOf = (store?: string, locale?: string) => ({ GBR: 'GBP', JPN: 'JPY', CAN: 'CAD', AUS: 'AUD', CHE: 'CHF', IND: 'INR', BRA: 'BRL', CHN: 'CNY', KOR: 'KRW', MEX: 'MXN' } as Record<string, string>)[store ?? ''] ?? (/^(DEU|FRA|ITA|ESP|NLD|BEL|AUT|IRL|PRT|FIN|GRC)$/.test(store ?? '') || /_(DE|FR|IT|ES|NL|IE)$/.test(locale ?? '') ? 'EUR' : 'USD');

export const periodOf = (iso: string): [number, 'day' | 'week' | 'month' | 'year'] => { const m = /^P(\d+)([DWMY])$/.exec(iso); return m ? [Number(m[1]), ({ D: 'day', W: 'week', M: 'month', Y: 'year' } as const)[m[2] as 'D']] : [1, 'month']; };
export const periodText = (iso: string) => { const [n, unit] = periodOf(iso); return n === 1 ? unit : `${n} ${unit}s`; };

interface Sale { id: number; product: StoreProduct; at: number; expires?: number }
export type Outcome = 'success' | 'cancelled' | 'pending' | 'failed';

/** Purchases made in this preview. They last until Reset Purchases. */
export class Store {
  config = NO_STORE;
  private sales: Sale[] = [];
  private next = 1;
  private watchers = new Set<(s: Dict) => void>();
  /** Shows the purchase sheet. */
  ask: (p: StoreProduct, trial: boolean) => Promise<boolean> = async () => true;
  changed = () => {};

  reset() { this.sales = []; this.watchers.clear(); }
  price(p: string) { return new Intl.NumberFormat(this.locale, { style: 'currency', currency: this.config.currency }).format(Number(p)); }
  locale = 'en-US';

  private find(id: string) { return this.config.products.find((p) => p.id === id); }
  private active() { return this.sales.filter((s) => s.product.type !== 'consumable' && (!s.expires || s.expires > Date.now())); }
  private fresh(p: StoreProduct) { return Boolean(p.intro && !this.sales.some((s) => s.product.group === p.group)); }

  private dict = (o: Record<string, unknown>) => new Dict(Object.entries(o));
  private product(p: StoreProduct) {
    const [value, unit] = periodOf(p.period ?? 'P1M');
    const [introValue, introUnit] = periodOf(p.intro?.period ?? 'P1W');
    return this.dict({ id: p.id, type: p.type, name: p.name, description: p.description, price: new Dbl(Number(p.price)), displayPrice: this.price(p.price), currency: this.config.currency, family: p.family, group: p.group ?? '', groupName: p.groupName ?? '', level: p.level ?? 0, value, unit, intro: p.intro?.mode ?? '', introValue, introUnit, introPrice: new Dbl(Number(p.intro?.price ?? 0)), introDisplayPrice: this.price(p.intro?.price ?? '0') });
  }
  private sale(s: Sale) { return this.dict({ id: s.id, productID: s.product.id, type: s.product.type, group: s.product.group ?? null, at: new DateVal(s.at), expires: s.expires ? new DateVal(s.expires) : null, trial: Boolean(s.product.intro && this.sales.find((x) => x.product.group === s.product.group) === s) }); }

  /** Answers the Swift code below. */
  call(what: string, arg: any, arg2?: any): any {
    switch (what) {
      case 'products': return (arg as string[]).flatMap((id) => { const p = this.find(id); return p ? [this.product(p)] : []; });
      case 'group': return this.config.products.filter((p) => p.group && (p.group === arg || p.groupName === arg)).sort((a, b) => a.level! - b.level!).map((p) => this.product(p));
      case 'owned': return this.active().some((s) => s.product.id === arg);
      case 'eligible': { const p = this.find(arg); return Boolean(p && this.fresh(p)); }
      case 'entitlements': return this.active().map((s) => this.sale(s));
      case 'all': return [...this.sales].reverse().map((s) => this.sale(s));
      case 'updates': return this.updates();
      case 'purchase': return this.purchase(arg, arg2 === true);
      default: throw new Error(`StoreKit preview: ${what}`);
    }
  }
  private async *updates() {
    const queue: Dict[] = [];
    let wake = () => {};
    const push = (s: Dict) => { queue.push(s); wake(); };
    this.watchers.add(push);
    while (this.watchers.has(push)) { if (queue.length) yield queue.shift()!; else await new Promise<void>((r) => { wake = r; }); }
  }
  private async purchase(id: string, announce: boolean): Promise<Dict> {
    const p = this.find(id);
    const done = (outcome: Outcome, sale?: Sale) => this.dict({ outcome, sale: sale ? this.sale(sale) : null });
    if (!p || this.config.fail) return done('failed');
    // Buying something already owned succeeds with the purchase made before.
    const owned = this.active().find((s) => s.product.id === id);
    if (owned) return done('success', owned);
    if (!(await this.ask(p, this.fresh(p)))) return done('cancelled');
    if (this.config.askToBuy) return done('pending');
    const at = Date.now();
    let expires: number | undefined;
    if (p.period && p.type === 'autoRenewable') {
      const [n, unit] = periodOf(this.fresh(p) && p.intro ? p.intro.period : p.period);
      const d = new Date(at);
      if (unit === 'year') d.setFullYear(d.getFullYear() + n); else if (unit === 'month') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (unit === 'week' ? 7 : 1));
      expires = d.getTime();
      // One subscription per group: choosing another level replaces it.
      for (const s of this.active()) if (s.product.group === p.group) s.expires = at;
    }
    const sale: Sale = { id: this.next++, product: p, at, expires };
    this.sales.push(sale);
    if (announce) for (const w of this.watchers) w(this.sale(sale));
    this.changed();
    return done('success', sale);
  }
}

export const STOREKIT = 'StoreKit';
let parsed: ReturnType<typeof parseSwift> | null = null;
export const storeKitSource = () => (parsed ??= parseSwift(STOREKIT, SOURCE));

const SOURCE = String.raw`
enum VerificationResult<SignedType> {
  case unverified(SignedType, Error)
  case verified(SignedType)
  var payloadValue: SignedType { get throws { switch self { case .verified(let v): return v; case .unverified(_, let e): throw e } } }
  var unsafePayloadValue: SignedType { switch self { case .verified(let v): return v; case .unverified(let v, _): return v } }
}
enum StoreKitError: Error { case unknown, userCancelled, notAvailableInStorefront, notEntitled }

struct Product: Identifiable, Hashable {
  enum ProductType { case consumable, nonConsumable, autoRenewable, nonRenewable }
  enum PurchaseResult { case success(VerificationResult<Transaction>), userCancelled, pending }
  enum PurchaseError: Error { case invalidQuantity, productUnavailable, purchaseNotAllowed }
  struct SubscriptionPeriod: Hashable {
    enum Unit { case day, week, month, year }
    let unit: Unit
    let value: Int
  }
  struct SubscriptionOffer {
    enum PaymentMode { case freeTrial, payAsYouGo, payUpFront }
    let paymentMode: PaymentMode
    let period: SubscriptionPeriod
    let price: Decimal
    let displayPrice: String
  }
  struct SubscriptionInfo {
    enum RenewalState { case subscribed, expired, inBillingRetryPeriod, inGracePeriod, revoked }
    struct Status {
      let state: RenewalState
      let transaction: VerificationResult<Transaction>
    }
    let productID: String
    let subscriptionGroupID: String
    let groupDisplayName: String
    let groupLevel: Int
    let subscriptionPeriod: SubscriptionPeriod
    let introductoryOffer: SubscriptionOffer?
    var isEligibleForIntroOffer: Bool { _storeKit("eligible", productID) }
    var status: [Status] { _storeKit("entitlements", "").filter { $0["group"] == subscriptionGroupID }.map { Status(state: .subscribed, transaction: .verified(Transaction(raw: $0))) } }
    static func status(for groupID: String) async throws -> [Status] { _storeKit("entitlements", "").filter { $0["group"] == groupID }.map { Status(state: .subscribed, transaction: .verified(Transaction(raw: $0))) } }
  }

  let id: String
  let type: ProductType
  let displayName: String
  let description: String
  let price: Decimal
  let displayPrice: String
  let isFamilyShareable: Bool
  let subscription: SubscriptionInfo?
  let currency: String
  var priceFormatStyle: Any { .currency(code: currency) }

  init(raw: [String: Any]) {
    id = raw["id"]!
    type = _type(raw["type"]!)
    displayName = raw["name"]!
    description = raw["description"]!
    price = raw["price"]!
    displayPrice = raw["displayPrice"]!
    currency = raw["currency"]!
    isFamilyShareable = raw["family"]!
    if raw["type"]! == "autoRenewable" {
      let offer: SubscriptionOffer? = raw["intro"]! == "" ? nil : SubscriptionOffer(paymentMode: raw["intro"]! == "free" ? .freeTrial : raw["intro"]! == "payAsYouGo" ? .payAsYouGo : .payUpFront, period: SubscriptionPeriod(unit: _unit(raw["introUnit"]!), value: raw["introValue"]!), price: raw["introPrice"]!, displayPrice: raw["introDisplayPrice"]!)
      subscription = SubscriptionInfo(productID: raw["id"]!, subscriptionGroupID: raw["group"]!, groupDisplayName: raw["groupName"]!, groupLevel: raw["level"]!, subscriptionPeriod: SubscriptionPeriod(unit: _unit(raw["unit"]!), value: raw["value"]!), introductoryOffer: offer)
    } else {
      subscription = nil
    }
  }
  static func == (a: Product, b: Product) -> Bool { a.id == b.id }

  static func products(for identifiers: [String]) async throws -> [Product] { _storeKit("products", Array(identifiers)).map { Product(raw: $0) } }
  func purchase(options: [Any] = [], _announce: Bool = false) async throws -> PurchaseResult {
    let r = await _storeKit("purchase", id, _announce)
    switch r["outcome"]! {
    case "success": return .success(.verified(Transaction(raw: r["sale"]!)))
    case "pending": return .pending
    case "cancelled": return .userCancelled
    default: throw StoreKitError.unknown
    }
  }
  var currentEntitlement: VerificationResult<Transaction>? { _storeKit("entitlements", "").first { $0["productID"] == id }.map { .verified(Transaction(raw: $0)) } }
  var latestTransaction: VerificationResult<Transaction>? { _storeKit("all", "").first { $0["productID"] == id }.map { .verified(Transaction(raw: $0)) } }
}
func _type(_ s: String) -> Product.ProductType { s == "consumable" ? .consumable : s == "nonConsumable" ? .nonConsumable : s == "autoRenewable" ? .autoRenewable : .nonRenewable }
func _unit(_ s: String) -> Product.SubscriptionPeriod.Unit { s == "day" ? .day : s == "week" ? .week : s == "month" ? .month : .year }

struct Transaction: Identifiable, Hashable {
  let id: Int
  let originalID: Int
  let productID: String
  let productType: Product.ProductType
  let purchaseDate: Date
  let originalPurchaseDate: Date
  let expirationDate: Date?
  let revocationDate: Date?
  let subscriptionGroupID: String?
  let isUpgraded: Bool
  let purchasedQuantity: Int
  init(raw: [String: Any]) {
    id = raw["id"]!
    originalID = raw["id"]!
    productID = raw["productID"]!
    productType = _type(raw["type"]!)
    purchaseDate = raw["at"]!
    originalPurchaseDate = raw["at"]!
    expirationDate = raw["expires"]
    revocationDate = nil
    subscriptionGroupID = raw["group"]
    isUpgraded = false
    purchasedQuantity = 1
  }
  func finish() async {}
  static var currentEntitlements: [VerificationResult<Transaction>] { _storeKit("entitlements", "").map { .verified(Transaction(raw: $0)) } }
  static var all: [VerificationResult<Transaction>] { _storeKit("all", "").map { .verified(Transaction(raw: $0)) } }
  static var unfinished: [VerificationResult<Transaction>] { [] }
  static var updates: Any { _storeKit("updates", "") }
  static func currentEntitlement(for id: String) async -> VerificationResult<Transaction>? { _storeKit("entitlements", "").first { $0["productID"] == id }.map { .verified(Transaction(raw: $0)) } }
  static func latest(for id: String) async -> VerificationResult<Transaction>? { _storeKit("all", "").first { $0["productID"] == id }.map { .verified(Transaction(raw: $0)) } }
}
enum AppStore {
  static func sync() async throws {}
  static var canMakePayments: Bool { true }
}

struct ProductView: View {
  @Environment(\.productViewStyle) private var style: String
  @Environment(\._purchaseStart) private var started: (Product) -> Void
  @Environment(\._purchaseDone) private var done: ((Product, Any) -> Void)?
  let id: String
  let icon: () -> AnyView
  init(id: String, prefersPromotionalIcon: Bool = false, icon: @escaping () -> AnyView = { EmptyView() }) { self.id = id; self.icon = icon }
  init(_ product: Product, prefersPromotionalIcon: Bool = false, icon: @escaping () -> AnyView = { EmptyView() }) { self.id = product.id; self.icon = icon }
  var body: some View {
    if let raw = _storeKit("products", [id]).first {
      let product = Product(raw: raw)
      if style == "large" {
        VStack(spacing: 10) {
          icon().frame(maxHeight: 160)
          Text(product.displayName).font(.headline)
          Text(product.description).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
          price(product)
        }.padding().frame(maxWidth: .infinity)
      } else {
        HStack(spacing: 12) {
          icon().frame(maxWidth: 64, maxHeight: style == "compact" ? 44 : 64)
          VStack(alignment: .leading, spacing: 2) {
            Text(product.displayName).font(.headline)
            if style != "compact" { Text(product.description).font(.subheadline).foregroundStyle(.secondary) }
          }
          Spacer(minLength: 8)
          price(product)
        }.padding(.vertical, style == "compact" ? 4 : 10)
      }
    } else {
      Text("No product “\(id)” in the StoreKit configuration").font(.footnote).foregroundStyle(.secondary).padding()
    }
  }
  func price(_ product: Product) -> some View {
    Button { Task { await buy(product) } } label: {
      if product.type != .consumable && _storeKit("owned", product.id) { Image(systemName: "checkmark").accessibilityLabel("Purchased") } else { Text(product.displayPrice).fontWeight(.semibold).lineLimit(1) }
    }.buttonStyle(.bordered).buttonBorderShape(.capsule)
  }
  func buy(_ product: Product) async {
    started(product)
    do {
      let result = try await product.purchase(_announce: done == nil)
      if let done { done(product, .success(result)) }
    } catch {
      if let done { done(product, .failure(error)) }
    }
  }
}

struct StoreView: View {
  let ids: [String]
  let icon: (Product) -> AnyView
  init(ids: [String], prefersPromotionalIcon: Bool = false, icon: @escaping (Product) -> AnyView = { _ in EmptyView() }) { self.ids = Array(ids); self.icon = icon }
  init(products: [Product], prefersPromotionalIcon: Bool = false, icon: @escaping (Product) -> AnyView = { _ in EmptyView() }) { self.ids = products.map { $0.id }; self.icon = icon }
  var body: some View {
    ScrollView {
      VStack(spacing: 12) {
        ForEach(ids, id: \.self) { id in
          ProductView(id: id) { if let raw = _storeKit("products", [id]).first { icon(Product(raw: raw)) } }
            .padding(.horizontal).background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 20))
        }
        Button("Restore Purchases") { Task { try? await AppStore.sync() } }.font(.footnote).padding(.top, 8)
      }.padding()
    }
  }
}

struct SubscriptionStoreView: View {
  @Environment(\._purchaseStart) private var started: (Product) -> Void
  @Environment(\._purchaseDone) private var done: ((Product, Any) -> Void)?
  @State private var selected = ""
  let groupID: String
  let ids: [String]
  let marketing: () -> AnyView
  init(groupID: String, visibleRelationships: Any = 0, marketingContent: @escaping () -> AnyView = { EmptyView() }) { self.groupID = groupID; self.ids = []; self.marketing = marketingContent }
  init(productIDs: [String], marketingContent: @escaping () -> AnyView = { EmptyView() }) { self.groupID = ""; self.ids = Array(productIDs); self.marketing = marketingContent }
  init(subscriptions: [Product], marketingContent: @escaping () -> AnyView = { EmptyView() }) { self.groupID = ""; self.ids = subscriptions.map { $0.id }; self.marketing = marketingContent }
  var plans: [Product] { (ids.isEmpty ? _storeKit("group", groupID) : _storeKit("products", ids)).map { Product(raw: $0) } }
  var body: some View {
    let list = plans
    let current = list.first { $0.id == selected } ?? list.first
    VStack(spacing: 12) {
      ScrollView { marketing().frame(maxWidth: .infinity) }
      if let current {
        ForEach(list) { plan in
          Button { selected = plan.id } label: {
            HStack {
              VStack(alignment: .leading, spacing: 2) {
                Text(plan.displayName).font(.headline)
                Text("\(plan.displayPrice) per \(_period(plan.subscription!.subscriptionPeriod))").font(.subheadline).foregroundStyle(.secondary)
              }
              Spacer()
              Image(systemName: plan.id == current.id ? "checkmark.circle.fill" : "circle").foregroundStyle(plan.id == current.id ? Color.accentColor : Color.secondary)
            }.padding().background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 18))
          }.buttonStyle(.plain)
        }
        Button { Task { await buy(current) } } label: {
          Text(_storeKit("owned", current.id) ? "Subscribed" : _storeKit("eligible", current.id) && current.subscription!.introductoryOffer!.paymentMode == .freeTrial ? "Try It Free" : "Subscribe").fontWeight(.semibold).frame(maxWidth: .infinity)
        }.buttonStyle(.borderedProminent).controlSize(.large).disabled(_storeKit("owned", current.id))
        Text("Plan auto-renews for \(current.displayPrice) per \(_period(current.subscription!.subscriptionPeriod)) until canceled.").font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
      } else {
        Text("No subscriptions for “\(groupID)” in the StoreKit configuration").font(.footnote).foregroundStyle(.secondary).padding()
      }
    }.padding()
  }
  func buy(_ product: Product) async {
    started(product)
    do {
      let result = try await product.purchase(_announce: done == nil)
      if let done { done(product, .success(result)) }
    } catch {
      if let done { done(product, .failure(error)) }
    }
  }
}
func _period(_ p: Product.SubscriptionPeriod) -> String {
  let unit = p.unit == .day ? "day" : p.unit == .week ? "week" : p.unit == .month ? "month" : "year"
  return p.value == 1 ? unit : "\(p.value) \(unit)s"
}
`;
