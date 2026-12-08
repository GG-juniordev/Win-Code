// Date ranges and styles, and what sliders report while they move.

public enum _DatePickerStyle: Sendable { case automatic, compact, graphical, wheel }
extension View { public func datePickerStyle(_ style: _DatePickerStyle) -> some View { _StubView() } }
extension DatePicker {
    public init(_ title: some _Title, selection: Binding<Date>, in range: ClosedRange<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute]) {}
    public init(_ title: some _Title, selection: Binding<Date>, in range: PartialRangeFrom<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute]) {}
    public init(_ title: some _Title, selection: Binding<Date>, in range: PartialRangeThrough<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute]) {}
    public init<L: View>(selection: Binding<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute], @ViewBuilder label: () -> L) {}
    public init<L: View>(selection: Binding<Date>, in range: ClosedRange<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute], @ViewBuilder label: () -> L) {}
    public init<L: View>(selection: Binding<Date>, in range: PartialRangeFrom<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute], @ViewBuilder label: () -> L) {}
    public init<L: View>(selection: Binding<Date>, in range: PartialRangeThrough<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute], @ViewBuilder label: () -> L) {}
}
extension ColorPicker { public init<L: View>(selection: Binding<Color>, supportsOpacity: Bool = true, @ViewBuilder label: () -> L) {} }
extension Slider {
    public init<V: BinaryFloatingPoint>(value: Binding<V>, in bounds: ClosedRange<V>, step: V.Stride, onEditingChanged: @escaping (Bool) -> Void) where V.Stride: BinaryFloatingPoint {}
}
