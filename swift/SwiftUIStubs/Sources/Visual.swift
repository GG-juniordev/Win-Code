// Visual effects, scrolling effects and iOS 26 tab features used by richly designed apps.

// MARK: - Symbols

extension _SymbolEffect {
    public static var replace: _SymbolEffect { _stub() }
    public static var appear: _SymbolEffect { _stub() }
    public static var disappear: _SymbolEffect { _stub() }
    public static var drawOn: _SymbolEffect { _stub() }
}
extension ContentTransition {
    public static func symbolEffect(_ effect: _SymbolEffect) -> ContentTransition { _stub() }
}

// MARK: - Tabs

public enum TabBarMinimizeBehavior: Sendable { case automatic, onScrollDown, onScrollUp, never }
extension View {
    public func tabBarMinimizeBehavior(_ behavior: TabBarMinimizeBehavior) -> some View { _StubView() }
    public func tabViewBottomAccessory<C: View>(@ViewBuilder content: () -> C) -> some View { _StubView() }
}

// MARK: - Gradients

public struct MeshGradient: View, ShapeStyle {
    public typealias Body = Never
    public init(width: Int, height: Int, points: [SIMD2<Float>], colors: [Color], background: Color = .clear, smoothsColors: Bool = true) {}
}
public struct EllipticalGradient: View, ShapeStyle {
    public typealias Body = Never
    public init(colors: [Color], center: UnitPoint = .center, startRadiusFraction: CGFloat = 0, endRadiusFraction: CGFloat = 0.5) {}
}

// MARK: - Scroll effects

public enum ScrollTransitionPhase: Equatable, Sendable {
    case topLeading, identity, bottomTrailing
    public var isIdentity: Bool { _stub() }
    public var value: Double { _stub() }
}
public struct ScrollTransitionConfiguration: Sendable {
    public static var animated: Self { _stub() }
    public static var interactive: Self { _stub() }
    public static func animated(_ animation: Animation = .default) -> Self { _stub() }
}
public struct EmptyVisualEffect {
    public func scaleEffect(_ s: CGFloat, anchor: UnitPoint = .center) -> EmptyVisualEffect { self }
    public func scaleEffect(x: CGFloat = 1, y: CGFloat = 1, anchor: UnitPoint = .center) -> EmptyVisualEffect { self }
    public func opacity(_ opacity: Double) -> EmptyVisualEffect { self }
    public func offset(x: CGFloat = 0, y: CGFloat = 0) -> EmptyVisualEffect { self }
    public func offset(_ offset: CGSize) -> EmptyVisualEffect { self }
    public func rotationEffect(_ angle: Angle, anchor: UnitPoint = .center) -> EmptyVisualEffect { self }
    public func rotation3DEffect(_ angle: Angle, axis: (x: CGFloat, y: CGFloat, z: CGFloat), anchor: UnitPoint = .center, anchorZ: CGFloat = 0, perspective: CGFloat = 1) -> EmptyVisualEffect { self }
    public func blur(radius: CGFloat) -> EmptyVisualEffect { self }
    public func brightness(_ amount: Double) -> EmptyVisualEffect { self }
    public func saturation(_ amount: Double) -> EmptyVisualEffect { self }
    public func hueRotation(_ angle: Angle) -> EmptyVisualEffect { self }
}
public enum CoordinateSpaceProtocolValue: Sendable { case local, global, scrollView }
extension GeometryProxy {
    public func frame(in space: CoordinateSpaceProtocolValue) -> CGRect { _stub() }
    public var safeAreaInsets: EdgeInsets { _stub() }
}
extension View {
    public func scrollTransition(_ configuration: ScrollTransitionConfiguration = .interactive, axis: Axis? = nil, transition: @escaping (EmptyVisualEffect, ScrollTransitionPhase) -> EmptyVisualEffect) -> some View { _StubView() }
    public func scrollTransition(topLeading: ScrollTransitionConfiguration, bottomTrailing: ScrollTransitionConfiguration, axis: Axis? = nil, transition: @escaping (EmptyVisualEffect, ScrollTransitionPhase) -> EmptyVisualEffect) -> some View { _StubView() }
    public func visualEffect(_ effect: @escaping (EmptyVisualEffect, GeometryProxy) -> EmptyVisualEffect) -> some View { _StubView() }
    public func contentMargins(_ edges: Edge.Set = .all, _ length: CGFloat?, for placement: ContentMarginPlacement = .automatic) -> some View { _StubView() }
    public func scrollPosition<ID: Hashable>(id: Binding<ID?>, anchor: UnitPoint? = nil) -> some View { _StubView() }
    public func containerRelativeFrame(_ axes: Axis.Set, count: Int, span: Int = 1, spacing: CGFloat, alignment: Alignment = .center) -> some View { _StubView() }
    public func backgroundExtensionEffect() -> some View { _StubView() }
    public func overlay<S: ShapeStyle>(_ style: S, ignoresSafeAreaEdges edges: Edge.Set = .all) -> some View { _StubView() }
}
public struct ContentMarginPlacement: Sendable {
    public static var automatic: Self { _stub() }
    public static var scrollContent: Self { _stub() }
    public static var scrollIndicators: Self { _stub() }
}

