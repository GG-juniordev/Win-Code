import SwiftUI

struct NowPlayingView: View {
    @Environment(Player.self) private var player
    @Namespace private var glass
    @State private var showsQueue = false

    var body: some View {
        @Bindable var player = player
        ZStack {
            MeshGradient(width: 3, height: 3, points: [
                [0, 0], [0.5, 0], [1, 0],
                [0, 0.5], [0.6, 0.4], [1, 0.5],
                [0, 1], [0.5, 1], [1, 1],
            ], colors: [
                .indigo, .purple, .pink,
                .blue, .orange, .red,
                .black, .indigo, .purple,
            ])
            .ignoresSafeArea()
            .overlay(.ultraThinMaterial.opacity(0.35))

            VStack(spacing: 26) {
                Spacer(minLength: 10)
                Image(player.track.cover)
                    .resizable()
                    .scaledToFit()
                    .clipShape(.rect(cornerRadius: 26))
                    .shadow(color: .black.opacity(0.4), radius: 30, y: 20)
                    .scaleEffect(player.isPlaying ? 1 : 0.86)
                    .animation(.spring(duration: 0.5, bounce: 0.35), value: player.isPlaying)
                    .padding(.horizontal, 30)
                    .id(player.track.id)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .opacity))

                HStack {
                    VStack(alignment: .leading) {
                        Text(player.track.title).font(.title.bold())
                        Text(player.track.artist).font(.title3).foregroundStyle(.white.opacity(0.7))
                    }
                    Spacer()
                    Equalizer(active: player.isPlaying)
                }
                .foregroundStyle(.white)

                VStack(spacing: 6) {
                    Slider(value: $player.elapsed, in: 0...Double(player.track.seconds))
                    HStack {
                        Text(Int(player.elapsed).clock)
                        Spacer()
                        Text("-" + (player.track.seconds - Int(player.elapsed)).clock)
                    }
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.white.opacity(0.7))
                }

                GlassEffectContainer(spacing: 24) {
                    HStack(spacing: 24) {
                        control("backward.fill", label: "Previous") { withAnimation { player.skip(by: -1) } }
                            .glassEffectID("back", in: glass)
                        Button {
                            withAnimation(.bouncy) { player.isPlaying.toggle() }
                        } label: {
                            Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                                .font(.system(size: 34))
                                .contentTransition(.symbolEffect(.replace))
                                .frame(width: 84, height: 84)
                        }
                        .glassEffect(.regular.tint(.orange.opacity(0.5)).interactive(), in: .circle)
                        .glassEffectID("play", in: glass)
                        .accessibilityLabel(player.isPlaying ? "Pause" : "Play")
                        control("forward.fill", label: "Next") { withAnimation { player.skip(by: 1) } }
                            .glassEffectID("next", in: glass)
                    }
                }
                .foregroundStyle(.white)

                HStack {
                    Image(systemName: "speaker.fill")
                    Slider(value: $player.volume)
                    Image(systemName: "speaker.wave.3.fill")
                }
                .foregroundStyle(.white.opacity(0.8))
                Spacer(minLength: 10)
            }
            .padding(.horizontal, 24)
        }
        .preferredColorScheme(.dark)
        .sheet(isPresented: $showsQueue) { QueueView() }
    }

    private func control(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.title2)
                .frame(width: 60, height: 60)
        }
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(label)
    }
}

/// Bars that bounce while music plays.
struct Equalizer: View {
    var active: Bool

    var body: some View {
        HStack(alignment: .bottom, spacing: 3) {
            ForEach(0..<4) { bar in
                Capsule()
                    .fill(.orange.gradient)
                    .frame(width: 4, height: 22)
                    .keyframeAnimator(initialValue: 0.3, repeating: active) { content, value in
                        content.scaleEffect(y: active ? value : 0.3, anchor: .bottom)
                    } keyframes: { _ in
                        KeyframeTrack {
                            SpringKeyframe(1.0, duration: 0.25 + Double(bar) * 0.07)
                            SpringKeyframe(0.35, duration: 0.3)
                            LinearKeyframe(0.7, duration: 0.2)
                        }
                    }
            }
        }
        .frame(height: 22)
        .accessibilityHidden(true)
    }
}

struct QueueView: View {
    var body: some View {
        List(Track.all) { track in
            Label(track.title, systemImage: "music.note")
        }
        .presentationDetents([.medium])
    }
}

#Preview("Now Playing") {
    NowPlayingView().environment(Player())
}
