// MARK: - Text and images

/// Accepts the interpolation options that plain strings do not, such as `specifier:`.
public struct LocalizedStringKey: Equatable, ExpressibleByStringInterpolation {
    public init(_ value: String) {}
    public init(stringLiteral value: String) {}
    public init(stringInterpolation: StringInterpolation) {}
    public struct StringInterpolation: StringInterpolationProtocol {
        public init(literalCapacity: Int, interpolationCount: Int) {}
        public mutating func appendLiteral(_ literal: String) {}
        public mutating func appendInterpolation<T>(_ value: T) {}
        public mutating func appendInterpolation<T>(_ value: T, specifier: String) {}
        public mutating func appendInterpolation<F: FormatStyle>(_ input: F.FormatInput, format: F) where F.FormatInput: Equatable, F.FormatOutput == String {}
        public mutating func appendInterpolation(_ date: Date, style: Text.DateStyle) {}
    }
}
/// Titles can be strings or localized keys. Literals are treated as strings.
public protocol _Title {}
extension String: _Title {}
extension Substring: _Title {}
extension LocalizedStringKey: _Title {}
public struct Text: View, Equatable {
    public typealias Body = Never
    public enum DateStyle: Sendable { case time, date, relative, offset, timer }
    public enum TruncationMode: Sendable { case head, middle, tail }
    public init(_ key: LocalizedStringKey) {}
    @_disfavoredOverload
    public init<S: StringProtocol>(_ content: S) {}
    public init(verbatim content: String) {}
    public init(_ date: Date, style: DateStyle) {}
    public init<F: FormatStyle>(_ input: F.FormatInput, format: F) where F.FormatInput: Equatable, F.FormatOutput == String {}
    public static func + (lhs: Text, rhs: Text) -> Text { _stub() }
    public func font(_ font: Font?) -> Text { _stub() }
    public func fontWeight(_ weight: Font.Weight?) -> Text { _stub() }
    public func bold() -> Text { _stub() }
    public func italic() -> Text { _stub() }
    public func underline(_ active: Bool = true, color: Color? = nil) -> Text { _stub() }
    public func strikethrough(_ active: Bool = true, color: Color? = nil) -> Text { _stub() }
    public func kerning(_ kerning: CGFloat) -> Text { _stub() }
    public func foregroundColor(_ color: Color?) -> Text { _stub() }
    public func foregroundStyle<S: ShapeStyle>(_ style: S) -> Text { _stub() }
}
public struct Image: View, Equatable {
    public typealias Body = Never
    public enum Scale: Sendable { case small, medium, large }
    public enum TemplateRenderingMode: Sendable { case template, original }
    public init(_ name: String) {}
    public init(systemName: String) {}
    public func resizable() -> Image { _stub() }
    public func renderingMode(_ mode: TemplateRenderingMode?) -> Image { _stub() }
}
public struct AsyncImage<Content: View>: View {
    public typealias Body = Never
    public init(url: URL?) where Content == Image {}
    public init<I: View, P: View>(url: URL?, @ViewBuilder content: @escaping (Image) -> I, @ViewBuilder placeholder: @escaping () -> P) where Content == _ConditionalContent<I, P> {}
}
public struct Label<Title: View, Icon: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder title: () -> Title, @ViewBuilder icon: () -> Icon) {}
}
extension Label where Title == Text, Icon == Image {
    public init(_ title: some _Title, systemImage: String) {}
    public init(_ title: some _Title, image: String) {}
}
public struct Spacer: View { public typealias Body = Never; public init(minLength: CGFloat? = nil) {} }
public struct Divider: View { public typealias Body = Never; public init() {} }

// MARK: - Layout

