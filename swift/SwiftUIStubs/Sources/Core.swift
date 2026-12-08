// Declaration-only SwiftUI surface used for type-checking and completion on Windows.
// Nothing here runs: the preview engine in packages/swift-preview interprets the source.
@_exported import Foundation
@_exported import Observation

public func _stub<T>() -> T { fatalError("SwiftUI stubs are declaration-only") }

public struct _StubView: View { public typealias Body = Never }

@MainActor @preconcurrency public protocol View {
    associatedtype Body: View
    @ViewBuilder @MainActor @preconcurrency var body: Self.Body { get }
}
extension View where Body == Never { public var body: Never { _stub() } }
extension Never: View, Scene {
    public typealias Body = Never
    @MainActor @preconcurrency public var body: Never { return fatalError() }
}
extension Optional: View where Wrapped: View { public typealias Body = Never }

@resultBuilder public struct ViewBuilder {
    public static func buildExpression<Content: View>(_ content: Content) -> Content { _stub() }
    public static func buildBlock() -> EmptyView { _stub() }
    public static func buildBlock<Content: View>(_ content: Content) -> Content { _stub() }
    @_disfavoredOverload
    public static func buildBlock<each Content: View>(_ content: repeat each Content) -> TupleView<(repeat each Content)> { _stub() }
    public static func buildIf<Content: View>(_ content: Content?) -> Content? { _stub() }
    public static func buildEither<T: View, F: View>(first: T) -> _ConditionalContent<T, F> { _stub() }
    public static func buildEither<T: View, F: View>(second: F) -> _ConditionalContent<T, F> { _stub() }
    public static func buildLimitedAvailability<Content: View>(_ content: Content) -> AnyView { _stub() }
}
public struct TupleView<T>: View { public typealias Body = Never }
public struct _ConditionalContent<T, F>: View { public typealias Body = Never }
public struct EmptyView: View { public typealias Body = Never; public init() {} }
public struct AnyView: View { public typealias Body = Never; public init<V: View>(_ view: V) {} }
public struct Group<Content: View>: View { public typealias Body = Never; public init(@ViewBuilder content: () -> Content) {} }

@MainActor @preconcurrency public protocol ViewModifier {
    associatedtype Body: View
    typealias Content = _ViewModifier_Content<Self>
    @ViewBuilder @MainActor @preconcurrency func body(content: Self.Content) -> Self.Body
}
public struct _ViewModifier_Content<Modifier>: View { public typealias Body = Never }

// MARK: - App and scenes

@MainActor @preconcurrency public protocol App {
    associatedtype Body: Scene
    @SceneBuilder @MainActor @preconcurrency var body: Self.Body { get }
    @MainActor @preconcurrency init()
}
extension App { @MainActor @preconcurrency public static func main() {} }
@MainActor @preconcurrency public protocol Scene {
    associatedtype Body: Scene
    @SceneBuilder @MainActor @preconcurrency var body: Self.Body { get }
}
extension Scene where Body == Never { public var body: Never { _stub() } }
@resultBuilder public struct SceneBuilder {
    public static func buildBlock<Content: Scene>(_ content: Content) -> Content { _stub() }
}
public struct WindowGroup<Content: View>: Scene {
    public typealias Body = Never
    public init(@ViewBuilder content: () -> Content) {}
    public init(_ title: String, @ViewBuilder content: () -> Content) {}
}
public enum ScenePhase: Comparable, Sendable { case background, inactive, active }

// MARK: - State

@propertyWrapper public struct State<Value> {
    public init(wrappedValue: Value) {}
    public init(initialValue: Value) {}
    public var wrappedValue: Value { get { _stub() } nonmutating set {} }
    public var projectedValue: Binding<Value> { _stub() }
}
extension State where Value: ExpressibleByNilLiteral { public init() {} }
extension State: Sendable where Value: Sendable {}

@propertyWrapper @dynamicMemberLookup public struct Binding<Value> {
    public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) {}
    public init(projectedValue: Binding<Value>) {}
    public static func constant(_ value: Value) -> Binding<Value> { _stub() }
    public var wrappedValue: Value { get { _stub() } nonmutating set {} }
    public var projectedValue: Binding<Value> { _stub() }
    public subscript<Subject>(dynamicMember keyPath: WritableKeyPath<Value, Subject>) -> Binding<Subject> { _stub() }
    public func animation(_ animation: Animation? = .default) -> Binding<Value> { _stub() }
}
extension Binding: Sendable where Value: Sendable {}
extension Binding: Identifiable where Value: Identifiable { public var id: Value.ID { _stub() } }
extension Binding: Sequence where Value: MutableCollection {
    public typealias Element = Binding<Value.Element>
    public typealias Iterator = IndexingIterator<Binding<Value>>
}
extension Binding: Collection where Value: MutableCollection {
    public typealias Index = Value.Index
    public typealias Indices = Value.Indices
    public var startIndex: Value.Index { _stub() }
    public var endIndex: Value.Index { _stub() }
    public var indices: Value.Indices { _stub() }
    public func index(after i: Value.Index) -> Value.Index { _stub() }
    public subscript(position: Value.Index) -> Binding<Value.Element> { _stub() }
}
extension Binding: BidirectionalCollection where Value: BidirectionalCollection, Value: MutableCollection {
    public func index(before i: Value.Index) -> Value.Index { _stub() }
}
extension Binding: RandomAccessCollection where Value: MutableCollection, Value: RandomAccessCollection {}

