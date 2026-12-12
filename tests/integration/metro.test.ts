// Runs a real Expo preview through Metro. Needs an Expo app with its packages installed, including react-native-web and
// react-dom, named by WINCODE_EXPO_FIXTURE. The test rewrites its App.tsx and puts it back afterwards.
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewUrl } from '@shared/frameworks';
import { detectFramework } from '../../src/main/services/frameworks/detect';
import { freePort } from '../../src/main/services/frameworks/engine';
import { MetroSession } from '../../src/main/services/frameworks/metro';
import { ProcessHost } from '../../src/main/services/process/processHost';

const root = process.env.WINCODE_EXPO_FIXTURE ?? '';

describe.runIf(root && existsSync(join(root, 'node_modules')))('Expo preview', () => {
  let host: ProcessHost;
  let browser: Browser;
  let session: MetroSession;
  let original = '';
  let pages: Record<'ios' | 'android', import('playwright').Page>;
  const lines: string[] = [];
  const app = join(root, 'App.tsx');
  const source = (version: string) => `import { Platform, Text, View } from 'react-native';\nimport Badge from './Badge';\n\nexport default function App() {\n  return (\n    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>\n      <Text testID="report">${version} {Platform.OS} <Badge /></Text>\n    </View>\n  );\n}\n`;

  beforeAll(async () => {
    original = await readFile(app, 'utf8');
    await writeFile(app, source('v1'));
    await writeFile(join(root, 'Badge.tsx'), "import { Text } from 'react-native';\nexport default function Badge() { return <Text>shared badge</Text>; }\n");
    await writeFile(join(root, 'Badge.ios.tsx'), "import { Text } from 'react-native';\nexport default function Badge() { return <Text>ios badge</Text>; }\n");
    host = new ProcessHost();
    browser = await chromium.launch();
    const info = (await detectFramework(root))!;
    session = new MetroSession({ root, info, events: { state: () => {}, output: (_, __, l) => lines.push(l), issues: () => {} } }, host, { mode: 'preview', platforms: ['ios', 'android'] }, freePort);
  }, 60_000);

  afterAll(async () => {
    await session?.shutdown();
    host?.dispose();
    await browser?.close();
    if (original) await writeFile(app, original);
    for (const f of ['Badge.tsx', 'Badge.ios.tsx']) await rm(join(root, f), { force: true });
  }, 60_000);

  it('previews as iOS and Android from one Metro, with each platform’s own files, and applies edits with Fast Refresh', async () => {
    await session.launch();
    expect(session.info.state, lines.slice(-40).join('\n')).toBe('running');
    const insets = { top: 62, bottom: 34, left: 0, right: 0 };
    const ios = await browser.newPage({ viewport: { width: 402, height: 874 } });
    const android = await browser.newPage({ viewport: { width: 412, height: 923 } });
    for (const page of [ios, android]) page.on('pageerror', (e) => lines.push(`page error: ${e.message}`));
    await ios.goto(previewUrl(session.info.url!, 'ios', insets));
    await android.goto(previewUrl(session.info.url!, 'android', insets));
    const report = (page: typeof ios) => page.locator('[data-testid="report"]').textContent({ timeout: 1000 }).catch(() => null);
    await expect.poll(() => report(ios), { timeout: 180_000, message: lines.slice(-40).join('\n') }).toBe('v1 ios ios badge');
    await expect.poll(() => report(android), { timeout: 120_000 }).toBe('v1 android shared badge');

    await ios.evaluate(() => { (window as any).__kept = true; });
    await writeFile(app, source('v2'));
    await expect.poll(() => report(ios), { timeout: 60_000 }).toBe('v2 ios ios badge');
    // Fast Refresh changed the page in place, so it was not loaded again.
    expect(await ios.evaluate(() => (window as any).__kept)).toBe(true);
    pages = { ios, android };
  }, 600_000);

  it('moves KeyboardAvoidingView out of the keyboard’s way, and gives Android’s back gesture to BackHandler', async () => {
    await writeFile(app, `import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, KeyboardAvoidingView, Text, View } from 'react-native';

export default function App() {
  const [seen, setSeen] = useState('none');
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardWillShow', (e) => setSeen('willShow ' + e.endCoordinates.height)),
      Keyboard.addListener('keyboardDidShow', (e) => setSeen((s) => s + ' didShow ' + e.endCoordinates.screenY)),
      Keyboard.addListener('keyboardDidHide', () => setSeen('hidden ' + Keyboard.isVisible())),
      BackHandler.addEventListener('hardwareBackPress', () => { setSeen('back'); return true; }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View style={{ flex: 1 }}><Text testID="seen">{seen}</Text></View>
      <View testID="footer" style={{ height: 50 }} />
    </KeyboardAvoidingView>
  );
}
`);
    const { ios, android } = pages;
    const seen = (page: typeof ios) => page.locator('[data-testid="seen"]').textContent({ timeout: 1000 }).catch(() => null);
    const footer = (page: typeof ios) => page.locator('[data-testid="footer"]').evaluate((e) => Math.round(e.getBoundingClientRect().bottom)).catch(() => null);
    await expect.poll(() => seen(ios), { timeout: 60_000 }).toBe('none');
    const height = await ios.evaluate(() => innerHeight);
    expect(await footer(ios)).toBe(height);
    // What the simulated phone posts as its keyboard slides up.
    const keyboard = (page: typeof ios, phase: 'show' | 'hide') => page.evaluate(([phase, h]) => window.postMessage({ wincode: 'keyboard', phase, height: 336, duration: 250, screenWidth: innerWidth, screenHeight: h }, '*'), [phase, height] as const);
    await keyboard(ios, 'show');
    await expect.poll(() => seen(ios), { timeout: 5_000 }).toBe(`willShow 336 didShow ${height - 336}`);
    await expect.poll(() => footer(ios), { timeout: 5_000 }).toBe(height - 336);
    await keyboard(ios, 'hide');
    await expect.poll(() => seen(ios), { timeout: 5_000 }).toBe('hidden false');
    await expect.poll(() => footer(ios), { timeout: 5_000 }).toBe(height);

    // Android has no keyboardWill events, and its back gesture asks BackHandler.
    await expect.poll(() => seen(android), { timeout: 60_000 }).toBe('none');
    await keyboard(android, 'show');
    await expect.poll(() => seen(android), { timeout: 5_000 }).toBe(`none didShow ${height - 336}`);
    await android.evaluate(() => window.postMessage({ wincode: 'back' }, '*'));
    await expect.poll(() => seen(android), { timeout: 5_000 }).toBe('back');
  }, 120_000);
});
