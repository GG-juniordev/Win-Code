public protocol ShapeStyle: Sendable {}
public struct AnyShapeStyle: ShapeStyle { public init<S: ShapeStyle>(_ style: S) {} }
public struct HierarchicalShapeStyle: ShapeStyle {}
public struct Material: ShapeStyle {}
public struct AnyGradient: ShapeStyle {}
public struct TintShapeStyle: ShapeStyle { public init() {} }
extension ShapeStyle { public func opacity(_ opacity: Double) -> some ShapeStyle { AnyShapeStyle(self) } }
extension ShapeStyle where Self == HierarchicalShapeStyle {
    public static var primary: HierarchicalShapeStyle { _stub() }
    public static var secondary: HierarchicalShapeStyle { _stub() }
    public static var tertiary: HierarchicalShapeStyle { _stub() }
    public static var quaternary: HierarchicalShapeStyle { _stub() }
}
public struct BackgroundStyle: ShapeStyle { public init() {} }
public struct ForegroundStyle: ShapeStyle { public init() {} }
public struct SeparatorShapeStyle: ShapeStyle { public init() {} }
extension ShapeStyle where Self == BackgroundStyle { public static var background: BackgroundStyle { _stub() } }
extension ShapeStyle where Self == ForegroundStyle { public static var foreground: ForegroundStyle { _stub() } }
extension ShapeStyle where Self == SeparatorShapeStyle { public static var separator: SeparatorShapeStyle { _stub() } }
extension ShapeStyle where Self == TintShapeStyle { public static var tint: TintShapeStyle { _stub() } }
extension ShapeStyle where Self == Material {
    public static var ultraThinMaterial: Material { _stub() }
    public static var thinMaterial: Material { _stub() }
    public static var regularMaterial: Material { _stub() }
    public static var thickMaterial: Material { _stub() }
    public static var ultraThickMaterial: Material { _stub() }
    public static var bar: Material { _stub() }
}
extension ShapeStyle where Self == Color {
    public static var red: Color { _stub() }
    public static var orange: Color { _stub() }
    public static var yellow: Color { _stub() }
    public static var green: Color { _stub() }
    public static var mint: Color { _stub() }
    public static var teal: Color { _stub() }
    public static var cyan: Color { _stub() }
    public static var blue: Color { _stub() }
    public static var indigo: Color { _stub() }
    public static var purple: Color { _stub() }
    public static var pink: Color { _stub() }
    public static var brown: Color { _stub() }
    public static var white: Color { _stub() }
    public static var gray: Color { _stub() }
    public static var black: Color { _stub() }
    public static var clear: Color { _stub() }
}

public struct Color: ShapeStyle, View, Hashable {
    public typealias Body = Never
    public enum RGBColorSpace: Sendable { case sRGB, sRGBLinear, displayP3 }
    public init(_ name: String) {}
    public init(_ color: UIColor) {}
    public init(uiColor: UIColor) {}
    public init(_ space: RGBColorSpace = .sRGB, red: Double, green: Double, blue: Double, opacity: Double = 1) {}
    public init(_ space: RGBColorSpace = .sRGB, white: Double, opacity: Double = 1) {}
    public init(hue: Double, saturation: Double, brightness: Double, opacity: Double = 1) {}
    public func opacity(_ opacity: Double) -> Color { _stub() }
    public var gradient: AnyGradient { _stub() }
    public static var red: Color { _stub() }
    public static var orange: Color { _stub() }
    public static var yellow: Color { _stub() }
    public static var green: Color { _stub() }
    public static var mint: Color { _stub() }
    public static var teal: Color { _stub() }
    public static var cyan: Color { _stub() }
    public static var blue: Color { _stub() }
    public static var indigo: Color { _stub() }
    public static var purple: Color { _stub() }
    public static var pink: Color { _stub() }
    public static var brown: Color { _stub() }
    public static var white: Color { _stub() }
    public static var gray: Color { _stub() }
    public static var black: Color { _stub() }
    public static var clear: Color { _stub() }
    public static var primary: Color { _stub() }
    public static var secondary: Color { _stub() }
    public static var accentColor: Color { _stub() }
}
public struct UIColor: Sendable {
    public static var systemBackground: UIColor { _stub() }
    public static var secondarySystemBackground: UIColor { _stub() }
    public static var tertiarySystemBackground: UIColor { _stub() }
    public static var systemGroupedBackground: UIColor { _stub() }
    public static var secondarySystemGroupedBackground: UIColor { _stub() }
    public static var systemGray: UIColor { _stub() }
    public static var systemGray2: UIColor { _stub() }
    public static var systemGray3: UIColor { _stub() }
    public static var systemGray4: UIColor { _stub() }
    public static var systemGray5: UIColor { _stub() }
    public static var systemGray6: UIColor { _stub() }
    public static var label: UIColor { _stub() }
    public static var secondaryLabel: UIColor { _stub() }
    public static var separator: UIColor { _stub() }
}

