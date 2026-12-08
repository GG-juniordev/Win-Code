import SwiftUI

struct WorkoutDetailView: View {
    let workoutID: Workout.ID

    @Environment(WorkoutStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var confirmDelete = false

    private var workout: Workout? { store.workouts.first { $0.id == workoutID } }

    var body: some View {
        Group {
            if let workout {
                content(for: workout)
            } else {
                ContentUnavailableView("Workout Deleted", systemImage: "trash", description: Text("Go back and pick another one."))
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    private func content(for workout: Workout) -> some View {
        ScrollView {
            VStack(spacing: 18) {
                ZStack(alignment: .bottomLeading) {
                    Rectangle()
                        .fill(workout.kind.color.gradient)
                        .frame(height: 200)
                    Image(systemName: workout.kind.symbol)
                        .font(.system(size: 110, weight: .bold))
                        .foregroundStyle(.white.opacity(0.25))
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .offset(x: 14, y: 10)
                    VStack(alignment: .leading) {
                        Text(workout.kind.title.uppercased())
                            .font(.caption.weight(.heavy))
                            .tracking(1.5)
                        Text(workout.title).font(.largeTitle.bold())
                    }
                    .foregroundStyle(.white)
                    .padding()
                }
                .clipShape(.rect(cornerRadius: 28))

                Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 10) {
                    GridRow {
                        Text("Duration").foregroundStyle(.secondary)
                        Text("\(workout.minutes) minutes")
                    }
                    GridRow {
                        Text("Pace").foregroundStyle(.secondary)
                        Text("\(workout.caloriesPerMinute, specifier: "%.1f") kcal/min")
                    }
                    GridRow {
                        Text("Intensity").foregroundStyle(.secondary)
                        IntensityMeter(intensity: workout.intensity)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
                .glassCard(tint: workout.kind.color)

                if let notes = workout.notes, !notes.isEmpty {
                    GroupBox("Notes") {
                        Text(notes).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }

                ProminentAction(title: workout.isFavorite ? "Remove Favorite" : "Add to Favorites", systemImage: workout.isFavorite ? "star.slash" : "star") {
                    store.toggleFavorite(workout)
                }

                Button("Delete Workout", role: .destructive) { confirmDelete = true }
                    .confirmationDialog("Delete this workout?", isPresented: $confirmDelete, titleVisibility: .visible) {
                        Button("Delete", role: .destructive) {
                            store.workouts.removeAll { $0.id == workoutID }
                            dismiss()
                        }
                    }
            }
            .padding()
        }
        .navigationTitle(workout.title)
    }
}

struct IntensityMeter: View {
    let intensity: Workout.Intensity

    var body: some View {
        HStack(spacing: 4) {
            ForEach(Workout.Intensity.allCases, id: \.rawValue) { level in
                Capsule()
                    .fill(level <= intensity ? Color.accentColor : Color.gray.opacity(0.3))
                    .frame(width: 22, height: 6)
            }
            Text(intensity.label).font(.caption)
        }
    }
}

#Preview {
    let store = WorkoutStore()
    return NavigationStack {
        WorkoutDetailView(workoutID: store.workouts[0].id)
    }
    .environment(store)
}
