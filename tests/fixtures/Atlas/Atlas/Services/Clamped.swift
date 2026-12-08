import Foundation

/// Keeps a value inside a range.
@propertyWrapper
struct Clamped<Value: Comparable> {
    private var value: Value
    private let range: ClosedRange<Value>

    init(wrappedValue: Value, _ range: ClosedRange<Value>) {
        self.range = range
        value = min(max(wrappedValue, range.lowerBound), range.upperBound)
    }

    var wrappedValue: Value {
        get { value }
        set { value = min(max(newValue, range.lowerBound), range.upperBound) }
    }

    /// True when the value sits at either end.
    var projectedValue: Bool { value == range.lowerBound || value == range.upperBound }
}

struct Comfort {
    @Clamped(0...10) var pace = 5
    @Clamped(1...8) var travelers = 2

    var summary: String { "\(travelers) travelers, pace \(pace)\($pace ? " (limit)" : "")" }
}
