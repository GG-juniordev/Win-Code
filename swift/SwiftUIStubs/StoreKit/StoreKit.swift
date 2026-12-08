// Declaration-only subset of StoreKit 2, so apps that sell things type-check on Windows.
import Foundation
import SwiftUI

public func _storeStub<T>() -> T { fatalError("StoreKit stubs are declaration-only") }

public enum VerificationResult<SignedType> {
    public enum VerificationError: Error { case revokedCertificate, invalidCertificateChain, invalidSignature, invalidEncoding, invalidDeviceVerification, missingRequiredProperties }
    case unverified(SignedType, VerificationResult<SignedType>.VerificationError)
    case verified(SignedType)
    public var payloadValue: SignedType { get throws { _storeStub() } }
    public var unsafePayloadValue: SignedType { _storeStub() }
    public var jwsRepresentation: String { _storeStub() }
}
extension VerificationResult: Equatable where SignedType: Equatable {}
extension VerificationResult: Hashable where SignedType: Hashable {}
extension VerificationResult: Sendable where SignedType: Sendable {}

public enum StoreKitError: Error { case unknown, userCancelled, networkError(URLError), systemError(any Error), notAvailableInStorefront, notEntitled, unsupported }

public struct Product: Identifiable, Hashable, Sendable {
    public struct ProductType: RawRepresentable, Hashable, Sendable {
        public let rawValue: String
        public init(rawValue: String) { self.rawValue = rawValue }
        public static let consumable = ProductType(rawValue: "Consumable")
        public static let nonConsumable = ProductType(rawValue: "Non-Consumable")
        public static let nonRenewable = ProductType(rawValue: "Non-Renewing Subscription")
        public static let autoRenewable = ProductType(rawValue: "Auto-Renewable Subscription")
    }
    public enum PurchaseResult: Sendable { case success(VerificationResult<Transaction>), userCancelled, pending }
    public enum PurchaseError: Error { case invalidQuantity, productUnavailable, purchaseNotAllowed, ineligibleForOffer, invalidOfferIdentifier, invalidOfferPrice, invalidOfferSignature, missingOfferParameters }
    public struct PurchaseOption: Hashable, Sendable {
        public static func appAccountToken(_ token: UUID) -> PurchaseOption { _storeStub() }
        public static func quantity(_ quantity: Int) -> PurchaseOption { _storeStub() }
        public static func simulatesAskToBuyInSandbox(_ simulate: Bool) -> PurchaseOption { _storeStub() }
    }
    public struct SubscriptionPeriod: Hashable, Sendable {
        public enum Unit: Hashable, Sendable { case day, week, month, year }
        public let unit: Unit
        public let value: Int
    }
    public struct SubscriptionOffer: Hashable, Sendable {
        public struct PaymentMode: RawRepresentable, Hashable, Sendable {
            public let rawValue: String
            public init(rawValue: String) { self.rawValue = rawValue }
            public static let payAsYouGo = PaymentMode(rawValue: "PayAsYouGo")
            public static let payUpFront = PaymentMode(rawValue: "PayUpFront")
            public static let freeTrial = PaymentMode(rawValue: "FreeTrial")
        }
        public let id: String?
        public let price: Decimal
        public let displayPrice: String
        public let period: SubscriptionPeriod
        public let periodCount: Int
        public let paymentMode: PaymentMode
    }
    public struct SubscriptionInfo: Hashable, Sendable {
        public struct RenewalState: RawRepresentable, Hashable, Sendable {
            public let rawValue: Int
            public init(rawValue: Int) { self.rawValue = rawValue }
            public static let subscribed = RenewalState(rawValue: 1)
            public static let expired = RenewalState(rawValue: 2)
            public static let inBillingRetryPeriod = RenewalState(rawValue: 3)
            public static let inGracePeriod = RenewalState(rawValue: 4)
            public static let revoked = RenewalState(rawValue: 5)
        }
        public struct Status: Hashable, Sendable {
            public let state: RenewalState
            public let transaction: VerificationResult<Transaction>
        }
        public let introductoryOffer: SubscriptionOffer?
        public let promotionalOffers: [SubscriptionOffer]
        public let subscriptionGroupID: String
        public let groupDisplayName: String
        public let groupLevel: Int
        public let subscriptionPeriod: SubscriptionPeriod
        public var isEligibleForIntroOffer: Bool { get async { _storeStub() } }
        public static func isEligibleForIntroOffer(for groupID: String) async -> Bool { _storeStub() }
        public var status: [Status] { get async throws { _storeStub() } }
        public static func status(for groupID: String) async throws -> [Status] { _storeStub() }
    }
    public let id: String
    public let type: ProductType
    public let displayName: String
    public let description: String
    public let price: Decimal
    public let displayPrice: String
    public let isFamilyShareable: Bool
    public let subscription: SubscriptionInfo?
    public var priceFormatStyle: Decimal.FormatStyle.Currency { _storeStub() }
    public static func products<Identifiers: Collection>(for identifiers: Identifiers) async throws -> [Product] where Identifiers.Element == String { _storeStub() }
    @discardableResult public func purchase(options: Set<PurchaseOption> = []) async throws -> PurchaseResult { _storeStub() }
    public var currentEntitlement: VerificationResult<Transaction>? { get async { _storeStub() } }
    public var latestTransaction: VerificationResult<Transaction>? { get async { _storeStub() } }
}

