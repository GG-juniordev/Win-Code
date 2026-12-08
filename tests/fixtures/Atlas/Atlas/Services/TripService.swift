import Foundation

enum TripError: LocalizedError {
    case badData(String)
    case offline

    var errorDescription: String? {
        switch self {
        case .badData(let reason): "The trips could not be read: \(reason)"
        case .offline: "You seem to be offline."
        }
    }
}

/// Loads trips and reports live exchange rates.
actor TripService {
    static let shared = TripService()
    private var cache: [Trip]?
    private(set) var requests = 0

    func trips() async throws -> [Trip] {
        requests += 1
        if let cache { return cache }
        try await Task.sleep(for: .milliseconds(300))
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        do {
            let trips = try decoder.decode([Trip].self, from: Data(SampleData.json.utf8))
            cache = trips
            return trips
        } catch {
            throw TripError.badData(error.localizedDescription)
        }
    }

    nonisolated func rates(for code: String) -> AsyncStream<Double> {
        AsyncStream { continuation in
            let task = Task {
                var rate = code == "JPY" ? 162.0 : 1.0
                for step in 1...5 {
                    try? await Task.sleep(for: .milliseconds(100))
                    rate += Double(step) / 10
                    continuation.yield(rate)
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

enum SampleData {
    static let json = """
    [
      {"id": "rome", "city": "Rome", "country": "Italy", "flag": "🇮🇹", "start": "2027-04-12T09:00:00Z", "days": 4, "budget": 900, "rating": 4,
       "location": {"latitude": 41.9, "longitude": 12.5},
       "stops": [
         {"id": 1, "name": "Colosseum", "category": "culture", "day": 1, "cost": 18, "done": true},
         {"id": 2, "name": "Carbonara in Trastevere", "category": "food", "day": 1, "cost": 24.5, "done": true},
         {"id": 3, "name": "Villa Borghese", "category": "nature", "day": 2, "cost": 0, "done": false},
         {"id": 4, "name": "Vatican Museums", "category": "culture", "day": 2, "cost": 25, "done": false},
         {"id": 5, "name": "Train to Florence", "category": "travel", "day": 4, "cost": 39.9, "done": false}
       ]},
      {"id": "kyoto", "city": "Kyoto", "country": "Japan", "flag": "🇯🇵", "start": "2027-10-02T09:00:00Z", "days": 6, "budget": 2400, "rating": null,
       "location": {"latitude": 35.0, "longitude": 135.8},
       "stops": [
         {"id": 1, "name": "Fushimi Inari", "category": "culture", "day": 1, "cost": 0, "done": false},
         {"id": 2, "name": "Nishiki Market", "category": "food", "day": 2, "cost": 30, "done": false},
         {"id": 3, "name": "Arashiyama Bamboo Grove", "category": "nature", "day": 3, "cost": 0, "done": false}
       ]},
      {"id": "lima", "city": "Lima", "country": "Peru", "flag": "🇵🇪", "start": "2028-01-20T09:00:00Z", "days": 8, "budget": 1800,
       "location": {"latitude": -12.0, "longitude": -77.0},
       "stops": [
         {"id": 1, "name": "Ceviche by the sea", "category": "food", "day": 1, "cost": 22, "done": false}
       ]}
    ]
    """
}