public struct VStack<Content: View>: View {
    public typealias Body = Never
    public init(alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct HStack<Content: View>: View {
    public typealias Body = Never
    public init(alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct ZStack<Content: View>: View {
    public typealias Body = Never
    public init(alignment: Alignment = .center, @ViewBuilder content: () -> Content) {}
}
public struct LazyVStack<Content: View>: View {
    public typealias Body = Never
    public init(alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct LazyHStack<Content: View>: View {
    public typealias Body = Never
    public init(alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct GridItem: Sendable {
    public enum Size: Sendable {
        case fixed(CGFloat)
        case flexible(minimum: CGFloat = 10, maximum: CGFloat = .infinity)
        case adaptive(minimum: CGFloat, maximum: CGFloat = .infinity)
    }
    public init(_ size: Size = .flexible(), spacing: CGFloat? = nil, alignment: Alignment? = nil) {}
}
public struct LazyVGrid<Content: View>: View {
    public typealias Body = Never
    public init(columns: [GridItem], alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct Grid<Content: View>: View {
    public typealias Body = Never
    public init(alignment: Alignment = .center, horizontalSpacing: CGFloat? = nil, verticalSpacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {}
}
public struct GridRow<Content: View>: View {
    public typealias Body = Never
    public init(alignment: VerticalAlignment? = nil, @ViewBuilder content: () -> Content) {}
}
public struct ScrollView<Content: View>: View {
    public typealias Body = Never
    public init(_ axes: Axis.Set = .vertical, showsIndicators: Bool = true, @ViewBuilder content: () -> Content) {}
}
public struct GeometryProxy { public var size: CGSize { _stub() } }
public struct GeometryReader<Content: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder content: @escaping (GeometryProxy) -> Content) {}
}

// MARK: - Collections

public struct ForEach<Data: RandomAccessCollection, ID: Hashable, Content: View>: View {
    public typealias Body = Never
    public init(_ data: Data, id: KeyPath<Data.Element, ID>, @ViewBuilder content: @escaping (Data.Element) -> Content) {}
    public func onDelete(perform action: ((IndexSet) -> Void)?) -> ForEach { _stub() }
    public func onMove(perform action: ((IndexSet, Int) -> Void)?) -> ForEach { _stub() }
}
extension ForEach where Data.Element: Identifiable, ID == Data.Element.ID {
    public init(_ data: Data, @ViewBuilder content: @escaping (Data.Element) -> Content) {}
}
extension ForEach where Data == Range<Int>, ID == Int {
    public init(_ data: Range<Int>, @ViewBuilder content: @escaping (Int) -> Content) {}
}
public struct List<SelectionValue: Hashable, Content: View>: View {
    public typealias Body = Never
    public init(selection: Binding<SelectionValue?>, @ViewBuilder content: () -> Content) {}
}
extension List where SelectionValue == Never {
    public init(@ViewBuilder content: () -> Content) {}
    public init<Data: RandomAccessCollection, Row: View>(_ data: Data, @ViewBuilder rowContent: @escaping (Data.Element) -> Row) where Content == ForEach<Data, Data.Element.ID, Row>, Data.Element: Identifiable {}
    public init<Data: RandomAccessCollection, ID: Hashable, Row: View>(_ data: Data, id: KeyPath<Data.Element, ID>, @ViewBuilder rowContent: @escaping (Data.Element) -> Row) where Content == ForEach<Data, ID, Row> {}
}
public struct Section<Parent: View, Content: View, Footer: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder content: () -> Content, @ViewBuilder header: () -> Parent, @ViewBuilder footer: () -> Footer) {}
}
extension Section where Footer == EmptyView { public init(@ViewBuilder content: () -> Content, @ViewBuilder header: () -> Parent) {} }
extension Section where Parent == EmptyView { public init(@ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer) {} }
extension Section where Parent == EmptyView, Footer == EmptyView { public init(@ViewBuilder content: () -> Content) {} }
extension Section where Parent == Text, Footer == EmptyView { public init(_ title: some _Title, @ViewBuilder content: () -> Content) {} }
public struct Form<Content: View>: View { public typealias Body = Never; public init(@ViewBuilder content: () -> Content) {} }
public struct GroupBox<Content: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder content: () -> Content) {}
    public init(_ title: some _Title, @ViewBuilder content: () -> Content) {}
}
public struct DisclosureGroup<Content: View>: View {
    public typealias Body = Never
    public init(_ title: some _Title, @ViewBuilder content: @escaping () -> Content) {}
    public init(_ title: some _Title, isExpanded: Binding<Bool>, @ViewBuilder content: @escaping () -> Content) {}
}

// MARK: - Controls

public struct Button<Label: View>: View {
    public typealias Body = Never
    public init(action: @escaping @MainActor () -> Void, @ViewBuilder label: () -> Label) {}
    public init(role: ButtonRole?, action: @escaping @MainActor () -> Void, @ViewBuilder label: () -> Label) {}
}
extension Button where Label == Text {
    public init(_ title: some _Title, action: @escaping @MainActor () -> Void) {}
    public init(_ title: some _Title, role: ButtonRole?, action: @escaping @MainActor () -> Void) {}
}
extension Button where Label == SwiftUI.Label<Text, Image> {
    public init(_ title: some _Title, systemImage: String, action: @escaping @MainActor () -> Void) {}
    public init(_ title: some _Title, systemImage: String, role: ButtonRole?, action: @escaping @MainActor () -> Void) {}
}
public struct Toggle<Label: View>: View {
    public typealias Body = Never
    public init(isOn: Binding<Bool>, @ViewBuilder label: () -> Label) {}
}
extension Toggle where Label == Text { public init(_ title: some _Title, isOn: Binding<Bool>) {} }
extension Toggle where Label == SwiftUI.Label<Text, Image> { public init(_ title: some _Title, systemImage: String, isOn: Binding<Bool>) {} }
public struct TextField: View {
    public typealias Body = Never
    public init(_ title: some _Title, text: Binding<String>) {}
    public init(_ title: some _Title, text: Binding<String>, axis: Axis) {}
    public init(_ title: some _Title, text: Binding<String>, prompt: Text?) {}
}
public struct SecureField: View { public typealias Body = Never; public init(_ title: some _Title, text: Binding<String>) {} }
public struct TextEditor: View { public typealias Body = Never; public init(text: Binding<String>) {} }
public struct Slider: View {
    public typealias Body = Never
    public init<V: BinaryFloatingPoint>(value: Binding<V>, in bounds: ClosedRange<V> = 0...1) where V.Stride: BinaryFloatingPoint {}
    public init<V: BinaryFloatingPoint>(value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride) where V.Stride: BinaryFloatingPoint {}
}
public struct Stepper<Label: View>: View {
    public typealias Body = Never
    public init<V: Strideable>(value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride = 1, @ViewBuilder label: () -> Label) {}
}
extension Stepper where Label == Text {
    public init<V: Strideable>(_ title: some _Title, value: Binding<V>, step: V.Stride = 1) {}
    public init<V: Strideable>(_ title: some _Title, value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride = 1) {}
    public init(_ title: some _Title, onIncrement: (() -> Void)?, onDecrement: (() -> Void)?) {}
}
public struct Picker<Label: View, Selection: Hashable, Content: View>: View {
    public typealias Body = Never
    public init(selection: Binding<Selection>, @ViewBuilder content: () -> Content, @ViewBuilder label: () -> Label) {}
}
extension Picker where Label == Text { public init(_ title: some _Title, selection: Binding<Selection>, @ViewBuilder content: () -> Content) {} }
public struct DatePickerComponents: OptionSet, Sendable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static var date: Self { _stub() }
    public static var hourAndMinute: Self { _stub() }
}
public struct DatePicker: View {
    public typealias Body = Never
    public init(_ title: some _Title, selection: Binding<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute]) {}
}
public struct ColorPicker: View { public typealias Body = Never; public init(_ title: some _Title, selection: Binding<Color>, supportsOpacity: Bool = true) {} }
public struct ProgressView: View {
    public typealias Body = Never
    public init() {}
    public init(_ title: some _Title) {}
    public init<V: BinaryFloatingPoint>(value: V?, total: V = 1.0) {}
    public init<V: BinaryFloatingPoint>(_ title: some _Title, value: V?, total: V = 1.0) {}
}
public struct Link<Label: View>: View { public typealias Body = Never; public init(destination: URL, @ViewBuilder label: () -> Label) {} }
extension Link where Label == Text { public init(_ title: some _Title, destination: URL) {} }
public struct Menu<Label: View, Content: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder content: () -> Content, @ViewBuilder label: () -> Label) {}
}
extension Menu where Label == Text { public init(_ title: some _Title, @ViewBuilder content: () -> Content) {} }
public struct ContentUnavailableView: View { public typealias Body = Never; public init(_ title: some _Title, systemImage: String, description: Text? = nil) {} }
public struct LabeledContent<Label: View, Content: View>: View { public typealias Body = Never }
extension LabeledContent where Label == Text { public init(_ title: some _Title, @ViewBuilder content: () -> Content) {} }
extension LabeledContent where Label == Text, Content == Text { public init(_ title: some _Title, value: String) {} }

// MARK: - Navigation

public struct NavigationPath {
    public init() {}
    public var count: Int { _stub() }
    public var isEmpty: Bool { _stub() }
    public mutating func append<V: Hashable>(_ value: V) {}
    public mutating func removeLast(_ k: Int = 1) {}
}
public struct NavigationStack<Root: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder root: () -> Root) {}
    public init(path: Binding<NavigationPath>, @ViewBuilder root: () -> Root) {}
    public init<E: Hashable>(path: Binding<[E]>, @ViewBuilder root: () -> Root) {}
}
public typealias NavigationView = NavigationStack
public struct NavigationLink<Label: View, Destination: View>: View {
    public typealias Body = Never
    public init(@ViewBuilder destination: () -> Destination, @ViewBuilder label: () -> Label) {}
    public init(destination: Destination, @ViewBuilder label: () -> Label) {}
}
extension NavigationLink where Label == Text {
    public init(_ title: some _Title, @ViewBuilder destination: () -> Destination) {}
    public init(_ title: some _Title, destination: Destination) {}
}
extension NavigationLink where Destination == Never { public init<P: Hashable>(value: P?, @ViewBuilder label: () -> Label) {} }
extension NavigationLink where Destination == Never, Label == Text { public init<P: Hashable>(_ title: some _Title, value: P?) {} }
public struct TabView<SelectionValue: Hashable, Content: View>: View {
    public typealias Body = Never
    public init(selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content) {}
}
extension TabView where SelectionValue == Int { public init(@ViewBuilder content: () -> Content) {} }
public struct Tab<Content: View>: View {
    public typealias Body = Never
    public init(_ title: some _Title, systemImage: String, @ViewBuilder content: () -> Content) {}
    public init<V: Hashable>(_ title: some _Title, systemImage: String, value: V, @ViewBuilder content: () -> Content) {}
    public init(role: TabRole?, @ViewBuilder content: () -> Content) {}
    public init<V: Hashable>(value: V, role: TabRole?, @ViewBuilder content: () -> Content) {}
    public init(_ title: some _Title, systemImage: String, role: TabRole?, @ViewBuilder content: () -> Content) {}
}
public enum TabRole: Sendable { case search }
public enum SpacerSizing: Sendable { case fixed, flexible }
public struct ToolbarSpacer: View { public typealias Body = Never; public init(_ sizing: SpacerSizing = .flexible, placement: ToolbarItemPlacement = .automatic) {} }
public enum ToolbarItemPlacement: Sendable {
    case automatic, principal, navigation, primaryAction, confirmationAction, cancellationAction
    case topBarLeading, topBarTrailing, navigationBarLeading, navigationBarTrailing, bottomBar, keyboard
}
public struct ToolbarItem<Content: View>: View { public typealias Body = Never; public init(placement: ToolbarItemPlacement = .automatic, @ViewBuilder content: () -> Content) {} }
public struct ToolbarItemGroup<Content: View>: View { public typealias Body = Never; public init(placement: ToolbarItemPlacement = .automatic, @ViewBuilder content: () -> Content) {} }
public struct EditButton: View { public typealias Body = Never; public init() {} }

