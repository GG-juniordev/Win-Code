// The IDE's side of the simulated phones: their settings, the events they send, and when IDE menus cover them.
import type { PreviewPlatform } from '@shared/frameworks';
import type { HardwareAction, Rect, ViewportConfig } from '@shared/viewport';
import { api, baseName, get, set, toast } from '../store';

const owners = new Map<string, { platform: PreviewPlatform; nudge: () => void }>();

export function registerViewport(id: string, platform: PreviewPlatform, nudge: () => void) { owners.set(id, { platform, nudge }); }
export function unregisterViewport(id: string) { owners.delete(id); }

export function updateViewport(platform: PreviewPlatform, patch: Partial<ViewportConfig>) {
  set((s) => ({ viewports: { ...s.viewports, [platform]: { ...s.viewports[platform], ...patch, platform } } }));
  localStorage.setItem('viewports', JSON.stringify(get().viewports));
}

/** Runs a hardware button or Simulator command on every phone shown for the platform, or on all of them. */
export function pressAll(action: HardwareAction, platform?: PreviewPlatform) {
  for (const [id, o] of owners) if (!platform || o.platform === platform) void api.invoke('viewport:hardware', id, action).catch(() => {});
}

export function setupViewportEvents() {
  api.on('viewport:event', (e) => {
    const owner = owners.get(e.id);
    switch (e.type) {
      case 'config': if (owner) updateViewport(owner.platform, e.config); break;
      // Shortcuts typed while a phone had focus run here, as if typed in the IDE.
      case 'shortcut': dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true })); break;
      case 'screenshot': toast(`Saved “${baseName(e.path)}” to the desktop`); break;
      case 'crashed': toast(`The preview’s page stopped (${e.reason}). Run the app again to reload it.`, true); break;
      case 'haptic': owner?.nudge(); break;
    }
  });
}

/** IDE menus, popovers and dialogs. A native phone screen would draw over them, so a screen they cover hides behind a picture. */
const OVERLAYS = '.popover, .modal, [role="menu"], [role="dialog"], [role="alertdialog"]';
const intersects = (a: DOMRect, b: Rect) => a.width > 0 && a.height > 0 && a.left < b.x + b.width && a.right > b.x && a.top < b.y + b.height && a.bottom > b.y;

/** Whether the screen must hide: covered by an IDE overlay, or not wholly inside the part of the canvas that shows. */
export function covered(screen: Rect, visible: DOMRect | null): boolean {
  if (visible && (screen.x < visible.left - 1 || screen.y < visible.top - 1 || screen.x + screen.width > visible.right + 1 || screen.y + screen.height > visible.bottom + 1)) return true;
  for (const el of document.querySelectorAll(OVERLAYS)) if (intersects(el.getBoundingClientRect(), screen)) return true;
  return false;
}

