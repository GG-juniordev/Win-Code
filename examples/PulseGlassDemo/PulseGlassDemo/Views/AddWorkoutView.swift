import SwiftUI

struct AddWorkoutView: View {
    var onSave: (Workout) -> Void

    @Environment(\.dismiss) private var dismiss
    @FocusState private var titleFocused: Bool
    @State private var title = ""
    @State private var kind: Workout.Kind = .run
    @State private var minutes = 30.0
    @State private var intensity = 2

    private var canSave: Bool { title.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3 }

    var body: some View {
        NavigationStack {
            Form {
                Section("Details") {
                    TextField("Title", text: $title)
                        .focused($titleFocused)
                        .submitLabel(.done)
                        .onSubmit(save)
                    Picker("Activity", selection: $kind) {
                        ForEach(Workout.Kind.allCases) { Text($0.title).tag($0) }
                    }
                }
                Section {
                    VStack(alignment: .leading) {
                        Text("Duration: \(Int(minutes)) min")
                        Slider(value: $minutes, in: 5...120, step: 5) {
                            Text("Duration")
                        } minimumValueLabel: {
                            Text("5")
                        } maximumValueLabel: {
                            Text("120")
                        }
                    }
                    Stepper("Intensity \(intensity)", value: $intensity, in: 1...3)
                } header: {
                    Text("Effort")
                } footer: {
                    if !canSave {
                        Text("Give your workout a title with at least 3 letters.")
                    }
                }
            }
            .navigationTitle("New Workout")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(!canSave)
                }
            }
            .onAppear { titleFocused = true }
        }
    }

    private func save() {
        guard canSave else { return }
        let level = Workout.Intensity(rawValue: intensity) ?? .moderate
        onSave(Workout(title, kind: kind, minutes: Int(minutes), calories: minutes * 8.5, intensity: level))
        dismiss()
    }
}

#Preview {
    AddWorkoutView { print("Saved", $0.title) }
}
