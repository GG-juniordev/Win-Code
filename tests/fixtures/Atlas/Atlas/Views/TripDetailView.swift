import SwiftUI

struct TripDetailView: View {
    @Binding var trip: Trip
    @State private var rate: Double?
    @State private var filter: Stop.Category?
    @State private var drag: CGSize = .zero

    private let milan = Coordinate(latitude: 45.46, longitude: 9.19)

    var body: some View {
        List {
            Section {
                postcard
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                LabeledContent("Rating") { StarRating(rating: $trip.rating) }
                LabeledContent("Spent", value: trip.spent, format: .currency(code: "EUR"))
                Gauge(value: trip.progress) {
                    Text("Progress")
                } currentValueLabel: {
                    Text(trip.progress, format: .percent.precision(.fractionLength(0)))
                }
                if let rate {
                    LabeledContent("Live rate", value: rate.formatted(.number.precision(.fractionLength(1))))
                }
            }

            Section("Filter") {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(Stop.Category.allCases) { category in
                            Button {
                                filter = filter == category ? nil : category
                            } label: {
                                Label(category.title, systemImage: category.symbol)
                            }
                            .buttonStyle(.bordered)
                            .tint(filter == category ? category.color : .gray)
                        }
                    }
                }
            }

            ForEach(trip.byDay, id: \.day) { group in
                let stops = group.stops.filter { filter == nil || $0.category == filter }
                if !stops.isEmpty {
                    Section("Day \(group.day)") {
                        ForEach(stops) { stop in
                            Toggle(isOn: done(stop)) {
                                VStack(alignment: .leading) {
                                    Text(stop.name).strikethrough(stop.isDone)
                                    if stop.cost > 0 {
                                        Text(stop.cost, format: .currency(code: "EUR")).font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .toggleStyle(CheckToggleStyle())
                        }
                        NavigationLink("Plan day \(group.day)", value: Route.day(trip: trip.id, day: group.day))
                    }
                }
            }
        }
        .tripAccent(.green)
        .navigationTitle(trip.city)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: trip.id) {
            for await value in TripService.shared.rates(for: trip.country == "Japan" ? "JPY" : "USD") { rate = value }
        }
    }

    private var postcard: some View {
        ZStack(alignment: .bottomLeading) {
            RoundedRectangle(cornerRadius: 24).fill(Color.teal.gradient)
            Text(trip.flag)
                .font(.system(size: 96))
                .rotationEffect(.degrees(Double(drag.width) / 8))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            Text("\(milan.distance(to: trip.location), specifier: "%.0f") km from Milan")
                .font(.caption.bold())
                .foregroundStyle(.white)
                .padding(12)
        }
        .frame(height: 170)
        .offset(drag)
        .gesture(
            DragGesture()
                .onChanged { drag = $0.translation }
                .onEnded { _ in withAnimation(.spring(duration: 0.4, bounce: 0.5)) { drag = .zero } }
        )
    }

    private func done(_ stop: Stop) -> Binding<Bool> {
        Binding { trip[stop: stop.id]?.isDone ?? false } set: { trip[stop: stop.id]?.isDone = $0 }
    }
}

struct DayView: View {
    let trip: Trip
    let day: Int
    @Binding var path: [Route]

    private var stops: [Stop] { trip.byDay.first { $0.day == day }?.stops ?? [] }

    var body: some View {
        VStack(spacing: 20) {
            ForEach(Array(stops.enumerated()), id: \.element.id) { index, stop in
                HStack {
                    Text("\(index + 1)")
                        .font(.title.bold())
                        .frame(width: 44, height: 44)
                        .background(stop.category.color.opacity(0.2), in: .circle)
                    Text(stop.name)
                    Spacer()
                }
            }
            Spacer()
            Button("Back to All Trips") { path.removeAll() }.buttonStyle(.borderedProminent)
        }
        .padding()
        .navigationTitle("Day \(day)")
    }
}
