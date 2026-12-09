# Lumen stress test

`tests/fixtures/Lumen` is a photo and film journal written like a normal iOS 26 app, heavy on visuals: photos from the asset catalog, a video shipped in the app, mesh and angular gradients, masks, keyframe and scroll animations, and Liquid Glass over imagery. Everything below was found by running it through WinCode and is fixed. It runs in `tests/visual/lumen.test.ts`, and the Swift compiler checks it in `tests/integration/toolchain.test.ts`.

## Added

| Feature | Notes |
| --- | --- |
| Files shipped in the app | `Bundle.main.url(forResource:withExtension:)`, `path(forResource:ofType:)`, `Data(contentsOf:)` and `String(contentsOf:)`. The preview server sends them to the canvas and phones in parts, and only with the phone link's secret |
| `VideoPlayer`, `AVPlayer`, `AVPlayerItem`, `AVQueuePlayer`, `AVPlayerLooper` | Play, pause, seek, mute and volume, with iOS playback controls when the player can be touched. AVKit stubs for the type checker |
| `MeshGradient` | As a view and as a fill |
| `keyframeAnimator`, `KeyframeAnimator` | Linear, cubic, spring and move keyframes, repeating or on a trigger |
| `scrollTransition`, `visualEffect` | Driven by the view's real place in its scroll view. `GeometryProxy.frame(in:)` |
| `containerRelativeFrame`, `scrollTargetBehavior`, `scrollTargetLayout`, `contentMargins`, `scrollPosition` | Paging and snapping carousels |
| `.mask` | Text, images and shapes as masks |
| Transitions | During an animated change, views that appear or leave play their `.transition` (a fade when they have none), leaving views close their space, and a new `.id` crossfades |
| `navigationTransition(.zoom)`, `matchedTransitionSource` | The page grows out of the view that was tapped |
| `tabViewBottomAccessory`, `tabBarMinimizeBehavior` | The bar shrinks while scrolling down and the accessory moves beside it |
| Search tab on iOS 26 | Its search field replaces the tab bar |
| `symbolEffect`, `contentTransition(.symbolEffect(.replace))`, `blendMode`, `ShareLink`, `.background.secondary` | The share sheet is simulated |

## Wrong behaviour

| What broke | Cause |
| --- | --- |
| A view that fills its space, such as a video, had no height inside a `ScrollView` | Scroll views offer their ideal size, which the layout ignored |
| An image with `scaledToFit` shrank to make room for `Spacer`s | SwiftUI sizes the image first |
| Tab buttons of a shrunken tab bar had no accessible name | Their text was hidden |
| ``ForEach(…, id: \.0)`` did not parse | Key paths into tuples were missing |
| Filled photo symbols were solid squares | Their details are now cut out |
| Type-checking crashed with “compile command failed due to exception 29” | Swift for Windows runs an internal check (the AST verifier) that Xcode's compiler never runs, and `ForEach($photos) { $photo in … }` with an `if` in a nested closure trips it. WinCode now turns that check off for type-checks, builds, tests and the editor. If the compiler still crashes, a warning shows where |
| The large title was missing above full-screen content | `ignoresSafeArea` on a scroll view moved the title off the screen; the content now starts at the top while the title keeps its place |