public struct Gradient: ShapeStyle {
    public struct Stop: Sendable { public init(color: Color, location: CGFloat) {} }
    public init(colors: [Color]) {}
    public init(stops: [Stop]) {}
}
public struct LinearGradient: ShapeStyle, View {
    public typealias Body = Never
    public init(colors: [Color], startPoint: UnitPoint, endPoint: UnitPoint) {}
    public init(gradient: Gradient, startPoint: UnitPoint, endPoint: UnitPoint) {}
    public init(stops: [Gradient.Stop], startPoint: UnitPoint, endPoint: UnitPoint) {}
}
public struct RadialGradient: ShapeStyle, View {
    public typealias Body = Never
    public init(colors: [Color], center: UnitPoint, startRadius: CGFloat, endRadius: CGFloat) {}
    public init(gradient: Gradient, center: UnitPoint, startRadius: CGFloat, endRadius: CGFloat) {}
}
public struct AngularGradient: ShapeStyle, View {
    public typealias Body = Never
    public init(colors: [Color], center: UnitPoint) {}
    public init(gradient: Gradient, center: UnitPoint) {}
}
public struct UnitPoint: Hashable, Sendable {
    public init(x: CGFloat, y: CGFloat) {}
    public static var zero: UnitPoint { _stub() }
    public static var center: UnitPoint { _stub() }
    public static var leading: UnitPoint { _stub() }
    public static var trailing: UnitPoint { _stub() }
    public static var top: UnitPoint { _stub() }
    public static var bottom: UnitPoint { _stub() }
    public static var topLeading: UnitPoint { _stub() }
    public static var topTrailing: UnitPoint { _stub() }
    public static var bottomLeading: UnitPoint { _stub() }
    public static var bottomTrailing: UnitPoint { _stub() }
}

public struct Font: Hashable, Sendable {
    public enum Weight: Hashable, Sendable { case ultraLight, thin, light, regular, medium, semibold, bold, heavy, black }
    public enum Design: Hashable, Sendable { case `default`, serif, rounded, monospaced }
    public enum TextStyle: CaseIterable, Sendable { case largeTitle, title, title2, title3, headline, subheadline, body, callout, footnote, caption, caption2 }
    public static var largeTitle: Font { _stub() }
    public static var title: Font { _stub() }
    public static var title2: Font { _stub() }
    public static var title3: Font { _stub() }
    public static var headline: Font { _stub() }
    public static var subheadline: Font { _stub() }
    public static var body: Font { _stub() }
    public static var callout: Font { _stub() }
    public static var footnote: Font { _stub() }
    public static var caption: Font { _stub() }
    public static var caption2: Font { _stub() }
    public static func system(size: CGFloat, weight: Weight? = nil, design: Design? = nil) -> Font { _stub() }
    public static func system(_ style: TextStyle, design: Design? = nil, weight: Weight? = nil) -> Font { _stub() }
    public static func custom(_ name: String, size: CGFloat) -> Font { _stub() }
    public func weight(_ weight: Weight) -> Font { _stub() }
    public func bold() -> Font { _stub() }
    public func italic() -> Font { _stub() }
    public func monospaced() -> Font { _stub() }
    public func monospacedDigit() -> Font { _stub() }
}

