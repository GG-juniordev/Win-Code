// Styles for the system drawn over a simulated phone's app. They live in a closed shadow root, apart from the app's own.
export const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.layer { position: fixed; inset: 0; pointer-events: none; }
.ios { font-family: -apple-system, "SF Pro Text", "SF Pro Display", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
.android { font-family: Roboto, "Google Sans", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }

/* Status bar */
.status { position: fixed; left: 0; right: 0; top: 0; color: var(--ink-top); z-index: 1; transition: color .25s; }
.status .slot { position: absolute; display: flex; align-items: center; justify-content: center; gap: 6px; }
.status .time { font-weight: 600; letter-spacing: -0.2px; font-variant-numeric: tabular-nums; }
.android .status .time { font-weight: 500; letter-spacing: 0.1px; }
.status svg { display: block; fill: currentColor; }
.island { position: fixed; background: #000; border-radius: 999px; z-index: 2; transition: width .45s cubic-bezier(.2,1.2,.3,1), height .45s cubic-bezier(.2,1.2,.3,1), left .45s cubic-bezier(.2,1.2,.3,1); display: flex; align-items: center; justify-content: space-between; padding: 0 16px; color: #fff; font-size: 14px; font-weight: 600; overflow: hidden; white-space: nowrap; }
.island .content { display: flex; align-items: center; gap: 8px; opacity: 0; transition: opacity .2s; width: 100%; justify-content: space-between; }
.island.open .content { opacity: 1; transition-delay: .15s; }
.island .bell { color: #ff9f0a; }
.island .bell.ring { color: #fff; }
.hole { position: fixed; background: #000; border-radius: 50%; z-index: 2; }
/* Above the keyboard, as on both systems. */
.indicator { position: fixed; border-radius: 999px; background: var(--ink-bottom); z-index: 7; transition: background .25s, opacity .25s; }

/* System gestures: swipe up from the bottom edge to go home, and on Android, in from a side edge to go back. */
.zone { position: fixed; pointer-events: auto; z-index: 8; touch-action: none; }
.back-arrow { position: fixed; width: 36px; height: 36px; margin-top: -18px; border-radius: 50%; background: rgba(32,33,36,.85); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 20px; z-index: 9; opacity: 0; transition: opacity .15s; }

/* Touches */
.touch { position: fixed; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%; background: rgba(140,140,140,.42); border: 1px solid rgba(255,255,255,.55); box-shadow: 0 0 0 1px rgba(0,0,0,.12); z-index: 20; transition: transform .12s, opacity .12s; }
.touch.up { transform: scale(1.35); opacity: 0; }

/* Keyboard */
.keyboard { position: fixed; left: 0; bottom: 0; z-index: 5; pointer-events: auto; touch-action: none; will-change: transform; background: var(--kb-bg); }
.ios .keyboard { backdrop-filter: blur(20px); }
.keyboard .key { position: absolute; display: flex; align-items: center; justify-content: center; background: var(--key); color: var(--key-ink); border-radius: var(--key-radius); box-shadow: var(--key-shadow); font-size: 22px; line-height: 1; }
.keyboard .key.special { background: var(--key-special); font-size: 16px; }
.keyboard .key.accent { background: var(--accent); color: var(--accent-ink); }
.keyboard .key.pressed { background: var(--key-pressed); }
.keyboard .key.special.pressed { background: var(--key); }
.ios .keyboard .key.globe, .ios .keyboard .key.mic { background: transparent; box-shadow: none; font-size: 22px; color: var(--key-ink); }
.ios .keyboard .key[data-kind="space"], .ios .keyboard .key[data-kind="return"], .ios .keyboard .key[data-kind="mode"] { font-size: 16px; }
.android .keyboard .key { font-size: 21px; }
.android .keyboard .key[data-kind="return"] { border-radius: 999px; font-size: 20px; }
.keyboard .suggestions { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; color: var(--key-ink); font-size: 16px; }
.keyboard .suggestions span { flex: 1; text-align: center; opacity: .55; }
.ios .keyboard .suggestions span + span { border-left: 1px solid var(--separator); }
.keyboard .callout { position: absolute; display: flex; align-items: flex-start; justify-content: center; padding-top: 6px; background: var(--key); color: var(--key-ink); border-radius: 10px; font-size: 32px; box-shadow: 0 2px 6px rgba(0,0,0,.3); pointer-events: none; z-index: 2; }
.android .keyboard .callout { border-radius: 8px; font-size: 26px; align-items: center; padding-top: 0; }

/* Launch screen, until the app draws */
.launch { position: fixed; inset: 0; z-index: 0; background: var(--launch-bg, #fff); display: flex; align-items: center; justify-content: center; transition: opacity .3s; pointer-events: auto; }
.launch.done { opacity: 0; pointer-events: none; }
.launch .spinner { width: 26px; height: 26px; border-radius: 50%; border: 2.5px solid color-mix(in srgb, var(--launch-ink, #000) 18%, transparent); border-top-color: color-mix(in srgb, var(--launch-ink, #000) 60%, transparent); animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Home screen */
.homescreen { position: fixed; inset: 0; z-index: 30; pointer-events: auto; opacity: 0; transform: scale(1.08); transition: opacity .3s, transform .35s cubic-bezier(.2,.9,.3,1); visibility: hidden; }
.homescreen.on { opacity: 1; transform: none; visibility: visible; }
.ios .homescreen { background: radial-gradient(120% 80% at 20% 10%, #6d8cf0 0%, transparent 60%), radial-gradient(120% 90% at 90% 90%, #f08a6c 0%, transparent 55%), linear-gradient(160deg, #3b4fc4, #8a4fd0 55%, #d0608a); }
.android .homescreen { background: linear-gradient(180deg, #d9e2ff 0%, #b8c8ff 45%, #e8def8 100%); }
.app { position: absolute; background: none; border: 0; font: inherit; cursor: default; display: flex; flex-direction: column; align-items: center; gap: 6px; width: 76px; color: #fff; font-size: 12px; text-shadow: 0 1px 2px rgba(0,0,0,.35); }
.android .app { color: #1b1b1f; text-shadow: none; }
.app .icon { width: 62px; height: 62px; border-radius: 14px; background: var(--icon-bg, linear-gradient(135deg, #4c8bf5, #7b5cf5)); background-size: cover; background-position: center; display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 600; color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.2); }
.android .app .icon { border-radius: 50%; width: 56px; height: 56px; }
.app span { max-width: 76px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dock { position: absolute; left: 12px; right: 12px; height: 88px; border-radius: 34px; background: rgba(255,255,255,.22); backdrop-filter: blur(24px); }
.search { position: absolute; left: 24px; right: 24px; height: 52px; border-radius: 26px; background: rgba(255,255,255,.75); display: flex; align-items: center; padding: 0 20px; color: #444; font-size: 15px; }

/* Sleep, screenshot flash and hardware button responses */
.sleep { position: fixed; inset: 0; background: #000; z-index: 40; opacity: 0; transition: opacity .3s; visibility: hidden; pointer-events: auto; }
.sleep.on { opacity: 1; visibility: visible; }
.flash { position: fixed; inset: 0; background: #fff; z-index: 50; opacity: 0; }
.flash.go { animation: flash .45s ease-out; }
@keyframes flash { from { opacity: .9; } to { opacity: 0; } }
.hud { position: fixed; z-index: 35; opacity: 0; transition: opacity .3s; display: flex; flex-direction: column-reverse; overflow: hidden; }
.hud.on { opacity: 1; }
.hud .fill { background: #fff; transition: height .15s; }
.ios .hud { width: 9px; border-radius: 6px; background: rgba(120,120,128,.45); backdrop-filter: blur(20px); }
.android .hud { width: 44px; border-radius: 22px; background: #f3edf7; padding: 6px; box-shadow: 0 3px 10px rgba(0,0,0,.28); }
.android .hud .fill { background: #6750a4; border-radius: 16px; }
`;
