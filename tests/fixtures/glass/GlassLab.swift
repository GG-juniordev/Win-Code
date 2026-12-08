import SwiftUI

// Reference sheet for WinCode's Liquid Glass. The same views run in the iOS simulator and in the preview engine,
// so their pixels can be compared. Every page is 402 × 874 points.

let labBackdrops: [Color] = [
    Color(red: 1, green: 1, blue: 1), Color(red: 0.75, green: 0.75, blue: 0.75), Color(red: 0.5, green: 0.5, blue: 0.5), Color(red: 0.25, green: 0.25, blue: 0.25),
    Color(red: 0, green: 0, blue: 0), Color(red: 1, green: 0.2, blue: 0.2), Color(red: 0.2, green: 0.7, blue: 0.3), Color(red: 0.2, green: 0.4, blue: 1),
    Color(red: 1, green: 0.8, blue: 0.2), Color(red: 0.95, green: 0.8, blue: 0.97)
]

/// One glass shape on each backdrop colour, two across.
struct LabGrid<Content: View>: View {
    @ViewBuilder var cell: () -> Content
    var body: some View {
        VStack(spacing: 0) {
            ForEach(0..<5, id: \.self) { row in
                HStack(spacing: 0) {
                    ForEach(0..<2, id: \.self) { column in
                        ZStack {
                            labBackdrops[row * 2 + column]
                            cell()
                        }
                        .frame(width: 201, height: 874 / 5)
                    }
                }
            }
        }
        .ignoresSafeArea()
    }
}

struct LabRegular: View {
    var body: some View {
        LabGrid {
            VStack(spacing: 14) {
                Color.clear.frame(width: 150, height: 80).glassEffect(.regular, in: .rect(cornerRadius: 24))
                Color.clear.frame(width: 90, height: 40).glassEffect()
            }
        }
    }
}

struct LabClear: View {
    var body: some View {
        LabGrid {
            VStack(spacing: 14) {
                Color.clear.frame(width: 150, height: 80).glassEffect(.clear, in: .rect(cornerRadius: 24))
                Color.clear.frame(width: 90, height: 40).glassEffect(.clear)
            }
        }
    }
}

struct LabTints: View {
    let tints: [Color] = [.blue, .red, .green, .orange, .purple, .black, .white, .blue.opacity(0.35)]
    let rows = [0, 2, 4]
    var body: some View {
        VStack(spacing: 0) {
            ForEach(rows, id: \.self) { row in
                ZStack {
                    labBackdrops[row]
                    VStack(spacing: 24) {
                        HStack(spacing: 24) { ForEach(0..<4, id: \.self) { i in dot(tints[i]) } }
                        HStack(spacing: 24) { ForEach(4..<8, id: \.self) { i in dot(tints[i]) } }
                    }
                }
                .frame(width: 402, height: 874 / 3)
            }
        }
        .ignoresSafeArea()
    }
    func dot(_ tint: Color) -> some View { Color.clear.frame(width: 64, height: 64).glassEffect(.regular.tint(tint), in: .circle) }
}

/// Pairs of shapes at growing distances, to see when they reach for each other and join.
struct LabMerge: View {
    let near: [CGFloat] = [2, 4, 6, 8, 10, 12, 16, 20]
    let far: [CGFloat] = [4, 8, 12, 16, 20, 24, 32, 40]
    var body: some View {
        ZStack {
            Color(red: 0.95, green: 0.8, blue: 0.97)
            HStack(spacing: 0) {
                column(near, spacing: 20)
                column(far, spacing: 40)
            }
        }
        .frame(width: 402, height: 874)
        .ignoresSafeArea()
    }
    func column(_ gaps: [CGFloat], spacing: CGFloat) -> some View {
        VStack(spacing: 0) {
            ForEach(gaps, id: \.self) { gap in
                GlassEffectContainer(spacing: spacing) {
                    HStack(spacing: gap) {
                        Color.clear.frame(width: 56, height: 56).glassEffect(.regular.tint(.blue), in: .circle)
                        Color.clear.frame(width: 56, height: 56).glassEffect(.regular.tint(.blue), in: .circle)
                    }
                }
                .frame(width: 201, height: 100)
            }
        }
    }
}

/// Stripes, an edge and text behind glass, for blur and bending.
struct LabLens: View {
    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                HStack(spacing: 0) { ForEach(0..<50, id: \.self) { i in (i % 2 == 0 ? Color.black : Color.white).frame(width: 8.04, height: 290) } }
                HStack(spacing: 0) { Color.black.frame(width: 201, height: 290); Color.white.frame(width: 201, height: 290) }
                VStack(spacing: 0) { Color(red: 1, green: 0.2, blue: 0.2).frame(width: 402, height: 147); Color(red: 0.2, green: 0.4, blue: 1).frame(width: 402, height: 147) }
            }
            VStack(spacing: 0) {
                ForEach(0..<3, id: \.self) { _ in
                    HStack(spacing: 26) {
                        Color.clear.frame(width: 160, height: 120).glassEffect(.regular, in: .rect(cornerRadius: 30))
                        Color.clear.frame(width: 160, height: 120).glassEffect(.clear, in: .rect(cornerRadius: 30))
                    }
                    .frame(width: 402, height: 291)
                }
            }
        }
        .frame(width: 402, height: 874)
        .ignoresSafeArea()
    }
}

struct LabButtons: View {
    @State private var on = true
    @State private var level = 0.6
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.6, green: 0.8, blue: 1), Color(red: 0.95, green: 0.8, blue: 0.97)], startPoint: .top, endPoint: .bottom)
            VStack(spacing: 26) {
                Button("Glass") { }.buttonStyle(.glass)
                Button("Prominent") { }.buttonStyle(.glassProminent)
                Button("Large Glass") { }.buttonStyle(.glass).controlSize(.large)
                Button("Large Prominent") { }.buttonStyle(.glassProminent).controlSize(.large)
                Button("Bordered") { }.buttonStyle(.bordered)
                Button("Bordered Prominent") { }.buttonStyle(.borderedProminent)
                Button("Red") { }.buttonStyle(.glassProminent).tint(.red)
                Toggle("Toggle", isOn: $on)
                Slider(value: $level)
                Text("Regular card").font(.headline).padding(24).frame(maxWidth: .infinity).glassEffect(.regular, in: .rect(cornerRadius: 28))
                Text("Clear card").font(.headline).padding(24).frame(maxWidth: .infinity).glassEffect(.clear, in: .rect(cornerRadius: 28))
            }
            .padding(30)
        }
        .frame(width: 402, height: 874)
        .ignoresSafeArea()
    }
}

struct LabBars: View {
    @State private var query = ""
    var body: some View {
        TabView {
            Tab("Home", systemImage: "house") {
                NavigationStack {
                    ScrollView {
                        VStack(spacing: 0) { ForEach(0..<10, id: \.self) { i in labBackdrops[i].frame(height: 110) } }
                    }
                    .navigationTitle("Bars")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) { Button("Edit") { } }
                        ToolbarItem(placement: .topBarTrailing) { Button("Add", systemImage: "plus") { } }
                    }
                }
            }
            Tab("Star", systemImage: "star") { Text("Star") }
            Tab("Gear", systemImage: "gearshape") { Text("Gear") }
        }
    }
}

#Preview("regular") { LabRegular() }
#Preview("clear") { LabClear() }
#Preview("tints") { LabTints() }
#Preview("merge") { LabMerge() }
#Preview("lens") { LabLens() }
#Preview("buttons") { LabButtons() }
#Preview("bars") { LabBars() }
