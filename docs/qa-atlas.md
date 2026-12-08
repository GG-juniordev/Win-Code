# Atlas stress test

`tests/fixtures/Atlas` is a travel planner written like a normal iOS 18+ app. It uses language and SwiftUI features that PulseGlassDemo does not. Everything below was found by running it through WinCode and is fixed. It runs in `tests/visual/atlas.test.ts`, its language features in `tests/unit/atlas.test.ts`, and the Swift compiler checks it in `tests/integration/toolchain.test.ts`.

## Added

| Feature | Notes |
| --- | --- |
| `Codable`, `JSONDecoder`, `JSONEncoder`, `Data` | CodingKeys, hand-written `init(from:)` and `encode(to:)`, date and key strategies, and errors that say where the data is wrong. Enums with associated values and generic types can't be decoded |
| Custom property wrappers | With arguments and `$projectedValue`. Wrappers that contain `@State` don't keep their state |
| `AsyncStream`, `AsyncThrowingStream` | Includes `onTermination` and leaving the loop early |
| `Canvas` | Shapes, text, images, gradients, transforms, clipping, blur and shadow. No symbols |
| `TimelineView` | Up to 30 frames a second |
| `phaseAnimator`, `PhaseAnimator`, `ViewThatFits`, `onGeometryChange`, `PreferenceKey`, custom `ToggleStyle` | No anchor preferences |
| `Decimal`, `UserDefaults`, automatic plurals (`^[3 stop](inflect: true)`), custom subscript setters, `count(where:)`, string comparison | Plurals are English only |

## Wrong behaviour

| What broke | Cause |
| --- | --- |
| `product == nil` crashed for types with their own `==` | The custom operator was called with nil |
| Restarting a preview kept singletons and static properties | Only view state was cleared |
| A page's small title stayed visible after leaving a scrolled page inside a tab | Pages shared one element |
| Custom shapes in `.background(_:in:)` and `.clipShape` were rectangles | Only built-in shapes were known |
| A `Picker` inside a `Menu` opened a second menu | Its options are now listed in the menu |
| Icon-only menus had no accessible name | The label's text is used |
| The background of a bottom `.safeAreaInset` stopped above the tab bar | It now reaches the edge of the screen |
| `LabeledContent(_:value:format:)` and `ContentUnavailableView { } description: { } actions: { }` were incomplete | Both are drawn |
| `chart.bar.fill` was a solid wedge | Line icons are drawn thicker instead of filled |
| `SceneStorage` was a compile error in the editor | Missing from the SwiftUI stubs |
