import SwiftUI

struct GlassDemo: View {
    @State private var taps = 0
    @Namespace private var space

    var body: some View {
        ZStack {
            LinearGradient(colors: [.orange, .pink, .purple, .blue], startPoint: .topLeading, endPoint: .bottomTrailing)
                .ignoresSafeArea()
            VStack(spacing: 22) {
                if #available(iOS 26, *) {
                    Text("New look")
                } else if #available(iOS 18.0, *) {
                    Text("Middle look")
                } else {
                    Text("Old look")
                }
                Text("Taps \(taps)").font(.title).bold().padding().frame(width: 220).glassEffect()
                HStack(spacing: 14) {
                    Text("Clear").padding().glassEffect(.clear)
                    Text("Tinted").foregroundStyle(.white).padding().glassEffect(.regular.tint(.blue).interactive())
                    Text("Card").padding().glassEffect(.regular, in: .rect(cornerRadius: 14))
                    Image(systemName: "star.fill").frame(width: 50, height: 50).glassEffect(in: .circle)
                }
                GlassEffectContainer(spacing: 30) {
                    HStack(spacing: 12) {
                        Image(systemName: "pencil").font(.title2).frame(width: 64, height: 64).glassEffect().glassEffectID("a", in: space)
                        Image(systemName: "scissors").font(.title2).frame(width: 64, height: 64).glassEffect(.regular.tint(.green))
                        Image(systemName: "trash").font(.title2).frame(width: 64, height: 64).glassEffect()
                    }
                }
                HStack(spacing: 12) {
                    Button("Glass") { taps += 1 }.buttonStyle(.glass)
                    Button("Prominent") { taps += 10 }.buttonStyle(.glassProminent)
                    Button("Bordered") { }.buttonStyle(.bordered)
                }
                Text("Material").padding().background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }
}

struct GlassApp: View {
    @State private var on = true
    @State private var level = 0.5
    @State private var sheet = false
    @State private var alert = false

    var body: some View {
        TabView {
            Tab("Home", systemImage: "house") {
                NavigationStack {
                    ScrollView {
                        VStack(spacing: 12) {
                            ForEach(0..<14) { i in
                                RoundedRectangle(cornerRadius: 20)
                                    .fill([Color.red, .orange, .green, .blue, .purple][i % 5].gradient)
                                    .frame(height: 90)
                                    .overlay { Text("Row \(i)").foregroundStyle(.white) }
                            }
                        }
                        .padding(.horizontal)
                    }
                    .navigationTitle("Library")
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) { Button("Alert") { alert = true } }
                        ToolbarItemGroup(placement: .topBarTrailing) {
                            Button("Share", systemImage: "square.and.arrow.up") { }
                            Button("Sheet", systemImage: "plus") { sheet = true }
                        }
                    }
                }
            }
            Tab("Settings", systemImage: "gear") {
                NavigationStack {
                    Form {
                        Section("Options") {
                            Toggle("Wi-Fi", isOn: $on)
                            Slider(value: $level)
                            NavigationLink("Details") { Text("Detail page").navigationTitle("Details") }
                        }
                    }
                    .navigationTitle("Settings")
                }
            }
            Tab(role: .search) { Text("Search tab") }
        }
        .sheet(isPresented: $sheet) { Text("Floating sheet").presentationDetents([.medium]) }
        .alert("Delete photo?", isPresented: $alert) {
            Button("Cancel", role: .cancel) { }
            Button("OK") { print("ok") }
        } message: { Text("This can't be undone.") }
    }
}

#Preview("Glass") { GlassDemo() }
#Preview("App") { GlassApp() }
