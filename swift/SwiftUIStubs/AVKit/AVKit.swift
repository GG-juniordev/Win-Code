// Declaration-only subset of AVFoundation and AVKit, so apps that play video type-check on Windows.
import Foundation
import SwiftUI

public func _avStub<T>() -> T { fatalError("AVKit stubs are declaration-only") }

public struct CMTime: Equatable, Sendable {
    public static let zero = CMTime(seconds: 0, preferredTimescale: 600)
    public var seconds: Double { _avStub() }
    public init(seconds: Double, preferredTimescale: Int32) {}
}

public class AVPlayerItem {
    public init(url: URL) {}
    public var duration: CMTime { _avStub() }
}

open class AVPlayer {
    public enum TimeControlStatus: Int, Sendable { case paused, waitingToPlayAtSpecifiedRate, playing }
    public init() {}
    public init(url: URL) {}
    public init(playerItem: AVPlayerItem?) {}
    open func play() {}
    open func pause() {}
    open func seek(to time: CMTime) {}
    open func replaceCurrentItem(with item: AVPlayerItem?) {}
    open func currentTime() -> CMTime { _avStub() }
    open var isMuted: Bool { get { _avStub() } set {} }
    open var volume: Float { get { _avStub() } set {} }
    open var rate: Float { get { _avStub() } set {} }
    open var timeControlStatus: TimeControlStatus { _avStub() }
    open var currentItem: AVPlayerItem? { _avStub() }
}

open class AVQueuePlayer: AVPlayer {
    public init(items: [AVPlayerItem]) { super.init() }
}

public class AVPlayerLooper {
    public init(player: AVQueuePlayer, templateItem: AVPlayerItem) {}
}

public struct VideoPlayer<Overlay: View>: View {
    public typealias Body = Never
    public init(player: AVPlayer?) where Overlay == EmptyView {}
    public init(player: AVPlayer?, @ViewBuilder videoOverlay: () -> Overlay) {}
}