@propertyWrapper @dynamicMemberLookup public struct Bindable<Value> {
    public init(wrappedValue: Value) {}
    public init(_ wrappedValue: Value) {}
    public var wrappedValue: Value { get { _stub() } set {} }
    public var projectedValue: Bindable<Value> { _stub() }
    public subscript<Subject>(dynamicMember keyPath: ReferenceWritableKeyPath<Value, Subject>) -> Binding<Subject> where Value: AnyObject { _stub() }
}

public protocol ObservableObject: AnyObject {}
public final class ObservableObjectPublisher { public func send() {} }
extension ObservableObject { public var objectWillChange: ObservableObjectPublisher { _stub() } }
@propertyWrapper public struct Published<Value> {
    public init(wrappedValue: Value) {}
    public init(initialValue: Value) {}
    public var wrappedValue: Value { get { _stub() } set {} }
}
@MainActor @preconcurrency @propertyWrapper public struct StateObject<ObjectType: ObservableObject> {
    public nonisolated init(wrappedValue thunk: @autoclosure @escaping () -> ObjectType) {}
    public var wrappedValue: ObjectType { _stub() }
    public var projectedValue: ObservedObject<ObjectType>.Wrapper { _stub() }
}
@MainActor @preconcurrency @propertyWrapper public struct ObservedObject<ObjectType: ObservableObject> {
    @MainActor @preconcurrency @dynamicMemberLookup public struct Wrapper {
        public subscript<Subject>(dynamicMember keyPath: ReferenceWritableKeyPath<ObjectType, Subject>) -> Binding<Subject> { _stub() }
    }
    public nonisolated init(wrappedValue: ObjectType) {}
    public var wrappedValue: ObjectType { get { _stub() } set {} }
    public var projectedValue: Wrapper { _stub() }
}
@MainActor @preconcurrency @propertyWrapper public struct EnvironmentObject<ObjectType: ObservableObject> {
    public nonisolated init() {}
    public var wrappedValue: ObjectType { _stub() }
    public var projectedValue: ObservedObject<ObjectType>.Wrapper { _stub() }
}
@propertyWrapper public struct AppStorage<Value> {
    public init(wrappedValue: Value, _ key: String) {}
    public var wrappedValue: Value { get { _stub() } nonmutating set {} }
    public var projectedValue: Binding<Value> { _stub() }
}
@propertyWrapper public struct FocusState<Value: Hashable> {
    @propertyWrapper public struct Binding {
        public init(projectedValue: Binding) {}
        public var wrappedValue: Value { get { _stub() } nonmutating set {} }
        public var projectedValue: Binding { _stub() }
    }
    public init() where Value == Bool {}
    public init<T: Hashable>() where Value == T? {}
    public var wrappedValue: Value { get { _stub() } nonmutating set {} }
    public var projectedValue: Binding { _stub() }
}
@propertyWrapper public struct GestureState<Value> {
    public init(wrappedValue: Value) {}
    public var wrappedValue: Value { _stub() }
    public var projectedValue: GestureState<Value> { _stub() }
}

// MARK: - Environment

public protocol EnvironmentKey { associatedtype Value; static var defaultValue: Value { get } }
public struct EnvironmentValues {
    public init() {}
    public subscript<K: EnvironmentKey>(key: K.Type) -> K.Value { get { _stub() } set {} }
    public var colorScheme: ColorScheme { get { _stub() } set {} }
    public var dynamicTypeSize: DynamicTypeSize { get { _stub() } set {} }
    public var dismiss: DismissAction { _stub() }
    public var openURL: OpenURLAction { _stub() }
    public var isEnabled: Bool { get { _stub() } set {} }
    public var font: Font? { get { _stub() } set {} }
    public var lineLimit: Int? { get { _stub() } set {} }
    public var locale: Locale { get { _stub() } set {} }
    public var scenePhase: ScenePhase { get { _stub() } set {} }
    public var horizontalSizeClass: UserInterfaceSizeClass? { get { _stub() } set {} }
    public var verticalSizeClass: UserInterfaceSizeClass? { get { _stub() } set {} }
}
public enum UserInterfaceSizeClass: Sendable { case compact, regular }
public struct DismissAction { public func callAsFunction() {} }
public struct OpenURLAction { public func callAsFunction(_ url: URL) {} }
@propertyWrapper public struct Environment<Value> {
    public init(_ keyPath: KeyPath<EnvironmentValues, Value>) {}
    public init(_ objectType: Value.Type) where Value: AnyObject, Value: Observable {}
    public var wrappedValue: Value { _stub() }
}
public enum ColorScheme: CaseIterable, Sendable { case light, dark }
public enum DynamicTypeSize: Comparable, CaseIterable, Sendable {
    case xSmall, small, medium, large, xLarge, xxLarge, xxxLarge
    case accessibility1, accessibility2, accessibility3, accessibility4, accessibility5
}

// MARK: - Previews

public struct _PreviewTrait: Sendable {
    public static var sizeThatFitsLayout: _PreviewTrait { _stub() }
    public static var landscapeLeft: _PreviewTrait { _stub() }
    public static var landscapeRight: _PreviewTrait { _stub() }
    public static func fixedLayout(width: CGFloat, height: CGFloat) -> _PreviewTrait { _stub() }
}
@freestanding(declaration)
public macro Preview(_ name: String? = nil, traits: _PreviewTrait..., @ViewBuilder body: @escaping @MainActor () -> any View) =
    #externalMacro(module: "WinCodePreviewMacros", type: "PreviewMacro")
@MainActor @preconcurrency public protocol PreviewProvider {
    associatedtype Previews: View
    @ViewBuilder @MainActor @preconcurrency static var previews: Self.Previews { get }
}
