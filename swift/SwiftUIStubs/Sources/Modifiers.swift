// MARK: - Styles

public enum _ButtonStyle: Sendable { case automatic, plain, bordered, borderedProminent, borderless, glass, glassProminent }
public enum _ListStyle: Sendable { case automatic, plain, inset, grouped, insetGrouped, sidebar }
public enum _PickerStyle: Sendable { case automatic, segmented, menu, wheel, inline, navigationLink }
public enum _TextFieldStyle: Sendable { case automatic, plain, roundedBorder }
public enum _ToggleStyle: Sendable { case automatic, `switch`, button }
public enum _ProgressStyle: Sendable { case automatic, linear, circular }
public enum _TabStyle: Sendable { case automatic, page }
public enum _LabelStyle: Sendable { case automatic, iconOnly, titleOnly, titleAndIcon }
public enum ControlSize: Sendable { case mini, small, regular, large, extraLarge }
public enum ButtonBorderShape: Sendable { case automatic, capsule, roundedRectangle, circle }
public enum _TitleDisplayMode: Sendable { case automatic, inline, large }
public enum UIKeyboardType: Sendable { case `default`, numberPad, decimalPad, emailAddress, URL, phonePad }
public enum TextInputAutocapitalization: Sendable { case never, words, sentences, characters }
public enum SubmitLabel: Sendable { case done, go, send, join, search, next, `return`, `continue` }
public struct PresentationDetent: Hashable, Sendable {
    public static var medium: Self { _stub() }
    public static var large: Self { _stub() }
    public static func height(_ height: CGFloat) -> Self { _stub() }
    public static func fraction(_ fraction: CGFloat) -> Self { _stub() }
}
public struct AccessibilityTraits: OptionSet, Sendable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static var isButton: Self { _stub() }
    public static var isHeader: Self { _stub() }
    public static var isSelected: Self { _stub() }
    public static var isImage: Self { _stub() }
}
@MainActor @preconcurrency public protocol ButtonStyle {
    associatedtype Body: View
    typealias Configuration = ButtonStyleConfiguration
    @ViewBuilder @MainActor @preconcurrency func makeBody(configuration: Configuration) -> Body
}
public struct ButtonStyleConfiguration {
    public struct Label: View { public typealias Body = Never }
    public var label: Label { _stub() }
    public var isPressed: Bool { _stub() }
}

// MARK: - Layout

extension View {
    public func modifier<M: ViewModifier>(_ modifier: M) -> some View { _StubView() }
    public func padding(_ insets: EdgeInsets) -> some View { _StubView() }
    public func padding(_ edges: Edge.Set = .all, _ length: CGFloat? = nil) -> some View { _StubView() }
    public func padding(_ length: CGFloat) -> some View { _StubView() }
    public func frame(width: CGFloat? = nil, height: CGFloat? = nil, alignment: Alignment = .center) -> some View { _StubView() }
    public func frame(minWidth: CGFloat? = nil, idealWidth: CGFloat? = nil, maxWidth: CGFloat? = nil, minHeight: CGFloat? = nil, idealHeight: CGFloat? = nil, maxHeight: CGFloat? = nil, alignment: Alignment = .center) -> some View { _StubView() }
    public func fixedSize() -> some View { _StubView() }
    public func fixedSize(horizontal: Bool, vertical: Bool) -> some View { _StubView() }
    public func layoutPriority(_ value: Double) -> some View { _StubView() }
    public func offset(x: CGFloat = 0, y: CGFloat = 0) -> some View { _StubView() }
    public func offset(_ offset: CGSize) -> some View { _StubView() }
    public func position(x: CGFloat = 0, y: CGFloat = 0) -> some View { _StubView() }
    public func aspectRatio(_ ratio: CGFloat? = nil, contentMode: ContentMode) -> some View { _StubView() }
    public func scaledToFit() -> some View { _StubView() }
    public func scaledToFill() -> some View { _StubView() }
    public func zIndex(_ value: Double) -> some View { _StubView() }
    public func ignoresSafeArea(edges: Edge.Set = .all) -> some View { _StubView() }
    public func safeAreaInset<V: View>(edge: Edge, @ViewBuilder content: () -> V) -> some View { _StubView() }
}

