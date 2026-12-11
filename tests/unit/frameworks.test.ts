import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewUrl, type FrameworkInfo } from '@shared/frameworks';
import { bundleIdFromPbxproj, detectFramework, packageManager } from '../../src/main/services/frameworks/detect';
import { parseToolOutput } from '../../src/main/services/frameworks/diagnostics';
import { parseDaemonLine, previewImport, writePreviewEntry } from '../../src/main/services/frameworks/flutter';
import { writeMetroFiles } from '../../src/main/services/frameworks/metro';
import { atLeast, parseFlutterVersion } from '../../src/main/services/frameworks/sdk';
import { LineSplitter } from '../../src/main/services/process/text';
import { commandFor, quoteForCmd } from '../../src/main/services/process/winSpawn';

const ROOT = 'C:\\work\\app';
const FIXTURE = join(import.meta.dirname, '..', 'fixtures', 'FlutterPreview');

describe('tool output', () => {
  it('reads Dart compiler errors, including the web compiler’s file URIs', () => {
    const issues = parseToolOutput([
      "lib/main.dart:5:29: Error: Expected ';' after this.",
      '  runApp(const PreviewApp())',
      '                            ^',
      'org-dartlang-app:///lib/home.dart:12:3: Warning: Operand of null-aware operation has type which excludes null.',
      'lib/main.dart:3:1: Context: This is the earlier declaration.',
      'package:flutter_preview/widgets/card.dart:8:10: Error: The getter is not defined.',
    ].join('\n'), ROOT);
    expect(issues).toEqual([
      { severity: 'error', message: "Expected ';' after this.", file: 'C:\\work\\app\\lib\\main.dart', line: 5, column: 29, source: 'build' },
      { severity: 'warning', message: 'Operand of null-aware operation has type which excludes null.', file: 'C:\\work\\app\\lib\\home.dart', line: 12, column: 3, source: 'build' },
      { severity: 'error', message: 'The getter is not defined.', file: 'C:\\work\\app\\lib\\widgets\\card.dart', line: 8, column: 10, source: 'build' },
    ]);
  });

  it('reads Kotlin, Java and Gradle failures', () => {
    const issues = parseToolOutput([
      'e: file:///C:/work/app/android/app/src/main/kotlin/MainActivity.kt:12:5 Unresolved reference: foo',
      'w: C:\\work\\app\\android\\app\\Old.kt: (3, 9): Parameter is never used',
      'C:\\work\\app\\android\\app\\src\\main\\java\\Foo.java:7: error: cannot find symbol',
      '',
      'FAILURE: Build failed with an exception.',
      '',
      '* What went wrong:',
      "Execution failed for task ':app:compileDebugKotlin'.",
      '> A failure occurred while executing org.jetbrains.kotlin.compilerRunner.GradleCompilerRunnerWithWorkers$GradleKotlinCompilerWorkAction',
      '',
      '* Try:',
      '> Run with --stacktrace option to get the stack trace.',
    ].join('\n'), ROOT);
    expect(issues.map((i) => [i.severity, i.file, i.line, i.column, i.message])).toEqual([
      ['error', 'C:\\work\\app\\android\\app\\src\\main\\kotlin\\MainActivity.kt', 12, 5, 'Unresolved reference: foo'],
      ['warning', 'C:\\work\\app\\android\\app\\Old.kt', 3, 9, 'Parameter is never used'],
      ['error', 'C:\\work\\app\\android\\app\\src\\main\\java\\Foo.java', 7, undefined, 'cannot find symbol'],
      ['error', undefined, undefined, undefined, "Execution failed for task ':app:compileDebugKotlin'. A failure occurred while executing org.jetbrains.kotlin.compilerRunner.GradleCompilerRunnerWithWorkers$GradleKotlinCompilerWorkAction"],
    ]);
  });

  it('reads Metro errors and explains failed installs', () => {
    const issues = parseToolOutput([
      'Web Bundling failed 812ms index.ts (412 modules)',
      'SyntaxError: C:\\work\\app\\App.tsx: Unexpected token, expected "," (14:8)',
      'Unable to resolve module ./Missing from C:\\work\\app\\App.tsx: ',
      '',
      '  3 | import { StatusBar } from \'expo-status-bar\';',
      '> 4 | import Missing from \'./Missing\';',
      'adb: failed to install app.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package signatures do not match]',
    ].join('\n'), ROOT);
    expect(issues[0]).toMatchObject({ file: 'C:\\work\\app\\App.tsx', line: 14, column: 9, message: 'Unexpected token, expected ","' });
    expect(issues[1]).toMatchObject({ file: 'C:\\work\\app\\App.tsx', line: 4, message: 'Unable to resolve module ./Missing' });
    expect(issues[2].message).toMatch(/^A copy of this app signed with a different key.*\(INSTALL_FAILED_UPDATE_INCOMPATIBLE\)$/);
  });

  it('keeps only the text after a carriage return, as a terminal would show it', () => {
    const s = new LineSplitter();
    expect(s.push('Compiling 10%\rCompiling 100%\nDo')).toEqual(['Compiling 100%']);
    expect(s.push('ne\x1b[32m!\x1b[0m\r\n')).toEqual(['Done!']);
    expect(s.end()).toEqual([]);
  });
});

