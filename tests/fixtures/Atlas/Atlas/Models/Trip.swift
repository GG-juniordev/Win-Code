import SwiftUI

protocol Priced {
    var cost: Decimal { get }
}

extension Sequence where Element: Priced {
    var total: Decimal { reduce(0) { $0 + $1.cost } }
}

struct Coordinate: Codable, Hashable, Sendable {
    var latitude: Double
    var longitude: Double

    /// Great-circle distance in kilometers.
    func distance(to other: Coordinate) -> Double {
        let radius = 6371.0
        let dLat = (other.latitude - latitude) * .pi / 180
        let dLon = (other.longitude - longitude) * .pi / 180
        let a = sin(dLat / 2) * sin(dLat / 2)
            + cos(latitude * .pi / 180) * cos(other.latitude * .pi / 180) * sin(dLon / 2) * sin(dLon / 2)
        return radius * 2 * atan2(sqrt(a), sqrt(1 - a))
    }
}

struct Stop: Codable, Identifiable, Hashable, Priced, Sendable {
    enum Category: String, Codable, CaseIterable, Identifiable, Sendable {
        case food, culture, nature, travel

        var id: Self { self }

        var title: LocalizedStringKey {
            switch self {
            case .food: "Food"
            case .culture: "Culture"
            case .nature: "Nature"
            case .travel: "Travel"
            }
        }

        var symbol: String {
            switch self {
            case .food: "fork.knife"
            case .culture: "building.columns.fill"
            case .nature: "leaf.fill"
            case .travel: "tram.fill"
            }
        }

        var color: Color {
            switch self {
            case .food: .orange
            case .culture: .indigo
            case .nature: .green
            case .travel: .cyan
            }
        }
    }

    enum CodingKeys: String, CodingKey {
        case id, name, category, day, cost
        case isDone = "done"
    }

    var id: Int
    var name: String
    var category: Category
    var day: Int
    var cost: Decimal
    var isDone: Bool = false
}

struct Trip: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var city: String
    var country: String
    var flag: String
    var start: Date
    var days: Int
    var budget: Decimal
    var location: Coordinate
    var stops: [Stop]
    var rating: Int?

    var spent: Decimal { stops.filter(\.isDone).total }
    var progress: Double { stops.isEmpty ? 0 : Double(stops.count(where: \.isDone)) / Double(stops.count) }
    var byDay: [(day: Int, stops: [Stop])] {
        Dictionary(grouping: stops, by: \.day)
            .sorted { $0.key < $1.key }
            .map { (day: $0.key, stops: $0.value.sorted { $0.name < $1.name }) }
    }

    subscript(stop id: Stop.ID) -> Stop? {
        get { stops.first { $0.id == id } }
        set {
            guard let newValue, let index = stops.firstIndex(where: { $0.id == id }) else { return }
            stops[index] = newValue
        }
    }
}