// MARK: - Appearance

extension View {
    public func background<S: ShapeStyle>(_ style: S) -> some View { _StubView() }
    public func background<S: ShapeStyle, T: Shape>(_ style: S, in shape: T) -> some View { _StubView() }
    public func background<V: View>(alignment: Alignment = .center, @ViewBuilder content: () -> V) -> some View { _StubView() }
    @_disfavoredOverload
    public func background<V: View>(_ background: V, alignment: Alignment = .center) -> some View { _StubView() }
    public func overlay<V: View>(alignment: Alignment = .center, @ViewBuilder content: () -> V) -> some View { _StubView() }
    public func overlay<V: View>(_ overlay: V, alignment: Alignment = .center) -> some View { _StubView() }
    public func foregroundStyle<S: ShapeStyle>(_ style: S) -> some View { _StubView() }
    public func foregroundColor(_ color: Color?) -> some View { _StubView() }
    public func tint(_ color: Color?) -> some View { _StubView() }
    public func accentColor(_ color: Color?) -> some View { _StubView() }
    public func opacity(_ opacity: Double) -> some View { _StubView() }
    public func cornerRadius(_ radius: CGFloat) -> some View { _StubView() }
    public func clipShape<S: Shape>(_ shape: S) -> some View { _StubView() }
    public func clipped() -> some View { _StubView() }
    public func contentShape<S: Shape>(_ shape: S) -> some View { _StubView() }
    public func border<S: ShapeStyle>(_ style: S, width: CGFloat = 1) -> some View { _StubView() }
    public func shadow(color: Color = .black, radius: CGFloat, x: CGFloat = 0, y: CGFloat = 0) -> some View { _StubView() }
    public func blur(radius: CGFloat) -> some View { _StubView() }
    public func grayscale(_ amount: Double) -> some View { _StubView() }
    public func brightness(_ amount: Double) -> some View { _StubView() }
    public func saturation(_ amount: Double) -> some View { _StubView() }
    public func rotationEffect(_ angle: Angle, anchor: UnitPoint = .center) -> some View { _StubView() }
    public func rotation3DEffect(_ angle: Angle, axis: (x: CGFloat, y: CGFloat, z: CGFloat)) -> some View { _StubView() }
    public func scaleEffect(_ scale: CGFloat, anchor: UnitPoint = .center) -> some View { _StubView() }
    public func hidden() -> some View { _StubView() }
    public func preferredColorScheme(_ scheme: ColorScheme?) -> some View { _StubView() }
    public func animation<V: Equatable>(_ animation: Animation?, value: V) -> some View { _StubView() }
    public func transition(_ transition: AnyTransition) -> some View { _StubView() }
}

// MARK: - Liquid Glass (iOS 26)