public struct Transaction: Identifiable, Hashable, Sendable {
    public struct Transactions: AsyncSequence, Sendable {
        public typealias Element = VerificationResult<Transaction>
        public struct AsyncIterator: AsyncIteratorProtocol { public mutating func next() async -> VerificationResult<Transaction>? { _storeStub() } }
        public func makeAsyncIterator() -> AsyncIterator { _storeStub() }
    }
    public let id: UInt64
    public let originalID: UInt64
    public let productID: String
    public let productType: Product.ProductType
    public let purchaseDate: Date
    public let originalPurchaseDate: Date
    public let expirationDate: Date?
    public let revocationDate: Date?
    public let subscriptionGroupID: String?
    public let isUpgraded: Bool
    public let purchasedQuantity: Int
    public let appAccountToken: UUID?
    public func finish() async {}
    public static var currentEntitlements: Transactions { _storeStub() }
    public static var all: Transactions { _storeStub() }
    public static var unfinished: Transactions { _storeStub() }
    public static var updates: Transactions { _storeStub() }
    public static func currentEntitlement(for productID: String) async -> VerificationResult<Transaction>? { _storeStub() }
    public static func latest(for productID: String) async -> VerificationResult<Transaction>? { _storeStub() }
}

public enum AppStore {
    public static func sync() async throws {}
    public static var canMakePayments: Bool { _storeStub() }
}

// MARK: - Views

@MainActor public struct ProductView<Icon: View>: View {
    public init(id productID: Product.ID, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: () -> Icon) {}
    public init(_ product: Product, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: () -> Icon) {}
    public var body: some View { EmptyView() }
}
extension ProductView where Icon == EmptyView {
    public init(id productID: Product.ID, prefersPromotionalIcon: Bool = false) {}
    public init(_ product: Product, prefersPromotionalIcon: Bool = false) {}
}
@MainActor public struct StoreView<Icon: View>: View {
    public init(ids: some Collection<Product.ID>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon) {}
    public init(products: some Collection<Product>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon) {}
    public var body: some View { EmptyView() }
}
extension StoreView where Icon == EmptyView {
    public init(ids: some Collection<Product.ID>, prefersPromotionalIcon: Bool = false) {}
    public init(products: some Collection<Product>, prefersPromotionalIcon: Bool = false) {}
}
@MainActor public struct SubscriptionStoreView<Content: View>: View {
    public init(groupID: String, @ViewBuilder marketingContent: () -> Content) {}
    public init(productIDs: some Collection<Product.ID>, @ViewBuilder marketingContent: () -> Content) {}
    public init(subscriptions: some Collection<Product>, @ViewBuilder marketingContent: () -> Content) {}
    public var body: some View { EmptyView() }
}
extension SubscriptionStoreView where Content == EmptyView {
    public init(groupID: String) {}
    public init(productIDs: some Collection<Product.ID>) {}
    public init(subscriptions: some Collection<Product>) {}
}

public protocol ProductViewStyle {}
public struct AutomaticProductViewStyle: ProductViewStyle { public init() {} }
public struct CompactProductViewStyle: ProductViewStyle { public init() {} }
public struct LargeProductViewStyle: ProductViewStyle { public init() {} }
public struct RegularProductViewStyle: ProductViewStyle { public init() {} }
extension ProductViewStyle where Self == AutomaticProductViewStyle { public static var automatic: Self { Self() } }
extension ProductViewStyle where Self == CompactProductViewStyle { public static var compact: Self { Self() } }
extension ProductViewStyle where Self == LargeProductViewStyle { public static var large: Self { Self() } }
extension ProductViewStyle where Self == RegularProductViewStyle { public static var regular: Self { Self() } }
public struct SubscriptionStoreControlStyle { public static var automatic: Self { Self() }; public static var buttons: Self { Self() }; public static var picker: Self { Self() }; public static var prominentPicker: Self { Self() } }
public struct StoreButtonKind { public static var cancellation: Self { Self() }; public static var restorePurchases: Self { Self() }; public static var redeemCode: Self { Self() }; public static var signIn: Self { Self() }; public static var policies: Self { Self() } }

extension View {
    public func productViewStyle(_ style: some ProductViewStyle) -> some View { self }
    public func subscriptionStoreControlStyle(_ style: SubscriptionStoreControlStyle) -> some View { self }
    public func storeButton(_ visibility: Visibility, for buttonKinds: StoreButtonKind...) -> some View { self }
    public func onInAppPurchaseStart(perform action: ((Product) async -> Void)?) -> some View { self }
    public func onInAppPurchaseCompletion(perform action: ((Product, Result<Product.PurchaseResult, any Error>) async -> Void)?) -> some View { self }
}

public struct PurchaseAction: Sendable { @discardableResult public func callAsFunction(_ product: Product, options: Set<Product.PurchaseOption> = []) async throws -> Product.PurchaseResult { _storeStub() } }
public struct RequestReviewAction: Sendable { public func callAsFunction() {} }
extension EnvironmentValues {
    public var purchase: PurchaseAction { _storeStub() }
    public var requestReview: RequestReviewAction { _storeStub() }
}
