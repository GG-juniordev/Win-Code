// Less central SwiftUI API that everyday apps still use. Previews draw what they can and
// report the rest, which is better than a false compile error.

// MARK: - Values

public struct ContentTransition: Equatable, Sendable {
    public static var identity: ContentTransition { _stub() }
    public static var opacity: ContentTransition { _stub() }
    public static var interpolate: ContentTransition { _stub() }
    public static func numericText(countsDown: Bool = false) -> ContentTransition { _stub() }
    public static func numericText(value: Double) -> ContentTransition { _stub() }
}
public enum AccessibilityChildBehavior: Sendable { case ignore, contain, combine }
public enum SymbolRenderingMode: Sendable { case monochrome, multicolor, hierarchical, palette }
public struct SymbolVariants: Hashable, Sendable {
    public static var none: SymbolVariants { _stub() }
    public static var fill: SymbolVariants { _stub() }
    public static var circle: SymbolVariants { _stub() }
    public static var slash: SymbolVariants { _stub() }
}
public struct _SymbolEffect: Sendable {
    public static var bounce: _SymbolEffect { _stub() }
    public static var pulse: _SymbolEffect { _stub() }
    public static var variableColor: _SymbolEffect { _stub() }
    public static var scale: _SymbolEffect { _stub() }
    public static var wiggle: _SymbolEffect { _stub() }
    public static var rotate: _SymbolEffect { _stub() }
    public static var breathe: _SymbolEffect { _stub() }
}
public struct SensoryFeedback: Equatable, Sendable {
    public static var success: SensoryFeedback { _stub() }
    public static var warning: SensoryFeedback { _stub() }
    public static var error: SensoryFeedback { _stub() }
    public static var selection: SensoryFeedback { _stub() }
    public static var impact: SensoryFeedback { _stub() }
    public static var increase: SensoryFeedback { _stub() }
    public static var decrease: SensoryFeedback { _stub() }
}
public enum BlendMode: Sendable { case normal, multiply, screen, overlay, darken, lighten, colorDodge, colorBurn, softLight, hardLight, difference, exclusion, hue, saturation, color, luminosity, plusLighter, plusDarker, destinationOut }
public enum _RedactionReasons: Sendable { case placeholder, privacy, invalidated }
public enum _ScrollTargetBehavior: Sendable { case paging, viewAligned }
public enum _ToolbarPlacement: Sendable { case automatic, navigationBar, tabBar, bottomBar }
public enum SearchFieldPlacement: Sendable {
    case automatic, toolbar, sidebar, navigationBarDrawer
    public enum DrawerMode: Sendable { case automatic, always }
    public static func navigationBarDrawer(displayMode: DrawerMode) -> SearchFieldPlacement { _stub() }
}
public enum UITextContentType: Sendable { case name, emailAddress, username, password, newPassword, oneTimeCode, telephoneNumber }
public enum _TextSelectability: Sendable { case enabled, disabled }
public enum HorizontalEdge: Sendable { case leading, trailing }
public struct KeyEquivalent: ExpressibleByExtendedGraphemeClusterLiteral, Sendable {
    public init(extendedGraphemeClusterLiteral: Character) {}
    public static var `return`: KeyEquivalent { _stub() }
    public static var escape: KeyEquivalent { _stub() }
}
public enum KeyboardShortcut: Sendable { case defaultAction, cancelAction }

// MARK: - Views

