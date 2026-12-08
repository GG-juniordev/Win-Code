import SwiftUI

@main
struct TodoApp: App {
    @StateObject private var settings = Settings()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(settings)
        }
    }
}

final class Settings: ObservableObject {
    @Published var name = "Guest"
}

@Observable
final class Counter {
    var value = 0
    func increment() { value += 1 }
}

struct TodoItem: Identifiable, Hashable {
    let id = UUID()
    var title: String
    var isDone = false

    static let samples = [
        TodoItem(title: "Buy milk"),
        TodoItem(title: "Write Swift", isDone: true),
    ]
}
