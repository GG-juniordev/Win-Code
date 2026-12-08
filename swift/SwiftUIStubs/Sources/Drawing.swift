// Canvas, timelines, phase animation, preferences and custom toggle styles.

// MARK: - Canvas

public struct FillStyle: Equatable, Sendable { public init(eoFill: Bool = false, antialiased: Bool = true) {} }
public struct GraphicsContext {
    public struct Shading: Sendable {
        public static var foreground: Shading { _stub() }
        public static func color(_ color: Color) -> Shading { _stub() }
        public static func color(red: Double, green: Double, blue: Double, opacity: Double = 1) -> Shading { _stub() }
        public static func color(white: Double, opacity: Double = 1) -> Shading { _stub() }
        public static func style<S: ShapeStyle>(_ style: S) -> Shading { _stub() }
        public static func linearGradient(_ gradient: Gradient, startPoint: CGPoint, endPoint: CGPoint) -> Shading { _stub() }
        public static func radialGradient(_ gradient: Gradient, center: CGPoint, startRadius: CGFloat, endRadius: CGFloat) -> Shading { _stub() }
    }
    public struct Filter: Sendable {
        public static func blur(radius: CGFloat) -> Filter { _stub() }
        public static func shadow(color: Color = .black, radius: CGFloat, x: CGFloat = 0, y: CGFloat = 0) -> Filter { _stub() }
    }
    public struct ResolvedText { public var shading: Shading { get { _stub() } set {} }; public func measure(in size: CGSize) -> CGSize { _stub() } }
    public struct ResolvedImage { public var size: CGSize { _stub() }; public var shading: Shading? { get { _stub() } set {} } }
    public var opacity: Double { get { _stub() } set {} }
    public var blendMode: BlendMode { get { _stub() } set {} }
    public func fill(_ path: Path, with shading: Shading, style: FillStyle = FillStyle()) {}
    public func stroke(_ path: Path, with shading: Shading, lineWidth: CGFloat = 1) {}
    public func stroke(_ path: Path, with shading: Shading, style: StrokeStyle) {}
    public func draw(_ text: Text, at point: CGPoint, anchor: UnitPoint = .center) {}
    public func draw(_ text: Text, in rect: CGRect) {}
    public func draw(_ text: ResolvedText, at point: CGPoint, anchor: UnitPoint = .center) {}
    public func draw(_ text: ResolvedText, in rect: CGRect) {}
    public func draw(_ image: Image, at point: CGPoint, anchor: UnitPoint = .center) {}
    public func draw(_ image: Image, in rect: CGRect, style: FillStyle = FillStyle()) {}
    public func draw(_ image: ResolvedImage, at point: CGPoint, anchor: UnitPoint = .center) {}
    public func draw(_ image: ResolvedImage, in rect: CGRect, style: FillStyle = FillStyle()) {}
    public func resolve(_ text: Text) -> ResolvedText { _stub() }
    public func resolve(_ image: Image) -> ResolvedImage { _stub() }
    public func drawLayer(content: (inout GraphicsContext) throws -> Void) rethrows {}
    public mutating func translateBy(x: CGFloat, y: CGFloat) {}
    public mutating func scaleBy(x: CGFloat, y: CGFloat) {}
    public mutating func rotate(by angle: Angle) {}
    public mutating func clip(to path: Path, style: FillStyle = FillStyle()) {}
    public mutating func addFilter(_ filter: Filter) {}
}
public struct Canvas: View {
    public typealias Body = Never
    public init(opaque: Bool = false, rendersAsynchronously: Bool = false, renderer: @escaping (inout GraphicsContext, CGSize) -> Void) {}
}
extension Path {
    public init(_ rect: CGRect) {}
    public init(ellipseIn rect: CGRect) {}
    public init(roundedRect rect: CGRect, cornerRadius: CGFloat, style: RoundedCornerStyle = .continuous) {}
    public init(roundedRect rect: CGRect, cornerSize: CGSize, style: RoundedCornerStyle = .continuous) {}
    public mutating func addLines(_ points: [CGPoint]) {}
    public mutating func addPath(_ path: Path) {}
    public mutating func addRoundedRect(in rect: CGRect, cornerSize: CGSize, style: RoundedCornerStyle = .continuous) {}
}
public protocol Animatable { associatedtype AnimatableData; var animatableData: AnimatableData { get set } }