extension ScrollView { public init(_ axes: Axis.Set = .vertical, @ViewBuilder content: () -> Content) { self.init(axes, showsIndicators: true, content: content) } }
public struct ScrollViewProxy { public func scrollTo<ID: Hashable>(_ id: ID, anchor: UnitPoint? = nil) {} }
public struct ScrollViewReader<Content: View>: View { public typealias Body = Never; public init(@ViewBuilder content: @escaping (ScrollViewProxy) -> Content) {} }
public struct LazyHGrid<Content: View>: View {
    public typealias Body = Never
    public init(rows: [GridItem], alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct ViewThatFits<Content: View>: View { public typealias Body = Never; public init(in axes: Axis.Set = [.horizontal, .vertical], @ViewBuilder content: () -> Content) {} }
public struct ControlGroup<Content: View>: View { public typealias Body = Never; public init(@ViewBuilder content: () -> Content) {} }
public struct Gauge<Label: View>: View {
    public typealias Body = Never
    public init<V: BinaryFloatingPoint>(value: V, in bounds: ClosedRange<V> = 0...1, @ViewBuilder label: () -> Label) {}
    public init<V: BinaryFloatingPoint, C: View>(value: V, in bounds: ClosedRange<V> = 0...1, @ViewBuilder label: () -> Label, @ViewBuilder currentValueLabel: () -> C) {}
}
public struct ShareLink: View {
    public typealias Body = Never
    public init(item: URL) {}
    public init(item: String) {}
    public init(_ title: some _Title, item: URL) {}
    public init(_ title: some _Title, item: String) {}
    public init<L: View>(item: URL, subject: Text? = nil, message: Text? = nil, @ViewBuilder label: () -> L) {}
    public init<L: View>(item: String, subject: Text? = nil, message: Text? = nil, @ViewBuilder label: () -> L) {}
}
extension ContentUnavailableView {
    public static var search: ContentUnavailableView { _stub() }
    public static func search(text: String) -> ContentUnavailableView { _stub() }
    public init<L: View, D: View, A: View>(@ViewBuilder label: () -> L, @ViewBuilder description: () -> D = { EmptyView() }, @ViewBuilder actions: () -> A = { EmptyView() }) {}
}
extension ProgressView {
    public init<V: BinaryFloatingPoint, L: View>(value: V?, total: V = 1.0, @ViewBuilder label: () -> L) {}
    public init<V: BinaryFloatingPoint, L: View, C: View>(value: V?, total: V = 1.0, @ViewBuilder label: () -> L, @ViewBuilder currentValueLabel: () -> C) {}
    public init<L: View>(@ViewBuilder label: () -> L) {}
}
extension Slider {
    public init<V: BinaryFloatingPoint, L: View>(value: Binding<V>, in bounds: ClosedRange<V> = 0...1, @ViewBuilder label: () -> L, onEditingChanged: @escaping (Bool) -> Void = { _ in }) where V.Stride: BinaryFloatingPoint {}
    public init<V: BinaryFloatingPoint, L: View, M: View, N: View>(value: Binding<V>, in bounds: ClosedRange<V> = 0...1, @ViewBuilder label: () -> L, @ViewBuilder minimumValueLabel: () -> M, @ViewBuilder maximumValueLabel: () -> N, onEditingChanged: @escaping (Bool) -> Void = { _ in }) where V.Stride: BinaryFloatingPoint {}
    public init<V: BinaryFloatingPoint, L: View, M: View, N: View>(value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride, @ViewBuilder label: () -> L, @ViewBuilder minimumValueLabel: () -> M, @ViewBuilder maximumValueLabel: () -> N, onEditingChanged: @escaping (Bool) -> Void = { _ in }) where V.Stride: BinaryFloatingPoint {}
    public init<V: BinaryFloatingPoint, L: View>(value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride, @ViewBuilder label: () -> L) where V.Stride: BinaryFloatingPoint {}
    public init<V: BinaryFloatingPoint>(value: Binding<V>, in bounds: ClosedRange<V> = 0...1, onEditingChanged: @escaping (Bool) -> Void) where V.Stride: BinaryFloatingPoint {}
}
extension Color: CustomStringConvertible { public var description: String { _stub() } }
extension Color {
    public func mix(with rhs: Color, by fraction: Double) -> Color { _stub() }
}
extension UIColor {
    public static var tertiarySystemGroupedBackground: UIColor { _stub() }
    public static var systemFill: UIColor { _stub() }
    public static var secondarySystemFill: UIColor { _stub() }
    public static var tertiarySystemFill: UIColor { _stub() }
    public static var quaternarySystemFill: UIColor { _stub() }
    public static var tertiaryLabel: UIColor { _stub() }
    public static var systemBlue: UIColor { _stub() }
    public static var systemRed: UIColor { _stub() }
    public static var systemGreen: UIColor { _stub() }
    public static var systemOrange: UIColor { _stub() }
}
extension Angle { public static prefix func - (a: Angle) -> Angle { _stub() } }
extension Animation {
    public static func bouncy(duration: Double = 0.5, extraBounce: Double = 0) -> Animation { _stub() }
    public static func smooth(duration: Double = 0.5, extraBounce: Double = 0) -> Animation { _stub() }
    public static func snappy(duration: Double = 0.5, extraBounce: Double = 0) -> Animation { _stub() }
    public static func interactiveSpring(response: Double = 0.15, dampingFraction: Double = 0.86, blendDuration: Double = 0.25) -> Animation { _stub() }
}
extension AnyTransition {
    public static var identity: AnyTransition { _stub() }
    public static func scale(scale: CGFloat, anchor: UnitPoint = .center) -> AnyTransition { _stub() }
    public static func push(from edge: Edge) -> AnyTransition { _stub() }
    public static func asymmetric(insertion: AnyTransition, removal: AnyTransition) -> AnyTransition { _stub() }
    public func animation(_ animation: Animation?) -> AnyTransition { _stub() }
}
public struct UnevenRoundedRectangle: InsettableShape {
    public typealias Body = Never
    public init(topLeadingRadius: CGFloat = 0, bottomLeadingRadius: CGFloat = 0, bottomTrailingRadius: CGFloat = 0, topTrailingRadius: CGFloat = 0, style: RoundedCornerStyle = .continuous) {}
    public nonisolated func path(in rect: CGRect) -> Path { _stub() }
}

// MARK: - Appearance

extension View {
    public func contentTransition(_ transition: ContentTransition) -> some View { _StubView() }
    public func symbolRenderingMode(_ mode: SymbolRenderingMode?) -> some View { _StubView() }
    public func symbolVariant(_ variant: SymbolVariants) -> some View { _StubView() }
    public func symbolEffect(_ effect: _SymbolEffect, isActive: Bool = true) -> some View { _StubView() }
    public func symbolEffect<V: Equatable>(_ effect: _SymbolEffect, value: V) -> some View { _StubView() }
    public func foregroundStyle<A: ShapeStyle, B: ShapeStyle>(_ primary: A, _ secondary: B) -> some View { _StubView() }
    public func mask<M: View>(alignment: Alignment = .center, @ViewBuilder _ mask: () -> M) -> some View { _StubView() }
    public func mask<M: View>(_ mask: M) -> some View { _StubView() }
    public func blendMode(_ mode: BlendMode) -> some View { _StubView() }
    public func compositingGroup() -> some View { _StubView() }
    public func drawingGroup() -> some View { _StubView() }
    public func geometryGroup() -> some View { _StubView() }
    public func colorInvert() -> some View { _StubView() }
    public func contrast(_ amount: Double) -> some View { _StubView() }
    public func hueRotation(_ angle: Angle) -> some View { _StubView() }
    public func scaleEffect(x: CGFloat = 1, y: CGFloat = 1, anchor: UnitPoint = .center) -> some View { _StubView() }
    public func redacted(reason: _RedactionReasons) -> some View { _StubView() }
    public func backgroundStyle<S: ShapeStyle>(_ style: S) -> some View { _StubView() }
    public func overlay<S: ShapeStyle>(_ style: S, in shape: some Shape) -> some View { _StubView() }
    public func containerBackground<S: ShapeStyle>(_ style: S, for placement: _ContainerBackground) -> some View { _StubView() }
    public func matchedGeometryEffect<ID: Hashable>(id: ID, in namespace: Namespace.ID, isSource: Bool = true) -> some View { _StubView() }
    public func animation(_ animation: Animation?) -> some View { _StubView() }
    public func tracking(_ tracking: CGFloat) -> some View { _StubView() }
    public func baselineOffset(_ offset: CGFloat) -> some View { _StubView() }
    public func textCase(_ textCase: Text.Case?) -> some View { _StubView() }
    public func textSelection(_ selectability: _TextSelectability) -> some View { _StubView() }
    public func lineLimit(_ limit: Int, reservesSpace: Bool) -> some View { _StubView() }
    public func lineLimit(_ limit: ClosedRange<Int>) -> some View { _StubView() }
    public func lineLimit(_ limit: PartialRangeFrom<Int>) -> some View { _StubView() }
    public func dynamicTypeSize(_ size: DynamicTypeSize) -> some View { _StubView() }
    public func dynamicTypeSize(_ range: PartialRangeThrough<DynamicTypeSize>) -> some View { _StubView() }
}
public enum _ContainerBackground: Sendable { case navigation, tabView, widget }
extension Text {
    public enum Case: Sendable { case uppercase, lowercase }
    public func tracking(_ tracking: CGFloat) -> Text { _stub() }
    public func monospacedDigit() -> Text { _stub() }
    public func baselineOffset(_ offset: CGFloat) -> Text { _stub() }
}

// MARK: - Layout and scrolling

extension View {
    public func safeAreaPadding(_ length: CGFloat) -> some View { _StubView() }
    public func safeAreaPadding(_ edges: Edge.Set = .all, _ length: CGFloat? = nil) -> some View { _StubView() }
    public func safeAreaInset<V: View>(edge: VerticalEdge, alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> V) -> some View { _StubView() }
    public func containerRelativeFrame(_ axes: Axis.Set, alignment: Alignment = .center) -> some View { _StubView() }
    public func containerRelativeFrame(_ axes: Axis.Set, count: Int, span: Int = 1, spacing: CGFloat) -> some View { _StubView() }
    public func gridCellColumns(_ count: Int) -> some View { _StubView() }
    public func scrollTargetBehavior(_ behavior: _ScrollTargetBehavior) -> some View { _StubView() }
    public func scrollTargetLayout(isEnabled: Bool = true) -> some View { _StubView() }
    public func scrollPosition<ID: Hashable>(id: Binding<ID?>) -> some View { _StubView() }
    public func scrollDisabled(_ disabled: Bool) -> some View { _StubView() }
    public func scrollClipDisabled(_ disabled: Bool = true) -> some View { _StubView() }
    public func scrollDismissesKeyboard(_ mode: _DismissMode) -> some View { _StubView() }
    public func defaultScrollAnchor(_ anchor: UnitPoint?) -> some View { _StubView() }
}
public enum VerticalEdge: Sendable { case top, bottom }
public enum _DismissMode: Sendable { case automatic, immediately, interactively, never }

// MARK: - Interaction

extension View {
    public func onReceive<P: Publisher>(_ publisher: P, perform action: @escaping (P.Output) -> Void) -> some View where P.Failure == Never { _StubView() }
    public func task<T: Equatable>(id value: T, _ action: @escaping @Sendable @MainActor () async -> Void) -> some View { _StubView() }
    public func onHover(perform action: @escaping (Bool) -> Void) -> some View { _StubView() }
    public func onOpenURL(perform action: @escaping (URL) -> Void) -> some View { _StubView() }
    public func simultaneousGesture<G: Gesture>(_ gesture: G) -> some View { _StubView() }
    public func highPriorityGesture<G: Gesture>(_ gesture: G) -> some View { _StubView() }
    public func allowsHitTesting(_ enabled: Bool) -> some View { _StubView() }
    public func sensoryFeedback<T: Equatable>(_ feedback: SensoryFeedback, trigger: T) -> some View { _StubView() }
    public func swipeActions<T: View>(edge: HorizontalEdge, allowsFullSwipe: Bool = true, @ViewBuilder content: () -> T) -> some View { _StubView() }
    public func keyboardShortcut(_ shortcut: KeyboardShortcut) -> some View { _StubView() }
    public func keyboardShortcut(_ key: KeyEquivalent) -> some View { _StubView() }
    public func textContentType(_ type: UITextContentType?) -> some View { _StubView() }
    public func searchable(text: Binding<String>, placement: SearchFieldPlacement, prompt: some _Title = "Search") -> some View { _StubView() }
    public func searchable(text: Binding<String>, isPresented: Binding<Bool>, prompt: some _Title = "Search") -> some View { _StubView() }
    public func help(_ text: some _Title) -> some View { _StubView() }
    public func statusBarHidden(_ hidden: Bool = true) -> some View { _StubView() }
    public func accessibilityElement(children: AccessibilityChildBehavior = .ignore) -> some View { _StubView() }
    public func accessibilitySortPriority(_ priority: Double) -> some View { _StubView() }
    public func accessibilityRemoveTraits(_ traits: AccessibilityTraits) -> some View { _StubView() }
    public func accessibilityAction(_ handler: @escaping () -> Void) -> some View { _StubView() }
}

// MARK: - Navigation and presentation

extension View {
    public func navigationTitle(_ title: Text) -> some View { _StubView() }
    public func navigationDestination<V: View>(isPresented: Binding<Bool>, @ViewBuilder destination: () -> V) -> some View { _StubView() }
    public func toolbarBackground(_ visibility: Visibility, for bars: _ToolbarPlacement...) -> some View { _StubView() }
    public func toolbarBackground<S: ShapeStyle>(_ style: S, for bars: _ToolbarPlacement...) -> some View { _StubView() }
    public func toolbarColorScheme(_ scheme: ColorScheme?, for bars: _ToolbarPlacement...) -> some View { _StubView() }
    public func toolbar(_ visibility: Visibility, for bars: _ToolbarPlacement...) -> some View { _StubView() }
    public func badge(_ label: String?) -> some View { _StubView() }
    public func popover<C: View>(isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> C) -> some View { _StubView() }
    public func presentationBackground<S: ShapeStyle>(_ style: S) -> some View { _StubView() }
    public func presentationCornerRadius(_ radius: CGFloat?) -> some View { _StubView() }
    public func interactiveDismissDisabled(_ disabled: Bool = true) -> some View { _StubView() }
    public func fullScreenCover<I: Identifiable, C: View>(item: Binding<I?>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping (I) -> C) -> some View { _StubView() }
    public func alert<T, A: View>(_ title: some _Title, isPresented: Binding<Bool>, presenting data: T?, @ViewBuilder actions: (T) -> A) -> some View { _StubView() }
    public func alert<T, A: View, M: View>(_ title: some _Title, isPresented: Binding<Bool>, presenting data: T?, @ViewBuilder actions: (T) -> A, @ViewBuilder message: (T) -> M) -> some View { _StubView() }
    public func confirmationDialog<A: View, M: View>(_ title: some _Title, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic, @ViewBuilder actions: () -> A, @ViewBuilder message: () -> M) -> some View { _StubView() }
    public func listSectionSpacing(_ spacing: CGFloat) -> some View { _StubView() }
    public func listRowSeparatorTint(_ color: Color?) -> some View { _StubView() }
    public func listSectionSeparator(_ visibility: Visibility) -> some View { _StubView() }
}
public enum LayoutDirection: CaseIterable, Sendable { case leftToRight, rightToLeft }
extension EnvironmentValues {
    public var layoutDirection: LayoutDirection { get { _stub() } set {} }
    public var accessibilityReduceMotion: Bool { _stub() }
    public var accessibilityReduceTransparency: Bool { _stub() }
    public var displayScale: CGFloat { get { _stub() } set {} }
    public var isPresented: Bool { _stub() }
    public var isSearching: Bool { _stub() }
}

/// Lets a preview declare its own state.
@attached(peer) public macro Previewable() = #externalMacro(module: "WinCodePreviewMacros", type: "PreviewableMacro")
