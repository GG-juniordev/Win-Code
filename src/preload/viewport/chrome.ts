// The system around the app on a simulated phone: status bar, Dynamic Island or camera hole, home indicator or gesture
// bar, and the home screen. Each is drawn from the device's measurements in points.
import { safeArea, screenSize } from '@shared/deviceSpecs';
import { network, type ChromeState, type NetworkCondition } from '@shared/viewport';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clock = () => { const d = new Date(); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`; };
const clock24 = () => { const d = new Date(); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

const PLANE = (x: number, y: number, size: number) => `<path transform="translate(${x} ${y}) scale(${size / 16})" d="M7 1.2c.6 0 1 .6 1 1.3v3.7l5.5 3.3v1.6L8 9.4v3.2l1.6 1.2v1.1L7 14.2l-2.6.7v-1.1L6 12.6V9.4l-5.5 1.7V9.5L6 6.2V2.5c0-.7.4-1.3 1-1.3z"/>`;
const badge = (x: number, y: number, text: string, size: number) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" font-weight="600" font-family="-apple-system, 'SF Pro Text', 'Segoe UI', sans-serif" fill="currentColor">${text}</text>`;

/** Signal, Wi-Fi or the cellular network in use, and battery, as an iPhone shows them; a plane when offline. */
function iosIcons(n: NetworkCondition) {
  const signal = n.offline ? PLANE(4, -1, 15) : [4, 6.5, 9, 12].map((h, i) => `<rect x="${i * 5}" y="${13 - h}" width="3.2" height="${h}" rx="1"/>`).join('');
  const link = n.offline ? '' : n.badge ? badge(34, 12, n.badge, n.badge.length > 1 ? 11.5 : 13) : `<path d="M33.5 3c2.8 0 5.3 1.1 7.2 2.9l1.3-1.4A12.3 12.3 0 0 0 33.5 1 12.3 12.3 0 0 0 25 4.5l1.3 1.4A10.3 10.3 0 0 1 33.5 3zm0 3.6c1.8 0 3.4.7 4.6 1.8l1.3-1.4a8.6 8.6 0 0 0-11.8 0l1.3 1.4a6.7 6.7 0 0 1 4.6-1.8zm0 3.5c-1 0-1.8.4-2.5 1l2.5 2.4 2.5-2.4c-.7-.6-1.5-1-2.5-1z"/>`;
  return `<svg width="78" height="13" viewBox="0 0 78 14" aria-hidden="true" data-network="${n.id}">${signal}${link}
<rect x="49.5" y="1" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity=".4"/><rect x="51" y="2.5" width="21" height="9" rx="2.5"/><path d="M75 5v4c.8-.3 1.3-1.1 1.3-2S75.8 5.3 75 5z" opacity=".45"/></svg>`;
}
/** The same for Android: Wi-Fi or the network type beside the cell signal, and battery. */
function androidIcons(n: NetworkCondition) {
  const link = n.offline ? PLANE(0, 0, 16) : n.badge ? badge(8, 12.5, n.badge, n.badge.length > 1 ? 10 : 12) : '<path d="M8 3.5c2.6 0 5 .9 6.9 2.5L8 14.5 1.1 6A10.7 10.7 0 0 1 8 3.5z"/>';
  const cell = n.offline ? '' : '<path d="M19 14.5 31 2.5v12z"/>';
  return `<svg width="62" height="16" viewBox="0 0 62 16" aria-hidden="true" data-network="${n.id}">${link}${cell}
<rect x="42" y="3" width="15" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="44" y="5" width="9" height="6" rx="1"/><rect x="57.5" y="6" width="1.8" height="4" rx=".8"/></svg>`;
}
const BELL = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22a2.5 2.5 0 0 0 2.4-2h-4.8a2.5 2.5 0 0 0 2.4 2zm7-6V11a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v5l-2 2v1h18v-1z"/></svg>`;

/** Status bar, cut-out, home indicator and gesture zones, for the device's orientation. */
export function drawChrome(s: ChromeState): string {
  const { spec, config } = s;
  const { width, height } = screenSize(spec, config.orientation);
  const portrait = config.orientation === 'portrait';
  const safe = safeArea(spec, config.orientation);
  const net = network(config.network);
  const IOS_ICONS = iosIcons(net);
  const ANDROID_ICONS = androidIcons(net);
  const parts: string[] = [];
  if (spec.platform === 'ios') {
    if (spec.island) {
      const isl = spec.island;
      if (portrait) {
        const ear = (width - isl.width) / 2;
        parts.push(`<div class="status" style="height:${spec.statusBar}px">
          <div class="slot time" style="left:0;width:${ear}px;top:${isl.top}px;height:${isl.height}px;font-size:17px;padding-left:${Math.round(ear * 0.12)}px">${clock()}</div>
          <div class="slot" style="right:0;width:${ear}px;top:${isl.top}px;height:${isl.height}px;padding-right:${Math.round(ear * 0.08)}px">${IOS_ICONS}</div></div>`);
        parts.push(`<div class="island" data-island style="left:${ear}px;top:${isl.top}px;width:${isl.width}px;height:${isl.height}px"><div class="content"></div></div>`);
      } else {
        // In landscape, iPhones with the Dynamic Island hide the status bar, and the island sits on the left.
        parts.push(`<div class="island" data-island style="left:${isl.top}px;top:${(height - isl.width) / 2}px;width:${isl.height}px;height:${isl.width}px"><div class="content"></div></div>`);
      }
    } else if (portrait || spec.tablet) {
      const center = !spec.tablet;
      const h = spec.statusBar;
      parts.push(`<div class="status" style="height:${h}px;font-size:${spec.tablet ? 13 : 12}px">
        <div class="slot time" style="${center ? 'left:0;right:0' : 'left:20px'};top:0;height:${h}px">${spec.tablet ? `${clock()}&nbsp;&nbsp;${new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}` : clock()}</div>
        <div class="slot" style="right:${spec.tablet ? 20 : 6}px;top:0;height:${h}px;transform:scale(.85);transform-origin:right center">${IOS_ICONS}</div></div>`);
    }
    if (safe.bottom > 0) {
      const w = portrait ? 134 : 210;
      parts.push(`<div class="indicator" data-indicator style="width:${w}px;height:5px;left:${(width - w) / 2}px;bottom:8px"></div>`);
      parts.push(`<div class="zone" data-zone="home" style="left:0;right:0;bottom:0;height:22px"></div>`);
    }
  } else {
    const bar = portrait ? spec.statusBar : safe.top;
    const hole = spec.punchHole;
    const mid = hole && portrait ? hole.top + hole.size / 2 : bar / 2;
    parts.push(`<div class="status" style="height:${bar}px;font-size:14px">
      <div class="slot time" style="left:${portrait ? 24 : 16 + safe.left}px;top:${mid - 12}px;height:24px">${clock24()}</div>
      <div class="slot" style="right:${portrait ? 20 : 16}px;top:${mid - 12}px;height:24px">${ANDROID_ICONS}</div></div>`);
    if (hole) {
      parts.push(portrait
        ? `<div class="hole" style="width:${hole.size}px;height:${hole.size}px;left:${(width - hole.size) / 2}px;top:${hole.top}px"></div>`
        : `<div class="hole" style="width:${hole.size}px;height:${hole.size}px;left:${hole.top}px;top:${(height - hole.size) / 2}px"></div>`);
    }
    const nav = safe.bottom;
    parts.push(`<div class="indicator" data-indicator style="width:108px;height:4px;left:${(width - 108) / 2}px;bottom:${(nav - 4) / 2}px"></div>`);
    parts.push(`<div class="zone" data-zone="home" style="left:0;right:0;bottom:0;height:${nav}px"></div>`);
    parts.push(`<div class="zone" data-zone="back-left" style="left:0;top:${bar}px;bottom:${nav}px;width:14px"></div>`);
    parts.push(`<div class="zone" data-zone="back-right" style="right:0;top:${bar}px;bottom:${nav}px;width:14px"></div>`);
    parts.push(`<div class="back-arrow" data-back>‹</div>`);
  }
  return parts.join('');
}

/** The home screen, with the app's icon in the first place, as after installing it. */
export function drawHome(s: ChromeState): string {
  const { width, height } = screenSize(s.spec, s.config.orientation);
  const safe = safeArea(s.spec, s.config.orientation);
  const name = esc(s.appName);
  const icon = s.icon ? `style="--icon-bg:url('${s.icon}')"` : '';
  const letter = s.icon ? '' : esc(s.appName.trim().charAt(0).toUpperCase() || 'A');
  const cols = s.spec.tablet ? 6 : s.config.orientation === 'portrait' ? 4 : 7;
  const cell = (width - safe.left - safe.right - 24) / cols;
  const x = safe.left + 12 + (cell - 76) / 2;
  const y = safe.top + (s.spec.platform === 'ios' ? 18 : height * 0.45);
  const app = `<button class="app" data-app style="left:${x}px;top:${y}px"><div class="icon" ${icon}>${letter}</div><span>${name}</span></button>`;
  const extra = s.spec.platform === 'ios'
    ? (safe.bottom > 0 && s.config.orientation === 'portrait' ? `<div class="dock" style="bottom:${safe.bottom - 14}px"></div>` : '')
    : `<div class="search" style="bottom:${safe.bottom + 24}px">Search</div>`;
  return app + extra;
}

/** What the Dynamic Island shows for the Action button: silent mode on or off. */
export const silentContent = (silent: boolean) => `<div class="content"><span class="bell ${silent ? '' : 'ring'}">${BELL}</span><span>${silent ? 'Silent Mode' : 'Ring'}</span><span style="color:${silent ? '#ff9f0a' : '#8e8e93'}">${silent ? 'On' : 'Off'}</span></div>`;
