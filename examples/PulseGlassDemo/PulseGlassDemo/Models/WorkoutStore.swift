import Foundation
import Observation

@Observable
final class WorkoutStore {
    var workouts: [Workout] = Workout.samples
    var dailyGoal: Double = 2200
    private(set) var lastAction = "None"

    // MARK: - Derived values

    var totalCalories: Double {
        workouts.reduce(0) { $0 + $1.calories }
    }

    var totalMinutes: Int { workouts.map(\.minutes).reduce(0, +) }

    var progress: Double { min(totalCalories / max(dailyGoal, 1), 1) }

    var favorites: [Workout] { workouts.filter(\.isFavorite) }

    var grouped: [(intensity: Workout.Intensity, items: [Workout])] {
        Dictionary(grouping: workouts, by: \.intensity)
            .sorted { $0.key > $1.key }
            .map { (intensity: $0.key, items: $0.value.sorted { $0.title < $1.title }) }
    }

    func count(of kind: Workout.Kind) -> Int {
        workouts.lazy.filter { $0.kind == kind }.count
    }

    // MARK: - Actions

    func add(_ workout: Workout) {
        workouts.insert(workout, at: 0)
        record("Added \(workout.title)")
    }

    func toggleFavorite(_ workout: Workout) {
        guard let index = workouts.firstIndex(where: { $0.id == workout.id }) else { return }
        workouts[index].isFavorite.toggle()
        record("\(workouts[index].isFavorite ? "Favorited" : "Unfavorited") \(workout.title)")
    }

    func delete(at offsets: IndexSet, in section: [Workout]) {
        let ids = Set(offsets.map { section[$0].id })
        workouts.removeAll { ids.contains($0.id) }
        record("Deleted \(ids.count) workout(s)")
    }

    func reset() {
        workouts = Workout.samples
        record("Reset")
    }

    private func record(_ action: String) {
        lastAction = action
        print("[Store]", action)
    }
}
