# WinCode compared with Xcode

Based on Apple's Xcode page (developer.apple.com/xcode) plus the areas asked for directly: String Catalogs, StoreKit, accessibility and source control.

| Xcode feature | WinCode | Notes |
| --- | --- | --- |
| Code completion, errors, jump to definition | Yes | sourcekit-lsp. Full SwiftUI completion needs Apple's SDK, so WinCode type-checks against its own stubs |
| Formatting and linting | Yes | swift-format, SwiftFormat, SwiftLint and Prettier |
| SwiftUI previews | Yes | An interpreter on the PC, not Apple's SwiftUI. Unsupported views are listed as warnings |
| Previews on a device | Yes | Over Wi-Fi in the phone's browser |
| String Catalogs | Yes | Table editor, plurals, states, language and right-to-left previews. Device variations are kept but not edited |
| Swift Testing and XCTest | Packages only | Tests of SwiftUI apps need a Mac or a cloud build |
| Code coverage | Packages only | From `swift test --enable-code-coverage` |
| Debugger | Yes | LLDB for Windows programs, not for apps on an iPhone |
| Debug gauges | Yes | CPU, memory, disk and connections for compiled programs, frame rate for previews. No energy or GPU gauge |
| Instruments | Time Profiler only | Sampled with LLDB, so the program runs slower while profiling. Allocations, Leaks and the rest are missing |
| Accessibility Inspector and audit | Yes, for previews | Contrast is measured on solid colours only |
| Source control | Yes | Change bars, blame, side-by-side review, staging by hunk |
| Organizer | Partly | Archives, size breakdown and crash reports, including iPhone `.ips` files when their dSYM is available. No App Store metrics, feedback or hang reports |
| StoreKit testing | Simulated in previews | Visual `.storekit` editor, StoreKit 2 code, `ProductView`, `StoreView` and `SubscriptionStoreView`. Nothing contacts Apple. No offer codes, refunds or renewals over time, and no StoreKit 1 |
| Building for iPhone, signing | Through GitHub Actions | Needs a GitHub repository, and an Apple Developer account for signing |
| Xcode Cloud | GitHub Actions instead | |
| Simulator, Device Hub | No | Apple's simulators only run on a Mac |
| Coding assistant | No | Left out by choice |
| Asset Catalogs | Colours and images | No app icon composer or symbol editor |
| Interface Builder, Core Data editor, Metal debugger, Reality Composer | No | These depend on Apple's frameworks |
| Playgrounds, `#Playground` | No | |
| DocC | No | |
| UI test recording | No | |
