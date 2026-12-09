import SwiftUI

struct SearchView: View {
    @State private var query = ""

    private var results: [Photo] {
        query.isEmpty ? Photo.all : Photo.all.filter { $0.title.localizedStandardContains(query) || $0.place.localizedStandardContains(query) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    Text("LUMEN")
                        .font(.system(size: 88, weight: .black, design: .rounded))
                        .foregroundStyle(.clear)
                        .overlay {
                            Image("tokyo").resizable().scaledToFill()
                        }
                        .mask {
                            Text("LUMEN").font(.system(size: 88, weight: .black, design: .rounded))
                        }
                        .accessibilityLabel("Lumen")

                    ForEach(results) { photo in
                        HStack(spacing: 14) {
                            Image(photo.id)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 64, height: 64)
                                .clipShape(.rect(cornerRadius: 14))
                            VStack(alignment: .leading) {
                                Text(photo.title).font(.headline)
                                Text(photo.place).font(.subheadline).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Circle()
                                .fill(RadialGradient(colors: [photo.tint, photo.tint.opacity(0)], center: .center, startRadius: 0, endRadius: 14))
                                .frame(width: 28, height: 28)
                                .blendMode(.screen)
                        }
                        .padding(10)
                        .background(.background.secondary, in: .rect(cornerRadius: 20))
                        .visualEffect { content, proxy in
                            content.rotation3DEffect(.degrees(proxy.frame(in: .scrollView).minY / -40), axis: (x: 1, y: 0, z: 0))
                        }
                    }
                    if results.isEmpty {
                        ContentUnavailableView.search(text: query)
                    }
                }
                .padding()
            }
            .navigationTitle("Search")
            .searchable(text: $query, prompt: "Places and photos")
        }
    }
}

#Preview("Search") { SearchView() }
