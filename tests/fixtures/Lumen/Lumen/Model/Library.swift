import SwiftUI
import Observation

struct Photo: Identifiable, Hashable {
    let id: String
    var title: String
    var place: String
    var tint: Color
    var isFavorite = false

    static let all: [Photo] = [
        Photo(id: "dunes", title: "Golden Hour", place: "Merzouga", tint: .orange),
        Photo(id: "alps", title: "Blue Ridge", place: "Dolomites", tint: .indigo),
        Photo(id: "fjord", title: "Night Fjord", place: "Lofoten", tint: .purple),
        Photo(id: "meadow", title: "First Light", place: "Tuscany", tint: .green),
        Photo(id: "tokyo", title: "Neon Rain", place: "Shinjuku", tint: .pink),
    ]
}

struct Track: Identifiable, Hashable {
    let id: Int
    var title: String
    var artist: String
    var cover: String
    var seconds: Int

    static let all: [Track] = [
        Track(id: 1, title: "Tidal", artist: "Maren Holt", cover: "cover-tide", seconds: 214),
        Track(id: 2, title: "Ember Lines", artist: "Oso Kite", cover: "cover-ember", seconds: 187),
        Track(id: 3, title: "Bloom", artist: "Nadia Ferro", cover: "cover-bloom", seconds: 241),
    ]
}

@Observable
final class Player {
    var track = Track.all[0]
    var isPlaying = false
    var elapsed = 48.0
    var volume = 0.7

    var progress: Double { elapsed / Double(track.seconds) }

    func skip(by step: Int) {
        let list = Track.all
        let index = list.firstIndex(of: track) ?? 0
        track = list[(index + step + list.count) % list.count]
        elapsed = 0
    }
}

extension Int {
    var clock: String { String(format: "%d:%02d", self / 60, self % 60) }
}
