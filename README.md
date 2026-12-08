# WinCode

An Xcode-style IDE for Swift on Windows 10 and 11, with live SwiftUI previews on the desktop and on your phone.

## Run it

Needs [Swift for Windows](https://www.swift.org/install/windows/), Node 24 and pnpm.

```powershell
pnpm install
pnpm stubs      # builds the SwiftUI type-checking module
pnpm build
pnpm start
```

`pnpm dist` creates the installer in `release/`. Rebuild the stubs after updating Swift, because compiled modules only work with the compiler version that made them.

## What runs where

| Project | Run (Ctrl+R) does this |
| --- | --- |
| Swift package or command line tool | Compiles, runs and debugs it with the real toolchain |
| SwiftUI app | Type-checks it with `swiftc`, then runs it in the preview engine |
| SwiftUI app, real iOS binary | Product > iOS Cloud Builds, on a GitHub Actions Mac |

SwiftUI does not exist on Windows. The preview engine is an interpreter for a subset of Swift that draws SwiftUI look-alikes in HTML. Anything it cannot draw is listed in the Issue navigator. Code completion for SwiftUI covers what `swift/SwiftUIStubs` declares.

## Preview on a phone

- **Android:** turn on USB debugging and connect the cable. WinCode forwards the port and opens the preview. Needs `winget install Google.PlatformTools`.
- **iPhone over USB-C:** install Apple Devices from the Microsoft Store, connect the cable, turn on Personal Hotspot, then scan the QR code once. Add it to the Home Screen for one-tap launches.
- **Any phone on the same network:** use the QR button in the toolbar.

The preview server only listens on this PC until you share it, and phones need the private link. The link changes each time WinCode starts.

## Layout

| Folder | Contents |
| --- | --- |
| `src/main` | Electron main process: toolchain, builds, debugging, git, devices, preview server, cloud builds |
| `src/renderer` | The IDE interface |
| `packages/swift-preview` | Swift parser, interpreter and SwiftUI renderer |
| `swift/SwiftUIStubs` | Declaration-only SwiftUI module and the `#Preview` compiler plugin |

## Tests

```powershell
pnpm test       # unit, toolchain and preview tests
pnpm test:e2e   # drives the built app
```
