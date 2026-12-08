# PulseGlassDemo stress test

`examples/PulseGlassDemo` was written as a normal iOS 17+ app and then run through WinCode. Everything below was found that way and fixed. The app now runs in the test suite (`tests/visual/demo.test.ts`, `tests/e2e/showcase.spec.ts`).

## Wrong behaviour

| # | What broke | Cause | Fix |
| --- | --- | --- | --- |
| 1 | State changed in `.onAppear` or `.onChange` was ignored | The runtime dropped changes made while React was committing | Only ignore changes made while a `body` is evaluated |
| 2 | Two views with a nested `enum Filter` shared one type, and a nested `enum Tab` replaced SwiftUI's `Tab` | Types were stored by short name | Ambiguous nested types get unique names (`scopes.ts`) |
| 3 | `Workout.Intensity(rawValue: 3)` gave garbage | Nested types could not be created through their parent | Construct them |
| 4 | An empty `.overlay { if … }` blocked every tap below it | The overlay's container took the taps | Only its content can be tapped |
| 5 | `Optional.map` crashed on `nil` | Not implemented | Added `map` and `flatMap` |
| 6 | `.map { … $0.value.sorted { $0 < $1 } }` failed | `$1` in an inner closure was credited to the outer one | Look at each closure on its own |
| 7 | `rawValue` without `self.` was not found | Missing from implicit members | Added |
| 8 | `view(.samples[0])` failed | Implicit members could not continue | `.member[0]`, `.member.other` and `.member.call()` work |
| 9 | `.accessibilityLabel` did not name buttons, toggles, sliders or menus | It labelled a wrapper | The control itself gets the label |
| 10 | `.presentationDetents` inside the sheet's own view was ignored | Only the outermost view was checked | Read wherever it is set |
| 11 | `ContentUnavailableView.search(text:)` and `Color.description` were missing | Not implemented | Added |

## Wrong appearance

| # | What was wrong | Fix |
| --- | --- | --- |
| 12 | Gradient strokes were one flat colour | Painted through a mask of the stroke |
| 13 | Gradients on SF Symbols were one flat colour | Drawn as SVG gradients |
| 14 | Unknown symbols became dashed boxes without a warning | Listed as an issue, and 240 more symbols have look-alikes |
| 15 | Labels of `ProgressView` and `Slider` were missing | Drawn |
| 16 | `.preferredColorScheme` did not change the screen | Applies to the whole preview |
| 17 | On iOS 17 and 18, backgrounds stopped at the navigation bar | All versions share one layout where content runs under the bars |
| 18 | Confirmation dialogs sat off-centre, and forms touched inline titles | Corrected |
| 19 | The fallback font drew "5x5" as "5×5" | Turned off that font feature |
| 20 | Unnamed previews were numbered across the project | Numbered per file |

## False compile errors

`import Combine`, `@Previewable`, `LocalizedStringKey` titles and more than 100 other common APIs were missing from the SwiftUI stubs. Combine is now its own module, re-exported by SwiftUI.

## Passed without changes

- 1,500 randomly damaged versions of the source: every one parsed or gave a located syntax error, with no hang or crash.
- A runtime error keeps the last good screen.
- Every selectable view maps to its exact source range.
- 17 inspector edits to one view still compile with `swiftc`.
- 300 edits and 50 file switches grow memory by less than 2 MB.
