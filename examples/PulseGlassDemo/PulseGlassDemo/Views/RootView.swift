import SwiftUI

struct RootView: View {
    enum Screen: Hashable { case today, library, settings }

    @Environment(WorkoutStore.self) private var store
    @State private var screen: Screen = .today

    var body: some View {
        TabView(selection: $screen) {
            TodayView()
                .tabItem { Label("Today", systemImage: "sun.max.fill") }
                .tag(Screen.today)

            LibraryView()
                .tabItem { Label("Library", systemImage: "books.vertical.fill") }
                .badge(store.favorites.count)
                .tag(Screen.library)

            SettingsView()
                .tabItem {
                    Image(systemName: "gearshape.fill")
                    Text("Settings")
                }
                .tag(Screen.settings)
        }
        .onChange(of: screen) { oldValue, newValue in
            print("Tab \(oldValue) -> \(newValue)")
        }
    }
}

#Preview {
    RootView()
        .environment(WorkoutStore())
        .environmentObject(AppSettings())
}