// MARK: - Shapes

public protocol Shape: View, Sendable { nonisolated func path(in rect: CGRect) -> Path }
public protocol InsettableShape: Shape {}
public struct _AnyShape: InsettableShape { public typealias Body = Never; public nonisolated func path(in rect: CGRect) -> Path { _stub() } }
extension Shape { public var body: _StubView { _stub() } }
extension Shape {
    public func fill<S: ShapeStyle>(_ style: S) -> some Shape { _AnyShape() }
    public func stroke<S: ShapeStyle>(_ style: S, lineWidth: CGFloat = 1) -> some Shape { _AnyShape() }
    public func stroke<S: ShapeStyle>(_ style: S, style strokeStyle: StrokeStyle) -> some Shape { _AnyShape() }
    public func stroke(lineWidth: CGFloat = 1) -> some Shape { _AnyShape() }
    public func trim(from: CGFloat = 0, to: CGFloat = 1) -> some Shape { _AnyShape() }
}
extension InsettableShape { public func strokeBorder<S: ShapeStyle>(_ style: S, lineWidth: CGFloat = 1) -> some View { _StubView() } }
public struct Path: Shape {
    public typealias Body = Never
    public init() {}
    public init(_ callback: (inout Path) -> Void) {}
    public nonisolated func path(in rect: CGRect) -> Path { _stub() }
    public mutating func move(to point: CGPoint) {}
    public mutating func addLine(to point: CGPoint) {}
    public mutating func addQuadCurve(to point: CGPoint, control: CGPoint) {}
    public mutating func addCurve(to point: CGPoint, control1: CGPoint, control2: CGPoint) {}
    public mutating func addArc(center: CGPoint, radius: CGFloat, startAngle: Angle, endAngle: Angle, clockwise: Bool) {}
    public mutating func addRect(_ rect: CGRect) {}
    public mutating func addEllipse(in rect: CGRect) {}
    public mutating func closeSubpath() {}
}
public struct Rectangle: InsettableShape { public typealias Body = Never; public init() {}; public nonisolated func path(in rect: CGRect) -> Path { _stub() } }
public struct Circle: InsettableShape { public typealias Body = Never; public init() {}; public nonisolated func path(in rect: CGRect) -> Path { _stub() } }
public struct Ellipse: InsettableShape { public typealias Body = Never; public init() {}; public nonisolated func path(in rect: CGRect) -> Path { _stub() } }
public struct Capsule: InsettableShape { public typealias Body = Never; public init() {}; public nonisolated func path(in rect: CGRect) -> Path { _stub() } }
public enum RoundedCornerStyle: Sendable { case circular, continuous }
public struct RoundedRectangle: InsettableShape {
    public typealias Body = Never
    public init(cornerRadius: CGFloat, style: RoundedCornerStyle = .continuous) {}
    public nonisolated func path(in rect: CGRect) -> Path { _stub() }
}
extension Shape where Self == Rectangle { public static var rect: Rectangle { _stub() } }
extension Shape where Self == Circle { public static var circle: Circle { _stub() } }
extension Shape where Self == Capsule { public static var capsule: Capsule { _stub() } }
extension Shape where Self == RoundedRectangle { public static func rect(cornerRadius: CGFloat, style: RoundedCornerStyle = .continuous) -> RoundedRectangle { _stub() } }

