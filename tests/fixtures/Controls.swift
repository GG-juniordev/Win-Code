import SwiftUI

enum Seat: String, CaseIterable, Identifiable {
    case window = "Window", middle = "Middle", aisle = "Aisle"
    var id: Self { self }
}

/// Every standard control in a form, with labels long enough to crowd them.
struct ControlsView: View {
    @State private var start = Date(timeIntervalSince1970: 1_796_810_460)
    @State private var days = 3
    @State private var nights = 12
    @State private var alerts = true
    @State private var budget = 600.0
    @State private var volume = 0.4
    @State private var seat = Seat.window
    @State private var accent = Color.blue
    @State private var editing = false
    @State private var asking = false
    @State private var choosing = false
    @State private var sheet = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Row controls") {
                    DatePicker("Start", selection: $start, displayedComponents: .date)
                    DatePicker("Departure", selection: $start, in: Date(timeIntervalSince1970: 1_796_400_000)..., displayedComponents: [.date, .hourAndMinute])
                    DatePicker("Alarm", selection: $start, displayedComponents: .hourAndMinute)
                    Stepper("\(days) days", value: $days, in: 1...30)
                    Stepper("Number of nights in the mountain hut: \(nights)", value: $nights, in: 1...30)
                    Toggle("Notify me when the price of this trip changes", isOn: $alerts)
                    Picker("Seat", selection: $seat) { ForEach(Seat.allCases) { Text($0.rawValue).tag($0) } }
                    ColorPicker("Accent", selection: $accent)
                    HStack { Text("Hut"); Spacer(); Stepper("Beds", value: $days, in: 1...30).labelsHidden() }
                }
                Section("Full width") {
                    Picker("Seat", selection: $seat) { ForEach(Seat.allCases) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented)
                    Slider(value: $budget, in: 100...5000, step: 100) { editing = $0 }
                    Slider(value: $volume) { Text("Volume") } minimumValueLabel: { Text("0") } maximumValueLabel: { Text("10") }
                    Text("\(Int(budget)) euros, volume \(volume, specifier: "%.2f")\(editing ? ", editing" : "")")
                }
                Section("Presentations") {
                    Button("Alert") { asking = true }
                    Button("Options") { choosing = true }
                    Button("Sheet") { sheet = true }
                    Menu("Menu") { Button("Copy", systemImage: "doc.on.doc") {}; Button("Delete", systemImage: "trash", role: .destructive) {} }
                    Text("Hold me").contextMenu { Button("Share", systemImage: "square.and.arrow.up") {} }
                }
            }
            .navigationTitle("Controls")
        }
        .tint(accent)
        .alert("Cancel this trip?", isPresented: $asking) {
            Button("Keep", role: .cancel) {}
            Button("Cancel Trip", role: .destructive) {}
        } message: { Text("You can't undo this.") }
        .confirmationDialog("Change booking", isPresented: $choosing, titleVisibility: .visible) {
            Button("Move Dates") {}
            Button("Delete", role: .destructive) {}
            Button("Back", role: .cancel) {}
        }
        .sheet(isPresented: $sheet) { Text("Half a sheet").presentationDetents([.medium, .large]) }
    }
}

struct WheelsView: View {
    @State private var when = Date(timeIntervalSince1970: 1_796_810_460)
    @State private var seat = Seat.middle
    @State private var size = 7

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                DatePicker("Day", selection: $when, displayedComponents: .date).datePickerStyle(.wheel).labelsHidden()
                DatePicker("Both", selection: $when).datePickerStyle(.wheel).labelsHidden()
                Picker("Size", selection: $size) { ForEach(1..<40) { Text("Size \($0)") } }.pickerStyle(.wheel)
                Text("Chosen \(size)")
                DatePicker("Calendar", selection: $when).datePickerStyle(.graphical)
            }
            .padding()
        }
    }
}

#Preview("Controls") { ControlsView() }
#Preview("Wheels") { WheelsView() }
