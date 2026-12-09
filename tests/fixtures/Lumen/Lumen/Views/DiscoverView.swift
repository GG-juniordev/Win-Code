import AVKit
import SwiftUI

struct DiscoverView: View {
    @State private var player = AVPlayer(url: Bundle.main.url(forResource: "sunrise", withExtension: "mp4")!)
    @State private var muted = true
    @State private var featured: Photo.ID? = Photo.all.first?.id

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    hero
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Featured")
                            .font(.title2.bold())
                            .padding(.horizontal)
                        ScrollView(.horizontal) {
                            LazyHStack(spacing: 14) {
                                ForEach(Photo.all) { photo in
                                    PostCard(photo: photo)
                                        .containerRelativeFrame(.horizontal, count: 5, span: 4, spacing: 14)
                                        .scrollTransition { content, phase in
                                            content
                                                .scaleEffect(phase.isIdentity ? 1 : 0.9)
                                                .opacity(phase.isIdentity ? 1 : 0.6)
                                        }
                                }
                            }
                            .scrollTargetLayout()
                        }
                        .contentMargins(.horizontal, 16, for: .scrollContent)
                        .scrollTargetBehavior(.viewAligned)
                        .scrollPosition(id: $featured)
                        .scrollIndicators(.hidden)
                    }
                    Moods()
                }
                .padding(.bottom, 24)
            }
            .ignoresSafeArea(edges: .top)
            .navigationTitle("Discover")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Profile", systemImage: "person.crop.circle") {}
                }
            }
        }
    }

    private var hero: some View {
        ZStack(alignment: .bottomLeading) {
            // The film is portrait, so a blurred still fills the space beside it.
            Image("dunes")
                .resizable()
                .scaledToFill()
                .frame(height: 460)
                .blur(radius: 40)
                .overlay(.black.opacity(0.25))
            VideoPlayer(player: player)
                .disabled(true)
                .aspectRatio(9 / 16, contentMode: .fit)
                .frame(maxWidth: .infinity, maxHeight: 460)
                .onAppear {
                    player.isMuted = muted
                    player.play()
                }
            LinearGradient(colors: [.clear, .black.opacity(0.75)], startPoint: .center, endPoint: .bottom)
                .allowsHitTesting(false)
            VStack(alignment: .leading, spacing: 10) {
                Text("SUNRISE SESSIONS")
                    .font(.caption.weight(.heavy))
                    .tracking(2)
                    .foregroundStyle(.white.opacity(0.8))
                Text("Chase the first light")
                    .font(.system(size: 38, weight: .bold, design: .serif))
                    .foregroundStyle(.white)
                HStack {
                    Button("Watch Film", systemImage: "play.fill") {
                        player.seek(to: .zero)
                        player.play()
                    }
                    .buttonStyle(.glassProminent)
                    Button(muted ? "Unmute" : "Mute", systemImage: muted ? "speaker.slash.fill" : "speaker.wave.2.fill") {
                        muted.toggle()
                        player.isMuted = muted
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.glass)
                }
            }
            .padding(20)
        }
        .clipped()
    }
}

struct PostCard: View {
    let photo: Photo

    var body: some View {
        Image(photo.id)
            .resizable()
            .scaledToFill()
            .frame(height: 340)
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(photo.title).font(.headline)
                    Label(photo.place, systemImage: "mappin.and.ellipse").font(.caption)
                }
                .foregroundStyle(.white)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .glassEffect(.regular, in: .rect(cornerRadius: 18))
                .padding(10)
            }
            .clipShape(.rect(cornerRadius: 28))
            .shadow(color: photo.tint.opacity(0.35), radius: 16, y: 10)
    }
}

struct Moods: View {
    private let moods: [(String, [Color])] = [
        ("Calm", [.teal, .blue]),
        ("Warm", [.orange, .pink]),
        ("Dream", [.purple, .indigo]),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Moods").font(.title2.bold())
            HStack(spacing: 12) {
                ForEach(moods, id: \.0) { mood in
                    Text(mood.0)
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 90)
                        .background(
                            AngularGradient(colors: mood.1 + [mood.1[0]], center: .center),
                            in: .rect(cornerRadius: 22)
                        )
                        .overlay {
                            RoundedRectangle(cornerRadius: 22).strokeBorder(.white.opacity(0.35), lineWidth: 1)
                        }
                }
            }
        }
        .padding(.horizontal)
    }
}

#Preview("Discover") { DiscoverView() }
