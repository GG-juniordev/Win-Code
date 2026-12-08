import SwiftUI

enum Route: Hashable {
    case trip(Trip.ID)
    case day(trip: Trip.ID, day: Int)
}

struct RootView: View {
    @SceneStorage("tab") private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            Tab("Trips", systemImage: "airplane", value: 0) { TripsView() }
            Tab("Spending", systemImage: "chart.bar.fill", value: 1) { SpendingView() }
            Tab("Pro", systemImage: "crown", value: 2) { ProView() }
        }
        .tint(.teal)
    }
}

struct TripsView: View {
    @Environment(TripLibrary.self) private var library
    @State private var path: [Route] = []
    @State private var query = ""
    @State private var showsNew = false
    @State private var cardHeight: CGFloat = 0

    private var results: [Trip] {
        query.isEmpty ? library.sorted : library.sorted.filter { $0.city.localizedStandardContains(query) || $0.country.localizedStandardContains(query) }
    }

    var body: some View {
        @Bindable var library = library
        NavigationStack(path: $path) {
            PhaseView(phase: library.phase, retry: library.load) {
                ScrollView {
                    LazyVStack(spacing: 16) {
                        if let next = library.next, query.isEmpty {
                            CountdownCard(trip: next)
                        }
                        ForEach(results) { trip in
                            NavigationLink(value: Route.trip(trip.id)) {
                                TripCard(trip: trip).reportHeight { cardHeight = $0 }
                            }
                            .buttonStyle(.plain)
                            .contextMenu {
                                Button("Delete", systemImage: "trash", role: .destructive) {
                                    withAnimation { library.trips.removeAll { $0.id == trip.id } }
                                }
                            }
                        }
                        if results.isEmpty { ContentUnavailableView.search(text: query) }
                        Text(cardHeight > 40 ? "Cards measured" : "Cards not measured").font(.caption2).foregroundStyle(.tertiary)
                    }
                    .padding()
                }
            }
            .navigationTitle("Atlas")
            .searchable(text: $query, prompt: "City or country")
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .trip(let id):
                    if let trip = library.binding(for: id) { TripDetailView(trip: trip) }
                case let .day(id, day):
                    if let trip = library.trips.first(where: { $0.id == id }) { DayView(trip: trip, day: day, path: $path) }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Picker("Sort", selection: $library.sort) {
                            ForEach(TripLibrary.Sort.allCases) { Text($0.rawValue).tag($0) }
                        }
                    } label: {
                        Label("Sort", systemImage: "arrow.up.arrow.down")
                    }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button("New Trip", systemImage: "plus") { showsNew = true }
                }
            }
            .sheet(isPresented: $showsNew) { NewTripView { library.trips.append($0) } }
        }
    }
}

struct TripCard: View {
    let trip: Trip

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(trip.flag).font(.largeTitle)
                VStack(alignment: .leading) {
                    Text(trip.city).font(.title2.bold())
                    Text(trip.country).foregroundStyle(.secondary)
                }
                Spacer()
                Text(trip.budget, format: .currency(code: "EUR").precision(.fractionLength(0))).font(.headline)
            }
            Divider()
            ViewThatFits {
                HStack {
                    dates
                    Spacer()
                    Text("^[\(trip.stops.count) stop](inflect: true)")
                }
                dates
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .padding(18)
        .background(Color(.secondarySystemBackground), in: TicketShape())
        .contentShape(.rect)
    }

    private var dates: some View {
        Label("\(trip.days) days", systemImage: "calendar")
    }
}

/// Counts down live to the next trip.
struct CountdownCard: View {
    let trip: Trip

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let left = max(0, Int(trip.start.timeIntervalSince(context.date)))
            VStack(alignment: .leading, spacing: 8) {
                Text("Next up: \(trip.city)").font(.headline)
                HStack(spacing: 10) {
                    unit(left / 86_400, "days")
                    unit(left % 86_400 / 3600, "hours")
                    unit(left % 3600 / 60, "min")
                    unit(left % 60, "sec")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(18)
            .background(LinearGradient(colors: [.teal, .blue], startPoint: .topLeading, endPoint: .bottomTrailing), in: .rect(cornerRadius: 24))
            .foregroundStyle(.white)
        }
    }

    private func unit(_ value: Int, _ name: String) -> some View {
        VStack {
            Text(value, format: .number.grouping(.never)).font(.title2.monospacedDigit().bold()).contentTransition(.numericText())
            Text(name).font(.caption2)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(.white.opacity(0.18), in: .rect(cornerRadius: 12))
    }
}

#Preview {
    let library = TripLibrary()
    RootView()
        .environment(library)
        .environment(ProStore())
        .task { await library.load() }
}
