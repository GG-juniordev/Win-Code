# WinCode

An Xcode-style IDE for Swift on Windows 10 and 11, with live SwiftUI previews on the desktop and on your phone.

## Run it

Needs [Swift for Windows](https://www.swift.org/install/windows/), Node 24 and pnpm.

```powershell
pnpm install
pnpm stubs      # builds the SwiftUI and StoreKit type-checking modules
pnpm build
pnpm start
```

`pnpm dist` creates the installer in `release/`. To publish one, raise the version in `package.json`, commit, and run `pnpm release notes.md`. It uploads the installer with `latest.yml`, which installed copies read to update themselves. Updates are checked against its SHA-512, but nothing is code-signed, so they are only as safe as the GitHub account that publishes them. Rebuild the stubs after updating Swift, because compiled modules only work with the compiler version that made them.

## What runs where

| Project | Run (Ctrl+R) does this |
| --- | --- |
| Swift package or command line tool | Compiles, runs and debugs it with the real toolchain |
| SwiftUI app | Type-checks it with `swiftc`, then runs it in the preview engine |
| SwiftUI app, real iOS binary | Product > iOS Cloud Builds, on a GitHub Actions Mac |

SwiftUI does not exist on Windows. The preview engine is an interpreter for a subset of Swift that draws SwiftUI look-alikes in HTML. Most views and modifiers it cannot draw are listed in the Issue navigator; a few with no visible effect in a preview are ignored. Code completion for SwiftUI covers what `swift/SwiftUIStubs` declares.

## iOS versions and Liquid Glass

Pick iOS 17, 18 or 26 in the canvas toolbar, the scheme editor or the project settings. The canvas and connected phones switch together and keep their state, and `#available(iOS …)` follows the choice. iOS 17 and 18 look the same, because their standard controls do.

Liquid Glass (`packages/swift-preview/src/glass.tsx` and `liquid-glass.css`) is matched to photographs of the iOS 26.5 simulator, taken with the reference sheet in `tests/fixtures/glass`: colours, blur, tints, corners, how shapes join, and how edges bend what is behind them. The bending needs a Chromium browser, so it shows in the canvas and on Android but not on an iPhone. Small glass does not yet switch between light and dark to suit what is behind it. Real builds of glass code need Xcode 26, which the cloud workflow uses. WinCode warns when code uses an iOS 26 API that the project's minimum iOS does not allow.

The Library (`Ctrl+Shift+L`) has views, modifiers and glass templates to click or drag into the editor.

## Tools

| Tool | Where | Notes |
| --- | --- | --- |
| Extensions | `Ctrl+Shift+X` | Prettier, SwiftLint, SwiftFormat, SF Symbols and more are built in. Themes, snippets and grammars install from Open VSX. Extensions that run code are not supported |
| Tests | Diamonds beside the code, `Ctrl+U` | Swift Testing and XCTest in Swift packages, with inline failures and code coverage |
| Time Profiler | `Ctrl+I` | Samples a release build with LLDB, or times view bodies in the preview engine |
| Accessibility | Canvas toolbar | Shows what VoiceOver would say, and checks labels, touch targets and contrast |
| Translations | Open an `.xcstrings` file | Preview any language, or right-to-left, from Device Settings in the canvas toolbar |
| In-app purchases | Open a `.storekit` file | Purchases in previews are simulated. Nothing contacts Apple |
| Code review | Source Control navigator | Stage, unstage or revert one change at a time |
| Organizer | `Ctrl+Alt+Shift+O` | Archives, app size and crash reports |
| Icon Composer | `Ctrl+Alt+I`, or the home page | Liquid Glass app icons from layered artwork. Use as App Icon writes every size into the open app’s iOS, Android, Expo and web folders; Export Icon Sets… writes them to a folder. Each project’s icon is kept in `.wincode/icon` |

SwiftLint and SwiftFormat download from their GitHub releases when you click Install, and are checked against a fixed SHA-256. `docs/xcode-gaps.md` lists what Xcode has that WinCode does not.

The Icon Composer is [Liquid Composer](https://github.com/frontedu/liquid-composer) by Eddu, used under the MIT License (`src/renderer/src/composer/LICENSE`). WinCode adds writing icons into projects, an unmasked square render for phones that cut icons themselves, per-project documents and saving through Windows dialogs.

## Preview on a phone

- **Android:** turn on USB debugging and connect the cable. WinCode forwards the port and opens the preview. Needs `winget install Google.PlatformTools`.
- **Any phone on the same Wi-Fi:** click the QR button in the toolbar and scan the code. No Apple software is needed.
- **iPhone over the cable (Lightning or USB-C):** turn on Personal Hotspot, choose USB Tethering next to the QR code, then scan it. If USB Tethering does not appear, install Apple Devices from the Microsoft Store and tap Trust on the phone.

Add the page to the Home Screen for one-tap launches. The icon keeps working after a restart while the PC keeps the same address.

The preview server listens on every network while WinCode is open (port 5179, or the next free one). Opening your preview needs the private link in the QR code; anyone with that link can see the project's code, so use Reset Link if it leaks. Traffic is not encrypted. `http://<address>:5179/health` shows whether the server is reachable, and requests from phones appear in the debug console.

## Layout

| Folder | Contents |
| --- | --- |
| `src/main` | Electron main process: toolchain, builds, debugging, git, devices, preview server, cloud builds |
| `src/renderer` | The IDE interface |
| `src/renderer/src/composer` | The Icon Composer: Liquid Composer's editor and WebGL2 glass renderer |
| `packages/swift-preview` | Swift parser, interpreter and SwiftUI renderer |
| `swift/SwiftUIStubs` | Declaration-only SwiftUI, Combine and StoreKit modules, and the `#Preview` compiler plugin |

## Tests

```powershell
pnpm test       # unit, toolchain and preview tests
pnpm test:e2e   # drives the built app
```
