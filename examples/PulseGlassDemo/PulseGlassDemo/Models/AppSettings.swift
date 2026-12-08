import Combine
import SwiftUI

final class AppSettings: ObservableObject {
    enum Accent: String, CaseIterable, Identifiable {
        case blue, pink, orange, mint
        var id: Self { self }
        var color: Color {
            switch self {
            case .blue: .blue
            case .pink: .pink
            case .orange: .orange
            case .mint: .mint
            }
        }
    }

    @Published var accent: Accent = .blue
    @Published var notificationsEnabled = true
    @Published var username = "Alex"
    @Published var volume: Double = 0.6 {
        didSet { if volume != oldValue { print("Volume \(Int(volume * 100))%") } }
    }

    var greeting: String {
        let name = username.trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? "Hello" : "Hello, \(name)"
    }
}
