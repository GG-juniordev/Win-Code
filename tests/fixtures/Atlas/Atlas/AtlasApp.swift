import SwiftUI

@main
struct AtlasApp: App {
    @State private var library = TripLibrary()
    @State private var pro = ProStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(library)
                .environment(pro)
                .task { await library.load() }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .background { library.save() }
                }
        }
    }
}