// MARK: - Navigation transitions

public struct NavigationTransition: Sendable {
    public static var automatic: Self { _stub() }
    public static func zoom<ID: Hashable>(sourceID: ID, in namespace: Namespace.ID) -> Self { _stub() }
}
extension View {
    public func navigationTransition(_ style: NavigationTransition) -> some View { _StubView() }
    public func matchedTransitionSource<ID: Hashable>(id: ID, in namespace: Namespace.ID) -> some View { _StubView() }
}

// MARK: - Keyframes

public protocol KeyframeTrackContent<Value> { associatedtype Value }
public struct LinearKeyframe<Value>: KeyframeTrackContent { public init(_ to: Value, duration: TimeInterval) {} }
public struct SpringKeyframe<Value>: KeyframeTrackContent { public init(_ to: Value, duration: TimeInterval? = nil, spring: Spring = .init()) {} }
public struct CubicKeyframe<Value>: KeyframeTrackContent { public init(_ to: Value, duration: TimeInterval) {} }
public struct MoveKeyframe<Value>: KeyframeTrackContent { public init(_ to: Value) {} }
public struct Spring: Sendable { public init(duration: TimeInterval = 0.5, bounce: Double = 0) {} }
@resultBuilder public enum KeyframeTrackContentBuilder<Value> {
    public static func buildBlock<C: KeyframeTrackContent>(_ c: C...) -> C where C.Value == Value { _stub() }
    public static func buildExpression<C: KeyframeTrackContent>(_ c: C) -> AnyKeyframe<Value> where C.Value == Value { _stub() }
    public static func buildBlock(_ c: AnyKeyframe<Value>...) -> AnyKeyframe<Value> { _stub() }
}
public struct AnyKeyframe<Value>: KeyframeTrackContent {}
public struct KeyframeTrack<Root, Value>: Keyframes {
    public init(_ keyPath: WritableKeyPath<Root, Value>, @KeyframeTrackContentBuilder<Value> content: () -> AnyKeyframe<Value>) {}
    public init(@KeyframeTrackContentBuilder<Value> content: () -> AnyKeyframe<Value>) where Root == Value {}
}
public protocol Keyframes {}
@resultBuilder public enum KeyframesBuilder<Value> {
    public static func buildBlock(_ k: any Keyframes...) -> any Keyframes { _stub() }
}
public struct KeyframeAnimator<Value, Content: View>: View {
    public typealias Body = Never
    public init<T: Equatable>(initialValue: Value, trigger: T, @ViewBuilder content: @escaping (Value) -> Content, @KeyframesBuilder<Value> keyframes: @escaping (Value) -> any Keyframes) {}
    public init(initialValue: Value, repeating: Bool = true, @ViewBuilder content: @escaping (Value) -> Content, @KeyframesBuilder<Value> keyframes: @escaping (Value) -> any Keyframes) {}
}
extension View {
    public func keyframeAnimator<Value>(initialValue: Value, repeating: Bool = true, @ViewBuilder content: @escaping (_StubView, Value) -> some View, @KeyframesBuilder<Value> keyframes: @escaping (Value) -> any Keyframes) -> some View { _StubView() }
    public func keyframeAnimator<Value>(initialValue: Value, trigger: some Equatable, @ViewBuilder content: @escaping (_StubView, Value) -> some View, @KeyframesBuilder<Value> keyframes: @escaping (Value) -> any Keyframes) -> some View { _StubView() }
}

// MARK: - Hierarchical styles

extension ShapeStyle {
    public var secondary: some ShapeStyle { AnyShapeStyle(self) }
    public var tertiary: some ShapeStyle { AnyShapeStyle(self) }
    public var quaternary: some ShapeStyle { AnyShapeStyle(self) }
    public var quinary: some ShapeStyle { AnyShapeStyle(self) }
}
