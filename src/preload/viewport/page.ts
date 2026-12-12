// Runs in each simulated phone screen's own JavaScript world, before the app's scripts. The preload hands it over whole,
// so it uses nothing from outside the function.
// It makes the page behave like an app on a phone:
// - Sleeping and going to the home screen hide the app, so Flutter and React Native see it go to the background.
// - navigator.vibrate, which Flutter's HapticFeedback and React Native's Vibration call, shows on the phone frame.
// - Pinching does not zoom the page, as native apps do not zoom.
// - Focused text fields have no focus ring.
export function pageMain(): void {
  const w = window as Window & { __wincodePage?: boolean };

  if (w.__wincodePage) return;
  w.__wincodePage = true;

  let hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  const hasFocus = Document.prototype.hasFocus;
  document.hasFocus = function (this: Document) { return !hidden && hasFocus.call(this); };
  addEventListener('message', (e) => {
    const d = e.data as { wincode?: string; hidden?: boolean } | null;
    if (e.origin !== location.origin || !d || d.wincode !== 'lifecycle' || d.hidden === hidden) return;
    hidden = d.hidden === true;
    if (hidden) dispatchEvent(new FocusEvent('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    if (!hidden) dispatchEvent(new FocusEvent('focus'));
  });

  navigator.vibrate = function vibrate(pattern: number | Iterable<number>) {
    postMessage({ wincode: 'haptic', pattern: typeof pattern === 'number' ? [pattern] : [...pattern] }, '*');
    return true;
  };

  // Touch does not draw the browser's focus ring around a text field, as on a phone. The rule weighs nothing, so an
  // outline the app sets itself still shows.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':where(*):focus-visible { outline: none; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

  // Flutter's engine replaces the page's viewport tag a while after it starts, with one that allows zooming. Without
  // one, a phone lays the page out 980 points wide, so the tag is kept in place and locked.
  const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  const lock = () => {
    const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]');
    for (const tag of tags) if (tag.content !== VIEWPORT) tag.content = VIEWPORT;
    if (tags.length || !document.documentElement) return;
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = VIEWPORT;
    (document.head || document.documentElement).append(meta);
  };
  new MutationObserver(lock).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
  lock();
}
