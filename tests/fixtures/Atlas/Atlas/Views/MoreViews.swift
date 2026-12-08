import StoreKit
import SwiftUI

struct SpendingView: View {
    @Environment(TripLibrary.self) private var library
    private let columns = [GridItem(.flexible()), GridItem(.flexible())]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    SpendingChart(items: library.spending).frame(height: 190)
                    LazyVGrid(columns: columns, spacing: 14) {
                        ForEach(library.spending, id: \.category) { item in
                            VStack(alignment: .leading, spacing: 6) {
                                Image(systemName: item.category.symbol).foregroundStyle(item.category.color)
                                Text(item.category.title).font(.headline)
                                Text(item.amount, format: .currency(code: "EUR")).foregroundStyle(.secondary)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding()
                            .background(.thinMaterial, in: .rect(cornerRadius: 18))
                        }
                    }
                    ComfortEditor()
                }
                .padding()
            }
            .navigationTitle("Spending")
            .safeAreaInset(edge: .bottom) {
                Text("Total \(library.spending.map(\.amount).reduce(0, +), format: .currency(code: "EUR"))")
                    .font(.headline)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity)
                    .background(.bar)
            }
        }
    }
}

struct ComfortEditor: View {
    @Environment(TripLibrary.self) private var library

    var body: some View {
        @Bindable var library = library
        VStack(alignment: .leading) {
            Text(library.comfort.summary).font(.headline)
            HStack {
                Button("Slower") { library.comfort.pace -= 4 }
                Button("Faster") { library.comfort.pace += 4 }
            }
            .buttonStyle(.bordered)
            Stepper("Travelers", value: $library.comfort.travelers, in: 1...8)
        }
    }
}

struct NewTripView: View {
    var onSave: (Trip) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var city = ""
    @State private var start = Date.now
    @State private var days = 3
    @State private var budget = 600.0
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                TextField("City", text: $city).focused($focused)
                DatePicker("Start", selection: $start, displayedComponents: .date)
                Stepper("^[\(days) day](inflect: true)", value: $days, in: 1...30)
                Section {
                    Slider(value: $budget, in: 100...5000, step: 100)
                } header: {
                    Text("Budget")
                } footer: {
                    Text("About \(budget / Double(days), format: .currency(code: "EUR").precision(.fractionLength(0))) per day")
                }
            }
            .navigationTitle("New Trip")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onSave(Trip(id: UUID().uuidString, city: city, country: "Somewhere", flag: "🧭", start: start, days: days, budget: Decimal(budget), location: .init(latitude: 0, longitude: 0), stops: []))
                        dismiss()
                    }
                    .disabled(city.isEmpty)
                }
            }
            .onAppear { focused = true }
        }
        .presentationDetents([.medium, .large])
    }
}

struct ProView: View {
    @Environment(ProStore.self) private var pro

    var body: some View {
        VStack(spacing: 18) {
            Image(systemName: "crown.fill")
                .font(.system(size: 64))
                .foregroundStyle(Color.yellow.gradient)
                .phaseAnimator([1.0, 1.15]) { view, scale in
                    view.scaleEffect(scale)
                } animation: { _ in .easeInOut(duration: 0.8) }
            Text(pro.isPro ? "You have Atlas Pro" : "Atlas Pro").font(.title.bold())
            if !pro.isPro {
                Button(pro.product.map { "Unlock for \($0.displayPrice)" } ?? "Unavailable") { Task { await pro.buy() } }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(pro.product == nil)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task { await pro.refresh() }
    }
}

#Preview("Spending") {
    let library = TripLibrary()
    SpendingView().environment(library).task { await library.load() }
}

#Preview("New trip") { NewTripView { print($0.city) } }
