import SwiftUI

struct LibraryView: View {
    private enum Filter: String, CaseIterable {
        case all = "All", favorites = "Favorites"
    }

    @Environment(WorkoutStore.self) private var store
    @State private var query = ""
    @State private var filter = Filter.all
    @State private var pendingReset = false

    private func visible(_ items: [Workout]) -> [Workout] {
        items.filter { workout in
            (filter == .all || workout.isFavorite)
                && (query.isEmpty || workout.title.localizedCaseInsensitiveContains(query))
        }
    }

    private var isEmpty: Bool { visible(store.workouts).isEmpty }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Picker("Show", selection: $filter) {
                        ForEach(Filter.allCases, id: \.self) { option in
                            Text(option.rawValue).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)
                    .listRowSeparator(.hidden)
                }

                ForEach(store.grouped, id: \.intensity) { group in
                    let items = visible(group.items)
                    if !items.isEmpty {
                        Section {
                            ForEach(items) { workout in
                                NavigationLink(value: workout) { WorkoutRow(workout: workout) }
                                    .swipeActions(edge: .leading) {
                                        Button { store.toggleFavorite(workout) } label: {
                                            Label("Favorite", systemImage: "star")
                                        }
                                        .tint(.yellow)
                                    }
                            }
                            .onDelete { store.delete(at: $0, in: items) }
                        } header: {
                            Text(group.intensity.label)
                        } footer: {
                            Text("\(items.count) workouts, \(items.map(\.minutes).reduce(0, +)) minutes")
                        }
                    }
                }
            }
            .overlay {
                if isEmpty {
                    ContentUnavailableView.search(text: query)
                }
            }
            .searchable(text: $query, prompt: "Search workouts")
            .navigationTitle("Library")
            .navigationDestination(for: Workout.self) { WorkoutDetailView(workoutID: $0.id) }
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Menu {
                        Button("Reset Data", systemImage: "arrow.counterclockwise", role: .destructive) { pendingReset = true }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel("More")
                }
            }
            .alert("Reset all workouts?", isPresented: $pendingReset) {
                Button("Reset", role: .destructive, action: store.reset)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This restores the sample data.")
            }
        }
    }
}

struct WorkoutRow: View {
    let workout: Workout

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: workout.kind.symbol)
                .foregroundStyle(workout.kind.color)
                .frame(width: 28)
            VStack(alignment: .leading) {
                Text(workout.title)
                Text(workout.summary).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if workout.isFavorite {
                Image(systemName: "star.fill")
                    .foregroundStyle(.yellow)
                    .accessibilityLabel("Favorite")
            }
        }
    }
}

#Preview {
    LibraryView()
        .environment(WorkoutStore())
}
