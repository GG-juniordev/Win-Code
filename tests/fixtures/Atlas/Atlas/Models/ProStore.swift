import Observation
import StoreKit

@MainActor
@Observable
final class ProStore {
    static let productID = "com.example.atlas.pro"
    private(set) var isPro = false
    private(set) var product: Product?

    func refresh() async {
        product = try? await Product.products(for: [Self.productID]).first
        for await result in StoreKit.Transaction.currentEntitlements {
            if case .verified(let transaction) = result, transaction.productID == Self.productID { isPro = true }
        }
    }

    func buy() async {
        guard let product, case .success(.verified(let transaction)) = try? await product.purchase() else { return }
        await transaction.finish()
        isPro = true
    }
}
