import SwiftUI

/// Liquid Glass on iOS 26, a frosted material on older versions.
struct GlassCard<S: Shape>: ViewModifier {
    var tint: Color?
    var shape: S

    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content
                .glassEffect(tint.map { .regular.tint($0.opacity(0.35)) } ?? .regular, in: shape)
        } else {
            content
                .background(.ultraThinMaterial, in: shape)
                .overlay {
                    shape.stroke(.white.opacity(0.25), lineWidth: 1)
                }
                .shadow(color: .black.opacity(0.12), radius: 10, x: 0, y: 6)
        }
    }
}

struct PressableStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .opacity(configuration.isPressed ? 0.8 : 1)
            .animation(.spring(response: 0.3, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

extension View {
    func glassCard(tint: Color? = nil, cornerRadius: CGFloat = 24) -> some View {
        modifier(GlassCard(tint: tint, shape: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)))
    }

    /// Applies a transform only when the condition is true.
    @ViewBuilder
    func `if`<Transformed: View>(_ condition: Bool, transform: (Self) -> Transformed) -> some View {
        if condition {
            transform(self)
        } else {
            self
        }
    }
}

struct ProminentAction: View {
    let title: LocalizedStringKey
    var systemImage: String = "plus"
    let action: () -> Void

    var body: some View {
        if #available(iOS 26, *) {
            Button(action: action) { label }
                .buttonStyle(.glassProminent)
                .controlSize(.large)
        } else {
            Button(action: action) { label }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
    }

    private var label: some View {
        Label(title, systemImage: systemImage)
            .fontWeight(.semibold)
            .frame(maxWidth: .infinity)
    }
}
