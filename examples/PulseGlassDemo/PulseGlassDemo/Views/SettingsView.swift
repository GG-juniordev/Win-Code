import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var settings: AppSettings
    @Environment(WorkoutStore.self) private var store
    @State private var showingAbout = false

    var body: some View {
        // Bindable gives two-way access to an @Observable object.
        @Bindable var store = store

        NavigationStack {
            Form {
                Section("Profile") {
                    LabeledContent("Name") {
                        TextField("Name", text: $settings.username)
                            .multilineTextAlignment(.trailing)
                    }
                    Toggle(isOn: $settings.notificationsEnabled) {
                        Label("Notifications", systemImage: settings.notificationsEnabled ? "bell.fill" : "bell.slash")
                    }
                }

                Section("Goal") {
                    Slider(value: $store.dailyGoal, in: 300...3000, step: 100)
                    LabeledContent("Daily goal", value: "\(Int(store.dailyGoal)) kcal")
                    ProgressView(value: store.progress) {
                        Text("Progress")
                    } currentValueLabel: {
                        Text(store.progress.formatted(.percent.precision(.fractionLength(0))))
                    }
                }

                Section("Accent") {
                    HStack(spacing: 16) {
                        ForEach(AppSettings.Accent.allCases) { accent in
                            AccentDot(color: accent.color, isSelected: settings.accent == accent) {
                                settings.accent = accent
                            }
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 4)
                }

                Section("Sound") {
                    HStack {
                        Image(systemName: "speaker.fill")
                        Slider(value: $settings.volume)
                        Image(systemName: "speaker.wave.3.fill")
                    }
                    .foregroundStyle(.secondary)
                    .disabled(!settings.notificationsEnabled)
                }

                Button("About PulseGlass") { showingAbout.toggle() }
            }
            .navigationTitle("Settings")
            .sheet(isPresented: $showingAbout) { AboutView(lastAction: store.lastAction) }
        }
    }
}

private struct AccentDot: View {
    let color: Color
    let isSelected: Bool
    let select: () -> Void

    var body: some View {
        Button(action: select) {
            Circle()
                .fill(color)
                .frame(width: 32, height: 32)
                .overlay {
                    if isSelected {
                        Image(systemName: "checkmark")
                            .font(.caption.bold())
                            .foregroundStyle(.white)
                    }
                }
                .if(isSelected) { $0.padding(4).overlay(Circle().strokeBorder(color, lineWidth: 2)) }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(color.description)
    }
}

private struct AboutView: View {
    let lastAction: String
    @Environment(\.dismiss) var dismiss
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "waveform.path.ecg")
                .font(.system(size: 64))
                .foregroundStyle(
                    LinearGradient(colors: [.pink, .purple], startPoint: .top, endPoint: .bottom)
                )
            Text("PulseGlass").font(.title.bold())
            Text("Last action: \(lastAction)\nAppearance: \(scheme == .dark ? "Dark" : "Light")")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("Done") { dismiss() }
                .buttonStyle(.bordered)
        }
        .padding(32)
        .presentationDetents([.height(340)])
        .presentationDragIndicator(.visible)
    }
}

#Preview {
    SettingsView()
        .environment(WorkoutStore())
        .environmentObject(AppSettings())
}
