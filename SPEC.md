# ROLE & OBJECTIVE
Act as a Principal Software Architect and Senior Desktop Application Engineer specializing in IDEs, compilers, and high-density UI/UX.
Your objective is to design and build **WinCode**—a comprehensive, faithful desktop clone of Apple Xcode for Windows 10/11—replicating Xcode's visual experience, ergonomics, and core workflows. It must integrate real Swift language support on Windows, an interactive SwiftUI Live Preview engine, and a modular system for both local Windows builds and remote iOS cloud builds.

DO NOT simplify the UI, DO NOT omit secondary panels, and DO NOT create static placeholders wherever real functionality can be implemented.

---

## 1. TECH STACK & ARCHITECTURE
- **Desktop Framework:** Tauri v2 (Rust backend + WebView2) or Electron (Node.js/TypeScript backend)—choose the stack that provides the cleanest, most reliable integration with OS child processes (LSP, LLDB, Git, PTY).
- **Frontend UI:** React 18+, TypeScript (strict mode), Tailwind CSS, Lucide/SF-like iconography, and Zustand or Redux Toolkit for complex global IDE state.
- **Code Editor:** Monaco Editor configured with the official Swift TextMate grammar and authentic Xcode themes (Default Light, Default Dark, Midnight, Civic, Presentation).
- **Integrated Terminal:** `xterm.js` hooked up to a real Windows pseudo-terminal (`conpty` / `node-pty`).
- **Language Engine (LSP):** Real integration with the official **Swift for Windows** toolchain (`swift.exe`, `swiftc.exe`, `sourcekit-lsp.exe`) via an LSP client (JSON-RPC over stdio).

---

## 2B. PIXEL-PERFECT VISUAL DESIGN SYSTEM (XCODE / MACOS HIG AESTHETIC)
The visual fidelity must be indistinguishable from native Apple Xcode 16+ on macOS Sequoia. Do NOT use generic Material Design, default Tailwind blues, chunky borders, or standard Windows UI chrome. Implement a dedicated Design Token system (`tokens.css`) covering both **Dark Mode (Default)** and **Light Mode**:

### 1. Color Palette & Surface Hierarchy
- **Dark Mode Tokens:**
  - Editor Canvas Background: `#1F1F24` (Default Dark)
  - Navigator & Inspector Sidebar Background: `#26262B` (with subtle macOS vibrancy/translucent backdrop feel)
  - Top Toolbar & Tab Bar Background: `#2C2C31` (active window) / `#242428` (unfocused window)
  - Activity Viewer Capsule Background: `#3A3A40` with `1px solid rgba(255, 255, 255, 0.08)`
  - Hairline Dividers / Panel Borders: `1px solid #141417` (outer) and `rgba(255, 255, 255, 0.07)` (inner)
  - Primary Accent (Selection, Active Tabs, Toggles): `#0A84FF` (macOS System Blue)
  - Selected Row (Focused): `#0058D0` with `#FFFFFF` text; Selected Row (Unfocused): `#3D3D43`
  - Error Pill / Badge: `#FF453A` (background tint `rgba(255, 69, 58, 0.18)`)
  - Warning Pill / Badge: `#FFD60A` (background tint `rgba(255, 214, 10, 0.18)`)
- **Light Mode Tokens:**
  - Editor Background: `#FFFFFF`
  - Sidebars: `#F3F3F5`
  - Toolbar: `#ECECEE`
  - Hairline Borders: `#D1D1D6`
  - Primary Accent: `#007AFF`

### 2. Typography & Density
- **UI Font Stack:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI Variable", sans-serif` with `-webkit-font-smoothing: antialiased`.
- **Code Font Stack:** `"SF Mono", "JetBrains Mono", "Cascadia Code", monospace` (default `12px`–`13px`, line-height `1.45`).
- **High-Density Ergonomics:**
  - Sidebar tree rows: `22px` height, `12px` font size, `14px` monochrome/tinted icons.
  - Toolbar height: `38px` (unified titlebar, no separate Windows menu bar—put File/Edit/View/Product/Debug menus inside a compact macOS-style menu strip or hamburger menu if frameless).
  - Jump Bar height: `26px`, `11.5px` font size, chevron (`›`) separators.
  - Inspector controls: compact `20px` height inputs, segmented controls, mini steppers, and macOS-style rounded checkboxes/dropdowns.

### 3. Authentic Xcode Syntax Highlighting (Default Dark)
Configure Monaco Editor with exact Xcode token colors:
- **Keywords (`struct`, `var`, `func`, `return`, `import`):** `#FC5FA3` (bold)
- **Strings:** `#FC6A5D`
- **Comments:** `#6C7986`
- **Numbers:** `#D0BF69`
- **Types / Project Classes (`View`, `String`, `Int`):** `#5DD8FF` / `#9EF1DD`
- **Function Calls / Methods:** `#67B7A4`
- **Attributes (`@State`, `@Binding`, `@MainActor`, `#Preview`):** `#FC5FA3`
- **Current Line Highlight:** `#23252B`
- **Selection Highlight:** `#2E4D7B`

