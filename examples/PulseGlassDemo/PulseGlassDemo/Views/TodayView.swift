import SwiftUI

struct TodayView: View {
    @Environment(WorkoutStore.self) private var store
    @EnvironmentObject private var settings: AppSettings

    @State private var showingAdd = false
    @State private var selectedDay: Int?
    @Namespace private var glass

    private let week: [Double] = [320, 540, 410, 760, 620, 280, 500]

    var body: some View {
        NavigationStack {
            ZStack {
                background

                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        header
                        goalCard
                        quickActions // glass pills that merge on iOS 26

                        /* The carousel uses a lazy stack
                           so off-screen cards stay cheap. */
                        carousel

                        weekCard
                    }
                    .padding(.horizontal)
                    .padding(.bottom, 24)
                }
                .scrollIndicators(.hidden)
            }
            .navigationTitle("Today")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button("Add", systemImage: "plus") { showingAdd = true }
                }
            }
            .navigationDestination(for: Workout.self) { workout in
                WorkoutDetailView(workoutID: workout.id)
            }
            .sheet(isPresented: $showingAdd) {
                AddWorkoutView { newWorkout in
                    store.add(newWorkout)
                }
                .presentationDetents([.medium, .large])
            }
        }
    }

    // MARK: - Sections

    private var background: some View {
        LinearGradient(
            colors: [.accentColor.opacity(0.35), .purple.opacity(0.25), .clear],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
        .ignoresSafeArea()
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(settings.greeting)
                    .font(.title2.bold())
                Text("You've moved **\(store.totalMinutes) minutes** today")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "bell.badge.fill")
                .symbolRenderingMode(.multicolor)
                .font(.title3)
                .accessibilityLabel("Notifications")
        }
    }

    private var goalCard: some View {
        HStack(spacing: 20) {
            ProgressRing(progress: store.progress)
                .frame(width: 112, height: 112)
            VStack(alignment: .leading, spacing: 10) {
                stat("Energy", value: store.totalCalories.formatted(.number.precision(.fractionLength(0))), unit: "kcal", color: .pink)
                stat("Time", value: "\(store.totalMinutes)", unit: "min", color: .green)
                stat("Sessions", value: String(store.workouts.count), unit: store.workouts.count == 1 ? "workout" : "workouts", color: .blue)
            }
            Spacer(minLength: 0)
        }
        .padding(18)
        .glassCard()
    }

    @ViewBuilder
    private var quickActions: some View {
        if #available(iOS 26, *) {
            GlassEffectContainer(spacing: 20) {
                HStack(spacing: 12) {
                    ForEach(Workout.Kind.allCases.prefix(4)) { kind in
                        Button {
                            start(kind)
                        } label: {
                            Image(systemName: kind.symbol)
                                .font(.title3)
                                .foregroundStyle(.white)
                                .frame(width: 56, height: 56)
                        }
                        .glassEffect(.regular.tint(.blue).interactive(), in: .circle)
                        .glassEffectID(kind.id, in: glass)
                        .accessibilityLabel("Start \(kind.title)")
                    }
                }
                .frame(maxWidth: .infinity)
            }
        } else {
            HStack(spacing: 12) {
                ForEach(Workout.Kind.allCases.prefix(4)) { kind in
                    Button { start(kind) } label: {
                        Image(systemName: kind.symbol)
                            .font(.title3)
                            .frame(width: 56, height: 56)
                            .background(.ultraThinMaterial, in: Circle())
                    }
                    .accessibilityLabel("Start \(kind.title)")
                }
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var carousel: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Recent").font(.headline)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 14) {
                    ForEach(store.workouts) { workout in
                        NavigationLink(value: workout) {
                            WorkoutCard(workout: workout)
                        }
                        .buttonStyle(PressableStyle())
                    }
                }
                .padding(.vertical, 4)
            }
            .frame(height: 170)
        }
    }

    private var weekCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("This Week").font(.headline)
                Spacer()
                if let selectedDay {
                    Text("\(week[selectedDay], specifier: "%.0f") kcal")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(.tint)
                        .transition(.opacity.combined(with: .scale))
                }
            }
            WeekChart(values: week, selected: $selectedDay)
                .frame(height: 120)
        }
        .padding(18)
        .glassCard(cornerRadius: 28)
    }

    // MARK: - Helpers

    private func stat(_ name: String, value: String, unit: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name).font(.caption).foregroundStyle(.secondary)
            (Text(value).font(.headline).foregroundColor(color) + Text(" \(unit)").font(.caption))
        }
    }

    private func start(_ kind: Workout.Kind) {
        let workout = Workout("Quick \(kind.title)", kind: kind, minutes: .random(in: 10...30), calories: 120, intensity: .easy)
        withAnimation(.bouncy) { store.add(workout) }
    }
}

struct WorkoutCard: View {
    let workout: Workout

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: workout.kind.symbol)
                    .font(.title2)
                    .foregroundStyle(workout.kind.color.gradient)
                    .frame(width: 40, height: 40)
                    .background(workout.kind.color.opacity(0.15))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                Spacer()
                if workout.isFavorite {
                    Image(systemName: "star.fill").foregroundStyle(.yellow)
                }
            }
            Spacer()
            Text(workout.title)
                .font(.headline)
                .lineLimit(1)
            Text(workout.summary)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(width: 160, height: 150, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 20)
                .fill(Color(.systemBackground))
                .shadow(color: .black.opacity(0.1), radius: 6, y: 3)
        }
        .overlay(alignment: .bottomTrailing) {
            Capsule()
                .fill(workout.kind.color)
                .frame(width: 28, height: 4)
                .padding(10)
        }
    }
}

#Preview("Today") {
    TodayView()
        .environment(WorkoutStore())
        .environmentObject(AppSettings())
}

#Preview("Card, dark", traits: .sizeThatFitsLayout) {
    WorkoutCard(workout: .samples[0])
        .padding()
        .preferredColorScheme(.dark)
}