// MARK: - Timelines and phases

public protocol TimelineSchedule {}
public struct PeriodicTimelineSchedule: TimelineSchedule {}
public struct EveryMinuteTimelineSchedule: TimelineSchedule {}
public struct AnimationTimelineSchedule: TimelineSchedule {}
extension TimelineSchedule where Self == PeriodicTimelineSchedule { public static func periodic(from start: Date, by interval: TimeInterval) -> Self { _stub() } }
extension TimelineSchedule where Self == EveryMinuteTimelineSchedule { public static var everyMinute: Self { _stub() } }
extension TimelineSchedule where Self == AnimationTimelineSchedule {
    public static var animation: Self { _stub() }
    public static func animation(minimumInterval: Double? = nil, paused: Bool = false) -> Self { _stub() }
}
public struct TimelineViewDefaultContext {
    public enum Cadence: Comparable, Sendable { case live, seconds, minutes }
    public var date: Date { _stub() }
    public var cadence: Cadence { _stub() }
}
public struct TimelineView<Schedule: TimelineSchedule, Content: View>: View {
    public typealias Body = Never
    public init(_ schedule: Schedule, @ViewBuilder content: @escaping (TimelineViewDefaultContext) -> Content) {}
}
public struct PhaseAnimator<Phase: Equatable, Content: View>: View {
    public typealias Body = Never
    public init(_ phases: some Sequence<Phase>, @ViewBuilder content: @escaping (Phase) -> Content, animation: @escaping (Phase) -> Animation? = { _ in .default }) {}
    public init(_ phases: some Sequence<Phase>, trigger: some Equatable, @ViewBuilder content: @escaping (Phase) -> Content, animation: @escaping (Phase) -> Animation? = { _ in .default }) {}
}

// MARK: - Preferences and geometry

public protocol PreferenceKey {
    associatedtype Value
    static var defaultValue: Value { get }
    static func reduce(value: inout Value, nextValue: () -> Value)
}
extension View {
    public func preference<K: PreferenceKey>(key: K.Type = K.self, value: K.Value) -> some View { _StubView() }
    public func onPreferenceChange<K: PreferenceKey>(_ key: K.Type = K.self, perform action: @escaping (K.Value) -> Void) -> some View where K.Value: Equatable { _StubView() }
    public func onGeometryChange<T: Equatable>(for type: T.Type, of transform: @escaping (GeometryProxy) -> T, action: @escaping (T) -> Void) -> some View { _StubView() }
    public func onGeometryChange<T: Equatable>(for type: T.Type, of transform: @escaping (GeometryProxy) -> T, action: @escaping (T, T) -> Void) -> some View { _StubView() }
    public func phaseAnimator<Phase: Equatable>(_ phases: some Sequence<Phase>, @ViewBuilder content: @escaping (_StubView, Phase) -> some View, animation: @escaping (Phase) -> Animation? = { _ in .default }) -> some View { _StubView() }
    public func phaseAnimator<Phase: Equatable>(_ phases: some Sequence<Phase>, trigger: some Equatable, @ViewBuilder content: @escaping (_StubView, Phase) -> some View, animation: @escaping (Phase) -> Animation? = { _ in .default }) -> some View { _StubView() }
}

// MARK: - Toggle styles

public struct ToggleStyleConfiguration {
    public var label: _StubView { _stub() }
    @Binding public var isOn: Bool
}
@MainActor @preconcurrency public protocol ToggleStyle {
    associatedtype Body: View
    typealias Configuration = ToggleStyleConfiguration
    @ViewBuilder @MainActor @preconcurrency func makeBody(configuration: Configuration) -> Body
}
extension View { public func toggleStyle<S: ToggleStyle>(_ style: S) -> some View { _StubView() } }

// MARK: - Content

extension LabeledContent where Label == Text, Content == Text {
    public init<F: FormatStyle>(_ title: some _Title, value: F.FormatInput, format: F) where F.FormatInput: Equatable, F.FormatOutput == String {}
}

// MARK: - Scene storage

@propertyWrapper public struct SceneStorage<Value> {
    public init(wrappedValue: Value, _ key: String) {}
    public var wrappedValue: Value { get { _stub() } nonmutating set {} }
    public var projectedValue: Binding<Value> { _stub() }
}