### 4. Iconography & Custom Visual Details
- **SF Symbols Fidelity:** Use ultra-clean, thin-stroke (`1.5px`) icons matching Apple SF Symbols for all 9 Navigator tabs, Inspector tabs, Debug controls, and Toolbar actions.
- **File Tree Icons:** Color-coded vector icons matching Xcode (orange Swift bird for `.swift`, blue folder icons for groups, colorful cube for `Package.swift`, blue grid for `.xcassets`).
- **Custom Scrollbars:** Ultra-thin (`6px`) overlay scrollbars that fade out when idle and appear on hover (macOS style), never bulky Windows scrollbars.
- **Inline Error/Warning Pills:** Render compiler diagnostics at the right edge of the offending code line as rounded capsules (`border-radius: 4px`) with a red stop-sign/yellow triangle icon, concise message, and an expandable popover on click.
- **Custom Window Chrome (Frameless Mode):** Build a custom frameless window header with smooth drag regions (`-webkit-app-region: drag`) and subtle Windows minimize/maximize/close buttons integrated cleanly into the far right of the unified toolbar so the top bar feels sleek and native.
- **SwiftUI Canvas Device Bezel:** Render a realistic, high-DPI vector device frame (Dynamic Island, subtle titanium border gradient, status bar with live clock, Wi-Fi, battery icon, and bottom Home Indicator bar) centered on a subtle dot-grid or neutral matte canvas background.
- **Micro-Interactions:** Smooth `150ms cubic-bezier(0.2, 0, 0, 1)` transitions for panel collapsing, tab switching, popover menus (with `backdrop-filter: blur(20px)` and soft drop shadows `0 12px 32px rgba(0,0,0,0.45)`), and hover states.

## 3B. PHYSICAL DEVICE CONNECTION (USB-C) & LIVE ON-DEVICE PREVIEW
Allow the user to plug in their physical smartphone via USB-C and run the live, interactive SwiftUI Preview directly on the device with real-time Hot Reload and bidirectional console logging.

### 1. USB-C Device Discovery & Port Tunneling
Implement a background **Device Manager** service in the backend that polls for connected USB-C devices and manages local port forwarding automatically:
- **iOS Devices (iPhone / iPad via USB-C):**
  - Detect connected iOS devices using `libimobiledevice` (`idevice_id`, `ideviceinfo`) or `pymobiledevice3` via Windows `usbmuxd` (Apple Devices / Apple Mobile Device Support).
  - Read device metadata: Device Name (e.g., *"Marco's iPhone"*), Model, iOS Version, UDID, and connection status.
  - Establish a USB-C TCP tunnel using `iproxy` / `usbmuxd` port forwarding to expose the IDE's local preview server directly over USB.
- **Android Devices (via USB-C):**
  - Detect connected devices via `adb devices -l` (USB Debugging).
  - Automatically run `adb reverse tcp:<PORT> tcp:<PORT>` so the phone accesses the IDE's local preview server over the USB-C cable with zero Wi-Fi latency.
- **Instant LAN / QR Fallback:**
  - Also expose the preview server on the local network with a one-click **QR Code** popover in the toolbar, so the user can still preview on-device if USB drivers (`usbmuxd` / `adb`) are not yet installed.

### 2. Real-Time On-Device Preview Server (Hot Reload)
- Spin up an embedded **HTTP + WebSocket Preview Server** inside the IDE backend (e.g., `localhost:5179`).
- Serve a dedicated, full-screen **Mobile Preview Runtime** (`viewport-fit=cover`, safe-area-inset support, disabled bounce/zoom, native-feeling touch physics) that renders the exact same SwiftUI AST engine used in the desktop Canvas.
- **Live Sync (<150ms latency):** Every code change in the Monaco Editor pushes an incremental AST/DOM update over WebSocket to the connected phone, hot-reloading the UI without losing `@State` where possible.
- **Bidirectional Telemetry:**
  - Capture `print()` statements, runtime errors, and button/gesture events from the phone and stream them back over WebSocket directly into WinCode's **Debug Console**.
  - Support a **Sync Device State** toggle to mirror interactions between the desktop Canvas and the physical phone.

### 3. Xcode-Style Destination & Device UI
- **Scheme & Destination Selector:** Automatically list connected USB-C phones under a **"Physical Devices"** section (with a realistic iPhone/Android icon, green connected dot, and `USB-C` badge).
- **One-Click Launch:** When a physical USB-C device is selected and the user clicks **Run (▶)** (or the **Preview on Device** icon in the Canvas toolbar):
  1. Start/verify the USB-C tunnel.
  2. Automatically open the live preview URL on the phone (via `adb shell am start` on Android, or via the WinCode Companion WebClip / guided one-tap prompt on iOS).
  3. Update the Activity Viewer to `"Running MyApp on [Device Name] (USB-C)"`.
- **Devices & Simulators Window (`Ctrl+Shift+2`):** Add a dedicated modal mirroring Xcode's *Window > Devices and Simulators*, showing connected USB-C devices, tunnel status, driver health check (`usbmuxd` / `adb`), and a live device log viewer.