import SwiftUI

struct HeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

private struct AccentKey: EnvironmentKey {
    static let defaultValue: Color = .teal
}

extension EnvironmentValues {
    var tripAccent: Color {
        get { self[AccentKey.self] }
        set { self[AccentKey.self] = newValue }
    }
}

extension View {
    func tripAccent(_ color: Color) -> some View { environment(\.tripAccent, color) }

    func reportHeight(_ action: @escaping (CGFloat) -> Void) -> some View {
        background {
            GeometryReader { proxy in
                Color.clear.preference(key: HeightKey.self, value: proxy.size.height)
            }
        }
        .onPreferenceChange(HeightKey.self, perform: action)
    }
}

struct CheckToggleStyle: ToggleStyle {
    @Environment(\.tripAccent) private var accent

    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(spacing: 10) {
                Image(systemName: configuration.isOn ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(configuration.isOn ? accent : .secondary)
                configuration.label
            }
        }
        .buttonStyle(.plain)
    }
}

/// Shows progress, a failure or the content, depending on the phase.
struct PhaseView<Content: View>: View {
    let phase: TripLibrary.Phase
    let retry: () async -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        switch phase {
        case .loading:
            ProgressView("Packing bags…").frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            ContentUnavailableView {
                Label("No Trips", systemImage: "wifi.slash")
            } description: {
                Text(message)
            } actions: {
                Button("Try Again") { Task { await retry() } }
            }
        case .loaded:
            content()
        }
    }
}
