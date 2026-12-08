import SwiftUI

/// A ticket with a notch on each side.
struct TicketShape: Shape {
    var notch: CGFloat = 12
    var position: CGFloat = 0.62

    var animatableData: CGFloat {
        get { position }
        set { position = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let y = rect.minY + rect.height * position
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: y - notch))
        path.addArc(center: CGPoint(x: rect.maxX, y: y), radius: notch, startAngle: .degrees(270), endAngle: .degrees(90), clockwise: true)
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: y + notch))
        path.addArc(center: CGPoint(x: rect.minX, y: y), radius: notch, startAngle: .degrees(90), endAngle: .degrees(270), clockwise: true)
        path.closeSubpath()
        return path
    }
}

/// Spending per category, drawn by hand.
struct SpendingChart: View {
    let items: [(category: Stop.Category, amount: Decimal)]

    private var highest: Double { max(1, items.map { NSDecimalNumber(decimal: $0.amount).doubleValue }.max() ?? 1) }

    var body: some View {
        Canvas { context, size in
            let gap: CGFloat = 14
            let width = (size.width - gap * CGFloat(items.count - 1)) / CGFloat(items.count)
            for (index, item) in items.enumerated() {
                let value = NSDecimalNumber(decimal: item.amount).doubleValue
                let height = max(4, (size.height - 24) * value / highest)
                let rect = CGRect(x: CGFloat(index) * (width + gap), y: size.height - 24 - height, width: width, height: height)
                context.fill(Path(roundedRect: rect, cornerRadius: 8), with: .color(item.category.color))
                context.draw(Text(item.amount, format: .number).font(.caption2), at: CGPoint(x: rect.midX, y: size.height - 10))
            }
            var line = Path()
            line.move(to: CGPoint(x: 0, y: size.height - 22))
            line.addLine(to: CGPoint(x: size.width, y: size.height - 22))
            context.stroke(line, with: .color(.secondary), lineWidth: 1)
        }
        .accessibilityLabel("Spending by category")
    }
}

struct StarRating: View {
    @Binding var rating: Int?

    var body: some View {
        HStack(spacing: 4) {
            ForEach(1..<6) { star in
                Image(systemName: star <= rating ?? 0 ? "star.fill" : "star")
                    .foregroundStyle(star <= rating ?? 0 ? .yellow : .secondary)
                    .onTapGesture { withAnimation(.bouncy) { rating = rating == star ? nil : star } }
                    .accessibilityLabel("\(star) stars")
            }
        }
    }
}