public enum HorizontalAlignment: Sendable { case leading, center, trailing }
public enum VerticalAlignment: Sendable { case top, center, bottom, firstTextBaseline, lastTextBaseline }
public enum TextAlignment: Sendable { case leading, center, trailing }
public struct Alignment: Equatable, Sendable {
    public init(horizontal: HorizontalAlignment, vertical: VerticalAlignment) {}
    public static var center: Alignment { _stub() }
    public static var leading: Alignment { _stub() }
    public static var trailing: Alignment { _stub() }
    public static var top: Alignment { _stub() }
    public static var bottom: Alignment { _stub() }
    public static var topLeading: Alignment { _stub() }
    public static var topTrailing: Alignment { _stub() }
    public static var bottomLeading: Alignment { _stub() }
    public static var bottomTrailing: Alignment { _stub() }
}
public enum Axis: Sendable, CaseIterable {
    case horizontal, vertical
    public struct Set: OptionSet, Sendable {
        public let rawValue: Int8
        public init(rawValue: Int8) { self.rawValue = rawValue }
        public static var horizontal: Set { _stub() }
        public static var vertical: Set { _stub() }
    }
}
public enum Edge: Sendable, CaseIterable {
    case top, leading, bottom, trailing
    public struct Set: OptionSet, Sendable {
        public let rawValue: Int8
        public init(rawValue: Int8) { self.rawValue = rawValue }
        public static var top: Set { _stub() }
        public static var leading: Set { _stub() }
        public static var bottom: Set { _stub() }
        public static var trailing: Set { _stub() }
        public static var all: Set { _stub() }
        public static var horizontal: Set { _stub() }
        public static var vertical: Set { _stub() }
    }
}
public struct EdgeInsets: Equatable, Sendable {
    public init() {}
    public init(top: CGFloat, leading: CGFloat, bottom: CGFloat, trailing: CGFloat) {}
}
public struct Angle: Hashable, Sendable {
    public init() {}
    public init(degrees: Double) {}
    public init(radians: Double) {}
    public var degrees: Double { get { _stub() } set {} }
    public var radians: Double { get { _stub() } set {} }
    public static func degrees(_ degrees: Double) -> Angle { _stub() }
    public static func radians(_ radians: Double) -> Angle { _stub() }
    public static var zero: Angle { _stub() }
}

public struct Animation: Hashable, Sendable {
    public static var `default`: Animation { _stub() }
    public static var linear: Animation { _stub() }
    public static var easeIn: Animation { _stub() }
    public static var easeOut: Animation { _stub() }
    public static var easeInOut: Animation { _stub() }
    public static var spring: Animation { _stub() }
    public static var bouncy: Animation { _stub() }
    public static var smooth: Animation { _stub() }
    public static var snappy: Animation { _stub() }
    public static func linear(duration: Double) -> Animation { _stub() }
    public static func easeIn(duration: Double) -> Animation { _stub() }
    public static func easeOut(duration: Double) -> Animation { _stub() }
    public static func easeInOut(duration: Double) -> Animation { _stub() }
    public static func spring(response: Double = 0.5, dampingFraction: Double = 0.825, blendDuration: Double = 0) -> Animation { _stub() }
    public static func spring(duration: Double, bounce: Double = 0) -> Animation { _stub() }
    public func delay(_ delay: Double) -> Animation { _stub() }
    public func speed(_ speed: Double) -> Animation { _stub() }
    public func repeatForever(autoreverses: Bool = true) -> Animation { _stub() }
    public func repeatCount(_ count: Int, autoreverses: Bool = true) -> Animation { _stub() }
}
public func withAnimation<Result>(_ animation: Animation? = .default, _ body: () throws -> Result) rethrows -> Result { try body() }
public struct AnyTransition: Sendable {
    public static var opacity: AnyTransition { _stub() }
    public static var scale: AnyTransition { _stub() }
    public static var slide: AnyTransition { _stub() }
    public static func move(edge: Edge) -> AnyTransition { _stub() }
    public func combined(with other: AnyTransition) -> AnyTransition { _stub() }
}
public struct ButtonRole: Equatable, Sendable {
    public static var destructive: ButtonRole { _stub() }
    public static var cancel: ButtonRole { _stub() }
}
public enum ContentMode: Sendable { case fit, fill }
public enum Visibility: Sendable { case automatic, visible, hidden }
public enum CGLineCap: Sendable { case butt, round, square }
public struct StrokeStyle: Equatable, Sendable {
    public init(lineWidth: CGFloat = 1, lineCap: CGLineCap = .butt, dash: [CGFloat] = [], dashPhase: CGFloat = 0) {}
}
