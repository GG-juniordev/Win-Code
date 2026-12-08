import SwiftUI

// Everyday SwiftUI patterns. This file must type-check with swiftc and render in previews.

@Observable
final class Store {
    var recipes: [Recipe] = Recipe.all
    var favorites: Set<UUID> = []
    var favoriteCount: Int { favorites.count }

    func toggle(_ recipe: Recipe) {
        if favorites.contains(recipe.id) { favorites.remove(recipe.id) } else { favorites.insert(recipe.id) }
    }
}

struct Recipe: Identifiable, Hashable {
    enum Kind: String, CaseIterable, Identifiable {
        case breakfast, lunch, dinner
        var id: Self { self }
        var icon: String {
            switch self {
            case .breakfast: "sunrise"
            case .lunch: "sun.max"
            case .dinner: "moon.stars"
            }
        }
        var color: Color { self == .breakfast ? .orange : self == .lunch ? .yellow : .indigo }
    }

    let id = UUID()
    let name: String
    let kind: Kind
    var minutes: Int = 10

    static let all: [Recipe] = [
        Recipe(name: "Pancakes", kind: .breakfast, minutes: 20),
        Recipe(name: "Salad", kind: .lunch),
        Recipe(name: "Curry", kind: .dinner, minutes: 45),
    ]
}

struct CardModifier: ViewModifier {
    var radius: CGFloat = 16
    func body(content: Content) -> some View {
        content
            .padding()
            .background(.background, in: RoundedRectangle(cornerRadius: radius))
            .shadow(color: .black.opacity(0.1), radius: 6, y: 2)
    }
}

extension View {
    func card(radius: CGFloat = 16) -> some View { modifier(CardModifier(radius: radius)) }
}

struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .background(Capsule().fill(Color.accentColor))
            .foregroundStyle(.white)
            .scaleEffect(configuration.isPressed ? 0.95 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

struct Panel<Content: View>: View {
    let title: String
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

struct RecipeList: View {
    @State private var store = Store()
    @State private var query = ""
    @State private var kind: Recipe.Kind?

    private var results: [Recipe] {
        store.recipes
            .filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
            .filter { kind == nil || $0.kind == kind }
            .sorted { $0.name < $1.name }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(Recipe.Kind.allCases) { section in
                    let items = results.filter { $0.kind == section }
                    if !items.isEmpty {
                        Section(section.rawValue.capitalized) {
                            ForEach(items) { recipe in
                                NavigationLink(value: recipe) { RecipeRow(recipe: recipe) }
                            }
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: "Find a recipe")
            .navigationTitle("Recipes (\(store.favoriteCount))")
            .navigationDestination(for: Recipe.self) { RecipeDetail(recipe: $0) }
        }
        .environment(store)
    }
}

struct RecipeRow: View {
    @Environment(Store.self) private var store
    let recipe: Recipe

    var body: some View {
        HStack {
            Label(recipe.name, systemImage: recipe.kind.icon)
            Spacer()
            if store.favorites.contains(recipe.id) {
                Image(systemName: "heart.fill").foregroundStyle(.red).accessibilityLabel("Favorite")
            }
            Text("\(recipe.minutes) min").font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct RecipeDetail: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var confirming = false
    @State private var servings = 2
    let recipe: Recipe

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Panel(title: "Servings") {
                    Stepper("\(servings) people", value: $servings, in: 1...8)
                    Text("Ready in \(Double(recipe.minutes) * 1.5, specifier: "%.1f") minutes")
                }
                Button(store.favorites.contains(recipe.id) ? "Remove Favorite" : "Add Favorite") { store.toggle(recipe) }
                    .buttonStyle(PressStyle())
                Button("Delete", role: .destructive) { confirming = true }
            }
            .padding()
        }
        .navigationTitle(recipe.name)
        .navigationBarTitleDisplayMode(.inline)
        .alert("Delete \(recipe.name)?", isPresented: $confirming) {
            Button("Delete", role: .destructive) {
                store.recipes.removeAll { $0.id == recipe.id }
                dismiss()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This cannot be undone.")
        }
    }
}

struct Loader: View {
    enum Phase { case loading, loaded([Int]), failed(String) }
    @State private var phase = Phase.loading
    @State private var offset = CGSize.zero
    @State private var log: [String] = []

    var body: some View {
        VStack(spacing: 16) {
            switch phase {
            case .loading:
                ProgressView("Loading")
            case .loaded(let values):
                GeometryReader { proxy in
                    HStack(alignment: .bottom, spacing: 4) {
                        ForEach(Array(values.enumerated()), id: \.offset) { index, value in
                            RoundedRectangle(cornerRadius: 4)
                                .fill(index % 2 == 0 ? Color.blue : Color.teal)
                                .frame(height: proxy.size.height * CGFloat(value) / 10)
                        }
                    }
                    .frame(maxHeight: .infinity, alignment: .bottom)
                }
                .frame(height: 120)
            case .failed(let message):
                Text(message)
            }
            Circle()
                .fill(.pink.gradient)
                .frame(width: 60, height: 60)
                .overlay { Text("Drag").font(.caption).foregroundStyle(.white) }
                .offset(offset)
                .gesture(
                    DragGesture()
                        .onChanged { offset = $0.translation }
                        .onEnded { _ in withAnimation(.spring()) { offset = .zero }; log.append("dropped") }
                )
            Grid(alignment: .leading) {
                GridRow { Text("Drops"); Text("\(log.count)").bold() }
                Divider()
                GridRow { Text("Total"); Text(log.isEmpty ? "None" : log.joined(separator: ", ")) }
            }
        }
        .padding()
        .task {
            try? await Task.sleep(for: .milliseconds(200))
            phase = .loaded([3, 6, 9, 5, 7])
        }
        .onChange(of: log) { old, new in print("log \(old.count) -> \(new.count)") }
    }
}

#Preview("Recipes") { RecipeList() }
#Preview("Loader") { Loader() }