// MARK: - Gestures

@MainActor @preconcurrency public protocol Gesture<Value> { associatedtype Value }
public struct _AnyGesture<Value>: Gesture {}
public struct Transaction { public init() {} }
extension Gesture {
    public func onEnded(_ action: @escaping (Value) -> Void) -> _AnyGesture<Value> { _stub() }
    public func onChanged(_ action: @escaping (Value) -> Void) -> _AnyGesture<Value> { _stub() }
    public func updating<S>(_ state: GestureState<S>, body: @escaping (Value, inout S, inout Transaction) -> Void) -> _AnyGesture<Value> { _stub() }
}
public struct TapGesture: Gesture { public typealias Value = Void; public init(count: Int = 1) {} }
public struct LongPressGesture: Gesture { public typealias Value = Bool; public init(minimumDuration: Double = 0.5) {} }
public struct DragGesture: Gesture {
    public struct Value: Equatable, Sendable {
        public var location: CGPoint { _stub() }
        public var startLocation: CGPoint { _stub() }
        public var translation: CGSize { _stub() }
    }
    public init(minimumDistance: CGFloat = 10) {}
}

// MARK: - Collection editing helpers

extension RangeReplaceableCollection where Self: MutableCollection {
    public mutating func remove(atOffsets offsets: IndexSet) {}
}
extension MutableCollection {
    public mutating func move(fromOffsets source: IndexSet, toOffset destination: Int) {}
}
