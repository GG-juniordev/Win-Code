import Observation
import SwiftUI

@MainActor
@Observable
final class TripLibrary {
    enum Phase: Equatable {
        case loading
        case loaded
        case failed(String)
    }

    enum Sort: String, CaseIterable, Identifiable {
        case date = "Date", city = "City", budget = "Budget"

        var id: String { rawValue }

        var order: (Trip, Trip) -> Bool {
            switch self {
            case .date: return { $0.start < $1.start }
            case .city: return { $0.city.localizedCompare($1.city) == .orderedAscending }
            case .budget: return { $0.budget > $1.budget }
            }
        }
    }

    private(set) var phase: Phase = .loading
    var trips: [Trip] = []
    var sort: Sort = .date
    var comfort = Comfort()
    @ObservationIgnored private var saves = 0

    var sorted: [Trip] { trips.sorted(by: sort.order) }
    var next: Trip? { trips.min { $0.start < $1.start } }
    var spending: [(category: Stop.Category, amount: Decimal)] {
        Stop.Category.allCases.map { category in
            (category: category, amount: trips.flatMap(\.stops).filter { $0.category == category }.total)
        }
    }

    func load() async {
        guard trips.isEmpty else { return }
        phase = .loading
        do {
            trips = try await TripService.shared.trips()
            phase = .loaded
            print("Loaded \(trips.count) trips, request \(await TripService.shared.requests)")
        } catch let error as TripError {
            phase = .failed(error.errorDescription ?? "Unknown")
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    func binding(for id: Trip.ID) -> Binding<Trip>? {
        guard let index = trips.firstIndex(where: { $0.id == id }) else { return nil }
        return Binding(get: { self.trips[index] }, set: { self.trips[index] = $0 })
    }

    func save() {
        saves += 1
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(trips.map(\.city)), let text = String(data: data, encoding: .utf8) else { return }
        UserDefaults.standard.set(text, forKey: "cities")
        print("Saved \(text)")
    }
}
