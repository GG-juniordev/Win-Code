import SwiftUI

@main
struct LumenApp: App {
    @State private var player = Player()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(player)
        }
    }
}

struct RootView: View {
    @Environment(Player.self) private var player
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            Tab("Discover", systemImage: "sparkles", value: 0) { DiscoverView() }
            Tab("Photos", systemImage: "photo.on.rectangle", value: 1) { PhotosView() }
            Tab("Listen", systemImage: "music.note", value: 2) { NowPlayingView() }
            Tab(value: 3, role: .search) { SearchView() }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        .tabViewBottomAccessory {
            MiniPlayer()
        }
        .tint(.orange)
    }
}

struct MiniPlayer: View {
    @Environment(Player.self) private var player

    var body: some View {
        HStack(spacing: 12) {
            Image(player.track.cover)
                .resizable()
                .scaledToFill()
                .frame(width: 32, height: 32)
                .clipShape(.rect(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 0) {
                Text(player.track.title).font(.subheadline.weight(.semibold))
                Text(player.track.artist).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button {
                withAnimation(.snappy) { player.isPlaying.toggle() }
            } label: {
                Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                    .contentTransition(.symbolEffect(.replace))
            }
            .accessibilityLabel(player.isPlaying ? "Pause" : "Play")
        }
        .padding(.horizontal, 16)
    }
}

#Preview {
    RootView().environment(Player())
}
