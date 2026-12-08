import Foundation
import SwiftUI

/// A single training session.
struct Workout: Identifiable, Hashable, Codable {
    enum Kind: String, CaseIterable, Identifiable, Codable {
        case run, cycle, swim, yoga, strength

        var id: String { rawValue }
        var title: String { rawValue.capitalized }

        var symbol: String {
            switch self {
            case .run: "figure.run"
            case .cycle: "bicycle"
            case .swim: "drop.fill"
            case .yoga: "leaf.fill"
            case .strength: "dumbbell.fill"
            }
        }

        var color: Color {
            switch self {
            case .run: return .orange
            case .cycle: return .green
            case .swim: return .cyan
            case .yoga: return .purple
            case .strength: return .red
            }
        }
    }

    enum Intensity: Int, CaseIterable, Comparable, Codable {
        case easy = 1, moderate, hard

        static func < (lhs: Self, rhs: Self) -> Bool { lhs.rawValue < rhs.rawValue }

        var label: String {
            switch self {
            case .easy: "Easy"
            case .moderate: "Moderate"
            case .hard: "Hard"
            }
        }
    }

    let id: UUID
    var title: String
    var kind: Kind
    var minutes: Int
    var calories: Double
    var intensity: Intensity = .moderate
    var isFavorite = false
    var notes: String?

    init(id: UUID = UUID(), _ title: String, kind: Kind, minutes: Int, calories: Double, intensity: Intensity = .moderate, notes: String? = nil) {
        self.id = id
        self.title = title
        self.kind = kind
        self.minutes = minutes
        self.calories = calories
        self.intensity = intensity
        self.notes = notes
    }

    var caloriesPerMinute: Double {
        guard minutes > 0 else { return 0 }
        return calories / Double(minutes)
    }

    var summary: String {
        "\(minutes) min • \(Int(calories)) kcal"
    }
}

extension Workout {
    static let samples: [Workout] = [
        Workout("Morning Run", kind: .run, minutes: 32, calories: 340, intensity: .hard, notes: "Felt strong on the hills."),
        Workout("River Loop", kind: .cycle, minutes: 54, calories: 480),
        Workout("Pool Laps", kind: .swim, minutes: 28, calories: 260),
        Workout("Evening Flow", kind: .yoga, minutes: 40, calories: 130, intensity: .easy),
        Workout("Leg Day", kind: .strength, minutes: 48, calories: 410, intensity: .hard, notes: """
            Squats: 5x5
            Deadlifts: 3x5
            """),
    ]
}