public struct Glass: Equatable, Sendable {
    public static var regular: Glass { _stub() }
    public static var clear: Glass { _stub() }
    public static var identity: Glass { _stub() }
    public func tint(_ color: Color?) -> Glass { _stub() }
    public func interactive(_ isEnabled: Bool = true) -> Glass { _stub() }
}
public struct GlassEffectTransition: Sendable {
    public static var identity: GlassEffectTransition { _stub() }
    public static var matchedGeometry: GlassEffectTransition { _stub() }
    public static var materialize: GlassEffectTransition { _stub() }
}
public struct GlassEffectContainer<Content: View>: View {
    public typealias Body = Never
    public init(spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
@propertyWrapper public struct Namespace {
    public struct ID: Hashable, Sendable {}
    public init() {}
    public var wrappedValue: ID { _stub() }
}
extension View {
    /// Places Liquid Glass behind the view, shaped as a capsule unless you pass another shape. Requires iOS 26.
    public func glassEffect<S: Shape>(_ glass: Glass = .regular, in shape: S = Capsule()) -> some View { _StubView() }
    public func glassEffectID<ID: Hashable & Sendable>(_ id: ID?, in namespace: Namespace.ID) -> some View { _StubView() }
    public func glassEffectUnion<ID: Hashable & Sendable>(id: ID?, namespace: Namespace.ID) -> some View { _StubView() }
    public func glassEffectTransition(_ transition: GlassEffectTransition) -> some View { _StubView() }
}

// MARK: - Text

extension View {
    public func font(_ font: Font?) -> some View { _StubView() }
    public func fontWeight(_ weight: Font.Weight?) -> some View { _StubView() }
    public func fontDesign(_ design: Font.Design?) -> some View { _StubView() }
    public func bold(_ active: Bool = true) -> some View { _StubView() }
    public func italic(_ active: Bool = true) -> some View { _StubView() }
    public func underline(_ active: Bool = true, color: Color? = nil) -> some View { _StubView() }
    public func strikethrough(_ active: Bool = true, color: Color? = nil) -> some View { _StubView() }
    public func monospaced(_ active: Bool = true) -> some View { _StubView() }
    public func monospacedDigit() -> some View { _StubView() }
    public func kerning(_ kerning: CGFloat) -> some View { _StubView() }
    public func lineLimit(_ limit: Int?) -> some View { _StubView() }
    public func lineSpacing(_ spacing: CGFloat) -> some View { _StubView() }
    public func multilineTextAlignment(_ alignment: TextAlignment) -> some View { _StubView() }
    public func truncationMode(_ mode: Text.TruncationMode) -> some View { _StubView() }
    public func minimumScaleFactor(_ factor: CGFloat) -> some View { _StubView() }
    public func imageScale(_ scale: Image.Scale) -> some View { _StubView() }
}

// MARK: - Interaction

extension View {
    public func disabled(_ disabled: Bool) -> some View { _StubView() }
    public func id<ID: Hashable>(_ id: ID) -> some View { _StubView() }
    public func tag<V: Hashable>(_ tag: V) -> some View { _StubView() }
    public func onTapGesture(count: Int = 1, perform action: @escaping () -> Void) -> some View { _StubView() }
    public func onLongPressGesture(minimumDuration: Double = 0.5, perform action: @escaping () -> Void) -> some View { _StubView() }
    public func gesture<G: Gesture>(_ gesture: G) -> some View { _StubView() }
    public func onAppear(perform action: (() -> Void)? = nil) -> some View { _StubView() }
    public func onDisappear(perform action: (() -> Void)? = nil) -> some View { _StubView() }
    public func task(_ action: @escaping @Sendable @MainActor () async -> Void) -> some View { _StubView() }
    public func onChange<V: Equatable>(of value: V, initial: Bool = false, _ action: @escaping () -> Void) -> some View { _StubView() }
    public func onChange<V: Equatable>(of value: V, initial: Bool = false, _ action: @escaping (V, V) -> Void) -> some View { _StubView() }
    public func onSubmit(_ action: @escaping () -> Void) -> some View { _StubView() }
    public func refreshable(action: @escaping @Sendable () async -> Void) -> some View { _StubView() }
    public func focused(_ condition: FocusState<Bool>.Binding) -> some View { _StubView() }
    public func focused<V: Hashable>(_ binding: FocusState<V>.Binding, equals value: V) -> some View { _StubView() }
    public func swipeActions<T: View>(@ViewBuilder content: () -> T) -> some View { _StubView() }
    public func contextMenu<M: View>(@ViewBuilder menuItems: () -> M) -> some View { _StubView() }
    public func searchable(text: Binding<String>, prompt: some _Title = "Search") -> some View { _StubView() }
    public func environment<V>(_ keyPath: WritableKeyPath<EnvironmentValues, V>, _ value: V) -> some View { _StubView() }
    public func environment<T: AnyObject & Observable>(_ object: T?) -> some View { _StubView() }
    public func environmentObject<T: ObservableObject>(_ object: T) -> some View { _StubView() }
}

// MARK: - Navigation and presentation

extension View {
    public func navigationTitle(_ title: some _Title) -> some View { _StubView() }
    public func navigationBarTitleDisplayMode(_ mode: _TitleDisplayMode) -> some View { _StubView() }
    public func navigationBarHidden(_ hidden: Bool) -> some View { _StubView() }
    public func navigationBarBackButtonHidden(_ hidden: Bool = true) -> some View { _StubView() }
    public func navigationDestination<D: Hashable, C: View>(for data: D.Type, @ViewBuilder destination: @escaping (D) -> C) -> some View { _StubView() }
    public func toolbar<C: View>(@ViewBuilder content: () -> C) -> some View { _StubView() }
    public func tabItem<V: View>(@ViewBuilder _ label: () -> V) -> some View { _StubView() }
    public func badge(_ count: Int) -> some View { _StubView() }
    public func sheet<C: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping () -> C) -> some View { _StubView() }
    public func sheet<I: Identifiable, C: View>(item: Binding<I?>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping (I) -> C) -> some View { _StubView() }
    public func fullScreenCover<C: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping () -> C) -> some View { _StubView() }
    public func alert<A: View>(_ title: some _Title, isPresented: Binding<Bool>, @ViewBuilder actions: () -> A) -> some View { _StubView() }
    public func alert<A: View, M: View>(_ title: some _Title, isPresented: Binding<Bool>, @ViewBuilder actions: () -> A, @ViewBuilder message: () -> M) -> some View { _StubView() }
    public func confirmationDialog<A: View>(_ title: some _Title, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic, @ViewBuilder actions: () -> A) -> some View { _StubView() }
    public func presentationDetents(_ detents: Set<PresentationDetent>) -> some View { _StubView() }
    public func presentationDragIndicator(_ visibility: Visibility) -> some View { _StubView() }
}