describe('batch files', () => {
  it('quotes only what cmd.exe would split, and refuses what it would expand', () => {
    expect(quoteForCmd('run')).toBe('run');
    expect(quoteForCmd('C:\\Program Files\\Flutter\\')).toBe('"C:\\Program Files\\Flutter\\\\"');
    expect(quoteForCmd('a&b')).toBe('"a&b"');
    expect(quoteForCmd('')).toBe('""');
    for (const bad of ['%PATH%', 'say "hi"', 'a^b', 'two\nlines']) expect(() => quoteForCmd(bad)).toThrow();
  });
  it('runs batch files through cmd.exe and programs directly', () => {
    expect(commandFor('C:\\flutter\\bin\\flutter.bat', ['run', '--machine'])).toMatchObject({ args: ['/d', '/v:off', '/s', '/c', '"C:\\flutter\\bin\\flutter.bat run --machine"'], verbatim: true });
    expect(commandFor('C:\\node\\node.exe', ['a b'])).toEqual({ file: 'C:\\node\\node.exe', args: ['a b'], verbatim: false });
  });
});

describe('Flutter', () => {
  it('tells daemon messages from ordinary output', () => {
    expect(parseDaemonLine('[{"event":"app.started","params":{"appId":"a1"}}]')).toEqual([{ event: 'app.started', params: { appId: 'a1' } }]);
    expect(parseDaemonLine('[{"id":2,"result":{"code":0,"message":""}}]')).toEqual([{ id: 2, result: { code: 0, message: '' } }]);
    expect(parseDaemonLine('Launching lib/main.dart on Web Server in debug mode...')).toBeNull();
    expect(parseDaemonLine('[{broken')).toBeNull();
  });

  it('reads the SDK version through notices printed before it', () => {
    const out = 'Flutter assets will be downloaded from a mirror.\n{\n  "frameworkVersion": "3.50.0",\n  "dartSdkVersion": "3.14.0 (build 3.14.0-1.0.dev)",\n  "flutterRoot": "C:\\\\flutter"\n}\n';
    expect(parseFlutterVersion(out)).toEqual({ flutter: '3.50.0', dart: '3.14.0', root: 'C:\\flutter' });
    expect(atLeast('3.50.0', '3.19')).toBe(true);
    expect(atLeast('3.19.0-0.1.pre', '3.19')).toBe(true);
    expect(atLeast('3.16.9', '3.19')).toBe(false);
  });

  it('detects a Flutter project and generates its preview entry point', async () => {
    const info = (await detectFramework(FIXTURE))!;
    expect(info).toMatchObject({ framework: 'flutter', name: 'flutter_preview', version: '1.0.0+1', entry: 'lib/main.dart', constraints: { dart: '^3.3.0' }, platforms: ['web'] });
    expect(info.dependencies).toContainEqual({ name: 'flutter', version: 'sdk: flutter', dev: false });
    expect(previewImport(info)).toBe('package:flutter_preview/main.dart');
    expect(previewImport({ ...info, entry: 'tool/run.dart' })).toBe('../../tool/run.dart');
    const root = await mkdtemp(join(tmpdir(), 'wincode-entry-'));
    try {
      expect(await writePreviewEntry(root, info)).toBe('.dart_tool/wincode/preview_main.dart');
      const dart = await readFile(join(root, '.dart_tool', 'wincode', 'preview_main.dart'), 'utf8');
      expect(dart).toContain("import 'package:flutter_preview/main.dart' as app;");
      expect(dart).toContain('wrapWithDefaultView');
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('warns about plugins that have no web version', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wincode-plugins-'));
    try {
      const plugin = (name: string, platforms: string) => mkdir(join(root, 'cache', name), { recursive: true }).then(() => writeFile(join(root, 'cache', name, 'pubspec.yaml'), `name: ${name}\nflutter:\n  plugin:\n    platforms:\n${platforms}`));
      await plugin('camera', '      android:\n        package: x\n      ios:\n        pluginClass: X\n');
      await plugin('url_launcher', '      android:\n        default_package: a\n      web:\n        default_package: w\n');
      await mkdir(join(root, '.dart_tool'));
      await writeFile(join(root, '.dart_tool', 'package_config.json'), JSON.stringify({ packages: ['camera', 'url_launcher'].map((name) => ({ name, rootUri: `../cache/${name}` })) }));
      await writeFile(join(root, 'pubspec.yaml'), 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n  camera: ^1.0.0\n  url_launcher: ^6.0.0\n');
      const info = (await detectFramework(root))!;
      expect(info.warnings.map((w) => w.message)).toEqual(['camera has no web version, so it does nothing in the preview. It works on Android, iOS: run on a phone to try it.']);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe('React Native', () => {
  it('detects Expo and bare React Native projects', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wincode-rn-'));
    try {
      await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'shop', main: 'index.ts', dependencies: { expo: '~58.1.2', react: '19.3.0', 'react-native': '0.88.2', 'expo-router': '~7.0.0' } }));
      await writeFile(join(root, 'app.json'), JSON.stringify({ expo: { version: '2.1.0', ios: { bundleIdentifier: 'com.example.shop' }, android: { package: 'com.example.shop' } } }));
      await writeFile(join(root, 'yarn.lock'), '');
      const expo = (await detectFramework(root))!;
      expect(expo).toMatchObject({ framework: 'expo', name: 'shop', version: '2.1.0', entry: 'index.ts', packageManager: 'yarn', newArch: true, router: true, bundleId: 'com.example.shop', applicationId: 'com.example.shop', constraints: { reactNative: '0.88.2', expo: '~58.1.2' } });
      expect(expo.warnings[0].message).toBe('The preview runs your app with React Native for Web, which needs react-native-web and react-dom. Install with: npx expo install react-native-web react-dom @expo/metro-runtime');

      await rm(join(root, 'app.json'));
      await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'bare', dependencies: { react: '18.2.0', 'react-native': '0.72.4', 'react-native-web': '0.19.0', 'react-dom': '18.2.0' } }));
      await writeFile(join(root, 'index.js'), '');
      await mkdir(join(root, 'android', 'app'), { recursive: true });
      await writeFile(join(root, 'android', 'app', 'build.gradle'), 'android {\n  namespace "com.bare"\n  defaultConfig {\n    applicationId "com.bare.app"\n  }\n}\n');
      const bare = (await detectFramework(root))!;
      expect(bare).toMatchObject({ framework: 'react-native', entry: 'index.js', newArch: false, applicationId: 'com.bare.app', platforms: ['android'], warnings: [] });
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('reads helpers for bundle ids and lockfiles', () => {
    expect(bundleIdFromPbxproj('PRODUCT_BUNDLE_IDENTIFIER = "$(PRODUCT_BUNDLE_IDENTIFIER)";\nPRODUCT_BUNDLE_IDENTIFIER = dev.wincode.counter.RunnerTests;\nPRODUCT_BUNDLE_IDENTIFIER = dev.wincode.counter;')).toBe('dev.wincode.counter');
    expect(packageManager(new Set(['pnpm-lock.yaml']))).toBe('pnpm');
    expect(packageManager(new Set(['package-lock.json']))).toBe('npm');
  });

  describe('Metro configuration', () => {
    let root = '';
    let config: any;
    const info: FrameworkInfo = { framework: 'react-native', name: 'bare', platforms: [], constraints: {}, dependencies: [], entry: 'index.js', warnings: [] };
    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), 'wincode-metro-'));
      await writeFile(join(root, 'metro.config.js'), "module.exports = { transformerPath: 'C:/base/worker.js', resolver: { platforms: ['ios', 'android'] }, transformer: {}, serializer: { getModulesRunBeforeMainModule: () => ['InitializeCore'] }, server: {} };\n");
      const files = await writeMetroFiles(root, info);
      expect(files.bundle).toBe('index');
      config = await createRequire(import.meta.url)(files.config);
    });
    afterAll(() => rm(root, { recursive: true, force: true }));

    const resolve = (origin: string, name: string, flavor?: string) => config.resolver.resolveRequest({
      originModulePath: join(root, origin),
      customResolverOptions: flavor ? { wincodePlatform: flavor } : {},
      // Stands in for Metro: finds .ios files only for ./Button.
      resolveRequest: (_: unknown, n: string, platform: string) => ({ type: 'sourceFile', filePath: platform === 'ios' && n === './Button' ? join(root, 'Button.ios.tsx') : `${platform}:${n}` }),
    }, name, 'web');

    it('gives the app’s own code a shim for the imitated platform', () => {
      expect(resolve('App.tsx', 'react-native', 'ios').filePath).toBe(join(root, '.wincode', 'metro', 'shims', 'ios.js'));
      expect(resolve('App.tsx', 'react-native', 'android').filePath).toBe(join(root, '.wincode', 'metro', 'shims', 'android.js'));
      expect(resolve('node_modules\\lib\\index.js', 'react-native', 'ios').filePath).toBe('web:react-native');
      expect(resolve('App.tsx', 'react-native').filePath).toBe('web:react-native');
      expect(resolve('App.tsx', 'react-native-web/dist/exports/Platform', 'ios').filePath).toBe(join(root, '.wincode', 'metro', 'shims', 'ios-Platform.js'));
      expect(resolve('App.tsx', 'react-native-web/dist/cjs/exports/AppRegistry', 'android').filePath).toBe(join(root, '.wincode', 'metro', 'shims', 'android-AppRegistry.js'));
      expect(resolve('node_modules\\expo\\index.js','react-native-web/dist/exports/Platform', 'ios').filePath).toBe('web:react-native-web/dist/exports/Platform');
    });
    it('prefers .ios files in the app’s own code, and web files elsewhere', () => {
      expect(resolve('App.tsx', './Button', 'ios').filePath).toBe(join(root, 'Button.ios.tsx'));
      expect(resolve('App.tsx', './Card', 'ios').filePath).toBe('web:./Card');
      expect(resolve('node_modules\\ui\\index.js', './Button', 'ios').filePath).toBe('web:./Button');
    });
    it('adds the web platform, skips phone start-up code and wraps the transformer', () => {
      expect(config.resolver.platforms).toEqual(['ios', 'android', 'web']);
      expect(config.serializer.getModulesRunBeforeMainModule()).toEqual([]);
      expect(config.transformer.wincodeBaseTransformer).toBe('C:/base/worker.js');
      expect(config.transformerPath).toBe(join(root, '.wincode', 'metro', 'transformer.cjs'));
    });
    it('serves a preview page that loads the bundle for the imitated platform', async () => {
      const res = { status: 0, body: '', writeHead(s: number) { this.status = s; }, end(b: string) { this.body = b; } };
      const handler = config.server.enhanceMiddleware(() => { throw new Error('not for Metro'); });
      handler({ url: '/__wincode/preview.html?wincode_platform=android&top=24&bottom=16', socket: { localPort: 8081 } }, res, () => {});
      await expect.poll(() => res.status).toBe(200);
      expect(res.body).toContain('<script src="/index.bundle?platform=web&dev=true&minify=false&resolver.wincodePlatform=android"></script>');
      expect(res.body).toContain('--wincode-safe-area-top: 24px;');
      expect(res.body).toContain('"platform":"android"');
    });
    it('lets the app’s own files read Platform.OS at run time', async () => {
      await writeFile(join(root, 'fake-worker.cjs'), 'module.exports = { transform: (c, r, f, d, o) => o, getCacheKey: () => "base" };');
      const transformer = createRequire(import.meta.url)(join(root, '.wincode', 'metro', 'transformer.cjs'));
      const cfg = { wincodeBaseTransformer: join(root, 'fake-worker.cjs') };
      expect(transformer.transform(cfg, root, join(root, 'App.tsx'), null, { platform: 'web', inlinePlatform: true }).inlinePlatform).toBe(false);
      expect(transformer.transform(cfg, root, join(root, 'node_modules', 'x', 'i.js'), null, { platform: 'web', inlinePlatform: true }).inlinePlatform).toBe(true);
      expect(transformer.getCacheKey(cfg)).toBe('wincode-preview-1:base');
    });
  });
});

it('builds viewport addresses with the platform and safe areas', () => {
  expect(previewUrl('http://127.0.0.1:5000/__wincode/preview.html', 'ios', { top: 62, bottom: 34, left: 0, right: 0 })).toBe('http://127.0.0.1:5000/__wincode/preview.html?wincode_platform=ios&top=62&bottom=34&left=0&right=0');
});
