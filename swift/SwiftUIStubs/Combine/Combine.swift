// Declaration-only subset of Combine. SwiftUI re-exports it, as Apple's does.
@_exported import Foundation

public func _combineStub<T>() -> T { fatalError("Combine stubs are declaration-only") }

public struct _SchedulerStride: ExpressibleByFloatLiteral, ExpressibleByIntegerLiteral {
    public init(floatLiteral value: Double) {}
    public init(integerLiteral value: Int) {}
    public static func seconds(_ s: Double) -> Self { _combineStub() }
    public static func milliseconds(_ ms: Int) -> Self { _combineStub() }
}

public protocol Cancellable { func cancel() }
public final class AnyCancellable: Cancellable, Hashable {
    public init(_ cancel: @escaping () -> Void) {}
    public func cancel() {}
    public func store(in set: inout Set<AnyCancellable>) {}
    public static func == (lhs: AnyCancellable, rhs: AnyCancellable) -> Bool { lhs === rhs }
    public func hash(into hasher: inout Hasher) {}
}
public protocol Publisher<Output, Failure> { associatedtype Output; associatedtype Failure: Error }
public struct AnyPublisher<Output, Failure: Error>: Publisher {}
extension Publisher {
    public func map<T>(_ transform: @escaping (Output) -> T) -> AnyPublisher<T, Failure> { _combineStub() }
    public func filter(_ isIncluded: @escaping (Output) -> Bool) -> AnyPublisher<Output, Failure> { _combineStub() }
    public func debounce<S>(for interval: _SchedulerStride, scheduler: S) -> AnyPublisher<Output, Failure> { _combineStub() }
    public func receive<S>(on scheduler: S) -> AnyPublisher<Output, Failure> { _combineStub() }
    public func eraseToAnyPublisher() -> AnyPublisher<Output, Failure> { _combineStub() }
}
extension Publisher where Output: Equatable { public func removeDuplicates() -> AnyPublisher<Output, Failure> { _combineStub() } }
extension Publisher where Failure == Never { public func sink(receiveValue: @escaping (Output) -> Void) -> AnyCancellable { _combineStub() } }
public final class PassthroughSubject<Output, Failure: Error>: Publisher { public init() {}; public func send(_ input: Output) {} }
extension PassthroughSubject where Output == Void { public func send() {} }
public final class CurrentValueSubject<Output, Failure: Error>: Publisher {
    public init(_ value: Output) {}
    public var value: Output { get { _combineStub() } set {} }
    public func send(_ input: Output) {}
}

public final class ObservableObjectPublisher: Publisher { public typealias Output = Void; public typealias Failure = Never; public func send() {} }
public protocol ObservableObject: AnyObject {}
extension ObservableObject { public var objectWillChange: ObservableObjectPublisher { _combineStub() } }
@propertyWrapper public struct Published<Value> {
    public struct Publisher: Combine.Publisher { public typealias Output = Value; public typealias Failure = Never }
    public init(wrappedValue: Value) {}
    public init(initialValue: Value) {}
    public var wrappedValue: Value { get { _combineStub() } set {} }
    public var projectedValue: Publisher { get { _combineStub() } set {} }
}

extension Timer {
    public final class TimerPublisher: Publisher {
        public typealias Output = Date
        public typealias Failure = Never
        public func autoconnect() -> AnyPublisher<Date, Never> { _combineStub() }
    }
    public static func publish(every interval: TimeInterval, tolerance: TimeInterval? = nil, on runLoop: RunLoop, in mode: RunLoop.Mode) -> TimerPublisher { _combineStub() }
}
