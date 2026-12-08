import SwiftUI

struct ProgressRing: View {
    var progress: Double
    var lineWidth: CGFloat = 14
    var gradient = Gradient(colors: [.pink, .orange, .yellow, .pink])

    var body: some View {
        ZStack {
            Circle()
                .stroke(.quaternary, lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: progress)
                .stroke(
                    AngularGradient(gradient: gradient, center: .center),
                    style: StrokeStyle(lineWidth: lineWidth, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.6), value: progress)
            VStack(spacing: 2) {
                Text(progress, format: .percent.precision(.fractionLength(0)))
                    .font(.system(.title, design: .rounded, weight: .bold))
                    .contentTransition(.numericText())
                Text("of goal")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Daily goal")
        .accessibilityValue(Text(progress, format: .percent))
    }
}

/// Small bars for the week, drawn with a GeometryReader.
struct WeekChart: View {
    let values: [Double]
    @Binding var selected: Int?

    private let days = ["M", "T", "W", "T", "F", "S", "S"]

    var body: some View {
        GeometryReader { proxy in
            let top = values.max() ?? 1
            HStack(alignment: .bottom, spacing: 8) {
                ForEach(Array(values.enumerated()), id: \.offset) { index, value in
                    VStack(spacing: 4) {
                        Spacer(minLength: 0)
                        RoundedRectangle(cornerRadius: 5)
                            .fill(selected == index ? AnyShapeStyle(.tint) : AnyShapeStyle(.tint.opacity(0.35)))
                            .frame(height: max(6, (proxy.size.height - 20) * value / top))
                        Text(days[index])
                            .font(.caption2)
                            .foregroundStyle(selected == index ? .primary : .secondary)
                    }
                    .contentShape(.rect)
                    .onTapGesture {
                        withAnimation(.snappy) {
                            selected = selected == index ? nil : index
                        }
                    }
                }
            }
        }
    }
}

#Preview("Ring", traits: .sizeThatFitsLayout) {
    ProgressRing(progress: 0.72)
        .frame(width: 160, height: 160)
        .padding()
}

#Preview("Chart") {
    @Previewable @State var selected: Int? = 2
    WeekChart(values: [3, 5, 2, 8, 6, 4, 7], selected: $selected)
        .frame(height: 140)
        .padding()
}
