import SwiftUI

struct Gallery: View {
    @State private var volume = 0.4
    @State private var count = 2
    @State private var mode = "Day"
    @State private var on = true
    @State private var name = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Gallery").font(.largeTitle).fontWeight(.bold)
                    Spacer()
                    Image(systemName: "person.crop.circle.fill").font(.title).foregroundStyle(.blue)
                }
                ZStack(alignment: .bottomLeading) {
                    RoundedRectangle(cornerRadius: 20)
                        .fill(LinearGradient(colors: [.purple, .blue], startPoint: .topLeading, endPoint: .bottomTrailing))
                    VStack(alignment: .leading) {
                        Text("Featured").font(.headline)
                        Text("A card with a gradient").font(.subheadline).opacity(0.8)
                    }
                    .foregroundStyle(.white)
                    .padding()
                }
                .frame(height: 140)
                .shadow(radius: 8, y: 4)
                Picker("Mode", selection: $mode) {
                    ForEach(["Day", "Week", "Month"], id: \.self) { Text($0) }
                }
                .pickerStyle(.segmented)
                Slider(value: $volume)
                ProgressView(value: volume)
                Toggle("Notifications", isOn: $on)
                Stepper("Count: \(count)", value: $count, in: 0...5)
                TextField("Your name", text: $name).textFieldStyle(.roundedBorder)
                HStack(spacing: 12) {
                    Button("Bordered") { print("bordered", count) }.buttonStyle(.bordered)
                    Button("Prominent") { count += 1 }.buttonStyle(.borderedProminent)
                    Circle().trim(from: 0, to: 0.7).stroke(.green, style: StrokeStyle(lineWidth: 5, lineCap: .round)).frame(width: 34, height: 34)
                    Circle().fill(.orange).frame(width: 34, height: 34)
                    Star().fill(.yellow).frame(width: 34, height: 34)
                }
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                    ForEach(0..<6) { i in
                        Text("\(i)")
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(Color.teal.opacity(0.2))
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }
            }
            .padding()
        }
    }
}

struct Star: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let center = CGPoint(x: rect.midX, y: rect.midY)
        for i in 0..<10 {
            let radius = i % 2 == 0 ? rect.width / 2 : rect.width / 4.5
            let angle = Double(i) * .pi / 5 - .pi / 2
            let point = CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
            if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        path.closeSubpath()
        return path
    }
}

struct Tabs: View {
    @State private var tab = 0
    var body: some View {
        TabView(selection: $tab) {
            NavigationStack {
                List(1..<4, id: \.self) { i in
                    NavigationLink("Item \(i)") { Text("Detail \(i)").navigationTitle("Item \(i)") }
                }
                .navigationTitle("Home")
            }
            .tabItem { Label("Home", systemImage: "house.fill") }.tag(0)
            ZStack {
                Color.indigo.ignoresSafeArea()
                Text("Profile").foregroundStyle(.white)
            }
            .tabItem { Label("Profile", systemImage: "person") }.tag(1)
        }
    }
}

#Preview("Gallery") { Gallery() }
#Preview("Tabs") { Tabs() }
