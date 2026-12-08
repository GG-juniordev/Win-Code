import SwiftUI

@main
struct PulseGlassDemoApp: App {
    @State private var store = WorkoutStore()
    @StateObject private var settings = AppSettings()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environmentObject(settings)
                .tint(settings.accent.color)
        }
    }
}
