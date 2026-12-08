import StoreKit
import SwiftUI

enum ShopError: Error { case failedVerification }

@MainActor @Observable
final class Shop {
    private(set) var coffees: [Product] = []
    private(set) var plans: [Product] = []
    private(set) var owned: Set<String> = []
    private(set) var cups = 0
    private(set) var message = "Ready"
    private var updates: Task<Void, Never>?

    init() {
        updates = Task {
            for await result in StoreKit.Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                message = "Update \(transaction.productID)"
                await refresh()
                await transaction.finish()
            }
        }
    }

    func load() async {
        do {
            let products = try await Product.products(for: ["coffee", "theme", "pro.monthly", "pro.yearly"])
            coffees = products.filter { $0.type == .consumable || $0.type == .nonConsumable }.sorted { $0.price < $1.price }
            plans = products.filter { $0.type == .autoRenewable }
        } catch {
            message = "Failed to load"
        }
        await refresh()
    }

    func buy(_ product: Product) async throws {
        switch try await product.purchase() {
        case .success(let verification):
            let transaction = try check(verification)
            if transaction.productType == .consumable { cups += 1 }
            await refresh()
            await transaction.finish()
            message = "Bought \(product.displayName)"
        case .userCancelled:
            message = "Cancelled"
        case .pending:
            message = "Waiting for approval"
        @unknown default:
            break
        }
    }

    func check<T>(_ result: VerificationResult<T>) throws -> T {
        switch result {
        case .unverified: throw ShopError.failedVerification
        case .verified(let safe): return safe
        }
    }

    func refresh() async {
        var found: Set<String> = []
        for await result in StoreKit.Transaction.currentEntitlements {
            if let transaction = try? check(result), transaction.revocationDate == nil { found.insert(transaction.productID) }
        }
        owned = found
    }
}

struct ShopView: View {
    @State private var shop = Shop()
    @State private var paywall = false

    var body: some View {
        NavigationStack {
            List {
                Section("Extras") {
                    ForEach(shop.coffees) { product in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(product.displayName)
                                Text(product.description).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if shop.owned.contains(product.id) {
                                Image(systemName: "checkmark").accessibilityLabel("Owned")
                            } else {
                                Button(product.displayPrice) {
                                    Task { do { try await shop.buy(product) } catch { print("Purchase failed") } }
                                }
                            }
                        }
                    }
                }
                Section("Pro") {
                    ForEach(shop.plans) { plan in
                        if let info = plan.subscription {
                            Text("\(plan.displayName), every \(info.subscriptionPeriod.value) \(info.subscriptionPeriod.unit == .month ? "month" : "year")")
                        }
                    }
                    Button("See Plans") { paywall = true }
                }
                Text("Cups: \(shop.cups)")
                Text(shop.message)
            }
            .navigationTitle("Shop")
            .task { await shop.load() }
            .sheet(isPresented: $paywall) {
                SubscriptionStoreView(groupID: "PRO") {
                    Label("Everything in Pro", systemImage: "sparkles").font(.title2)
                }
                .storeButton(.visible, for: .restorePurchases)
                .onInAppPurchaseCompletion { product, result in
                    if case .success(.success(let verification)) = result, case .verified(let transaction) = verification {
                        print("Subscribed to \(transaction.productID)")
                        await shop.refresh()
                        paywall = false
                    }
                }
            }
        }
    }
}

#Preview("Shop") { ShopView() }

#Preview("Views") {
    VStack {
        ProductView(id: "coffee") { Image(systemName: "cup.and.saucer.fill").font(.largeTitle) }
        ProductView(id: "theme").productViewStyle(.compact)
        ProductView(id: "coffee") { Image(systemName: "cup.and.saucer") }.productViewStyle(.large)
    }
    .padding()
}

#Preview("Store") { StoreView(ids: ["coffee", "theme"]) }