// MARK: - Control styling and accessibility

extension View {
    public func buttonStyle(_ style: _ButtonStyle) -> some View { _StubView() }
    public func buttonStyle<S: ButtonStyle>(_ style: S) -> some View { _StubView() }
    public func labelStyle(_ style: _LabelStyle) -> some View { _StubView() }
    public func buttonBorderShape(_ shape: ButtonBorderShape) -> some View { _StubView() }
    public func controlSize(_ size: ControlSize) -> some View { _StubView() }
    public func listStyle(_ style: _ListStyle) -> some View { _StubView() }
    public func pickerStyle(_ style: _PickerStyle) -> some View { _StubView() }
    public func textFieldStyle(_ style: _TextFieldStyle) -> some View { _StubView() }
    public func toggleStyle(_ style: _ToggleStyle) -> some View { _StubView() }
    public func progressViewStyle(_ style: _ProgressStyle) -> some View { _StubView() }
    public func tabViewStyle(_ style: _TabStyle) -> some View { _StubView() }
    public func labelsHidden() -> some View { _StubView() }
    public func listRowBackground<V: View>(_ view: V?) -> some View { _StubView() }
    public func listRowSeparator(_ visibility: Visibility) -> some View { _StubView() }
    public func listRowInsets(_ insets: EdgeInsets?) -> some View { _StubView() }
    public func scrollContentBackground(_ visibility: Visibility) -> some View { _StubView() }
    public func scrollIndicators(_ visibility: Visibility) -> some View { _StubView() }
    public func keyboardType(_ type: UIKeyboardType) -> some View { _StubView() }
    public func textInputAutocapitalization(_ value: TextInputAutocapitalization?) -> some View { _StubView() }
    public func autocorrectionDisabled(_ disable: Bool = true) -> some View { _StubView() }
    public func submitLabel(_ label: SubmitLabel) -> some View { _StubView() }
    public func accessibilityLabel(_ label: some _Title) -> some View { _StubView() }
    public func accessibilityHint(_ hint: some _Title) -> some View { _StubView() }
    public func accessibilityValue(_ value: some _Title) -> some View { _StubView() }
    public func accessibilityLabel(_ label: Text) -> some View { _StubView() }
    public func accessibilityValue(_ value: Text) -> some View { _StubView() }
    public func accessibilityHint(_ hint: Text) -> some View { _StubView() }
    public func accessibilityHidden(_ hidden: Bool) -> some View { _StubView() }
    public func accessibilityAddTraits(_ traits: AccessibilityTraits) -> some View { _StubView() }
    public func accessibilityIdentifier(_ identifier: String) -> some View { _StubView() }
}
