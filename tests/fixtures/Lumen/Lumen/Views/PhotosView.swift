import SwiftUI

struct PhotosView: View {
    @Namespace private var zoom
    @State private var photos = Photo.all
    @State private var columns = 2

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: columns), spacing: 4) {
                    ForEach($photos) { $photo in
                        NavigationLink {
                            PhotoDetail(photo: $photo)
                                .navigationTransition(.zoom(sourceID: photo.id, in: zoom))
                        } label: {
                            Image(photo.id)
                                .resizable()
                                .scaledToFill()
                                .frame(minWidth: 0, maxWidth: .infinity)
                                .frame(height: columns == 2 ? 220 : 140)
                                .clipped()
                                .overlay(alignment: .topTrailing) {
                                    if photo.isFavorite {
                                        Image(systemName: "heart.fill")
                                            .foregroundStyle(.white)
                                            .padding(8)
                                            .transition(.scale.combined(with: .opacity))
                                    }
                                }
                                .matchedTransitionSource(id: photo.id, in: zoom)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .animation(.spring(duration: 0.4), value: columns)
            }
            .navigationTitle("Photos")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Grid", systemImage: columns == 2 ? "square.grid.3x3" : "square.grid.2x2") {
                        columns = columns == 2 ? 3 : 2
                    }
                }
            }
        }
    }
}

struct PhotoDetail: View {
    @Binding var photo: Photo
    @State private var exposure = 0.0
    @State private var showInfo = false

    var body: some View {
        ZStack(alignment: .bottom) {
            Image(photo.id)
                .resizable()
                .scaledToFill()
                .brightness(exposure)
                .ignoresSafeArea()
                .backgroundExtensionEffect()

            GlassEffectContainer(spacing: 20) {
                VStack(spacing: 12) {
                    if showInfo {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(photo.title).font(.title2.bold())
                            Text(photo.place).foregroundStyle(.secondary)
                            Slider(value: $exposure, in: -0.3...0.3) { Text("Exposure") }
                        }
                        .padding(18)
                        .glassEffect(.regular, in: .rect(cornerRadius: 28))
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                    HStack(spacing: 14) {
                        Button {
                            withAnimation(.bouncy) { photo.isFavorite.toggle() }
                        } label: {
                            Image(systemName: photo.isFavorite ? "heart.fill" : "heart")
                                .font(.title2)
                                .foregroundStyle(photo.isFavorite ? .pink : .primary)
                                .symbolEffect(.bounce, value: photo.isFavorite)
                                .frame(width: 56, height: 56)
                        }
                        .glassEffect(.regular.interactive(), in: .circle)
                        .accessibilityLabel(photo.isFavorite ? "Unfavorite" : "Favorite")

                        Button {
                            withAnimation(.spring(duration: 0.45, bounce: 0.3)) { showInfo.toggle() }
                        } label: {
                            Label(showInfo ? "Hide Info" : "Info", systemImage: "info.circle")
                                .font(.headline)
                                .padding(.horizontal, 22)
                                .frame(height: 56)
                        }
                        .glassEffect(.regular.tint(photo.tint.opacity(0.6)).interactive(), in: .capsule)

                        ShareLink(item: URL(string: "https://example.com/\(photo.id)")!) {
                            Image(systemName: "square.and.arrow.up")
                                .font(.title2)
                                .frame(width: 56, height: 56)
                        }
                        .glassEffect(.regular.interactive(), in: .circle)
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
            }
        }
        .navigationTitle(photo.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
    }
}

#Preview("Detail") {
    @Previewable @State var photo = Photo.all[3]
    NavigationStack { PhotoDetail(photo: $photo) }
}
