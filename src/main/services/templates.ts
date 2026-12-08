// New-project templates.
import type { TemplateId } from '@shared/types';

const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
const INFO = { author: 'xcode', version: 1 };
const header = (file: string, name: string) => `//\n//  ${file}\n//  ${name}\n//\n\n`;

// The showcase app lives in examples/, where it is also the preview engine's stress test.
const SHOWCASE = import.meta.glob('../../../examples/PulseGlassDemo/PulseGlassDemo/**/*.{swift,json}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function templateFiles(template: TemplateId, name: string, bundlePrefix: string): Record<string, string> {
  const type = name.replace(/\W/g, '_');
  const ignore = '.build/\n.swiftpm/\n.wincode/\nDerivedData/\nxcuserdata/\n*.xcuserstate\n';
  if (template === 'showcase') {
    return {
      '.gitignore': ignore,
      [`${name}.xcodeproj/project.pbxproj`]: pbxproj(name, `${bundlePrefix}.${name.replace(/_/g, '-')}`, '17.0'),
      ...Object.fromEntries(Object.entries(SHOWCASE).map(([path, text]) => [`${name}/${path.split('/PulseGlassDemo/PulseGlassDemo/')[1]}`.replace('PulseGlassDemoApp', `${type}App`), text.replace(/PulseGlassDemoApp/g, `${type}App`)])),
    };
  }
  if (template === 'ios-app') {
    return {
      '.gitignore': ignore,
      [`${name}.xcodeproj/project.pbxproj`]: pbxproj(name, `${bundlePrefix}.${name.replace(/_/g, '-')}`),
      [`${name}/${type}App.swift`]: `${header(`${type}App.swift`, name)}import SwiftUI

@main
struct ${type}App: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`,
      [`${name}/ContentView.swift`]: `${header('ContentView.swift', name)}import SwiftUI

struct ContentView: View {
    var body: some View {
        VStack {
            Image(systemName: "globe")
                .imageScale(.large)
                .foregroundStyle(.tint)
            Text("Hello, world!")
        }
        .padding()
    }
}

#Preview {
    ContentView()
}
`,
      [`${name}/Assets.xcassets/Contents.json`]: json({ info: INFO }),
      [`${name}/Assets.xcassets/AccentColor.colorset/Contents.json`]: json({ colors: [{ idiom: 'universal' }], info: INFO }),
      [`${name}/Assets.xcassets/AppIcon.appiconset/Contents.json`]: json({ images: [{ idiom: 'universal', platform: 'ios', size: '1024x1024' }], info: INFO }),
    };
  }
  const exe = template === 'cli';
  const body = exe
    ? { [`Sources/${name}/main.swift`]: `${header('main.swift', name)}print("Hello, world!")\n` }
    : {
        [`Sources/${name}/${type}.swift`]: `${header(`${type}.swift`, name)}public struct ${type} {\n    public var text = "Hello, world!"\n\n    public init() {}\n}\n`,
        [`Tests/${name}Tests/${type}Tests.swift`]: `import Testing\n@testable import ${type}\n\n@Test func greeting() {\n    #expect(${type}().text == "Hello, world!")\n}\n`,
      };
  const product = exe ? '' : `    products: [.library(name: "${name}", targets: ["${name}"])],\n`;
  const targets = exe ? `        .executableTarget(name: "${name}"),\n` : `        .target(name: "${name}"),\n        .testTarget(name: "${name}Tests", dependencies: ["${name}"]),\n`;
  return { '.gitignore': ignore, 'Package.swift': `// swift-tools-version: 6.0\nimport PackageDescription\n\nlet package = Package(\n    name: "${name}",\n${product}    targets: [\n${targets}    ]\n)\n`, ...body };
}

/** An Xcode 16 project whose source folder is synchronized, so adding files never edits it. */
function pbxproj(name: string, bundleId: string, minimum = '26.0'): string {
  const id = (n: number) => `A1C0DE00000000000000${n.toString(16).toUpperCase().padStart(4, '0')}`;
  const [PROJECT, MAIN, PRODUCTS, APP, SOURCES, TARGET, PHASE_S, PHASE_F, PHASE_R, LIST_P, LIST_T, DEBUG_P, RELEASE_P, DEBUG_T, RELEASE_T] = Array.from({ length: 15 }, (_, i) => id(i + 1));
  const config = (cid: string, label: string, settings: Record<string, string>) => `\t\t${cid} /* ${label} */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${Object.entries(settings).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `\t\t\t\t${/^[\w.]+$/.test(k) ? k : `"${k}"`} = ${/^[\w.\/]+$/.test(v) ? v : JSON.stringify(v)};\n`).join('')}\t\t\t};\n\t\t\tname = ${label};\n\t\t};\n`;
  const shared = { ALWAYS_SEARCH_USER_PATHS: 'NO', CLANG_ENABLE_MODULES: 'YES', CLANG_ENABLE_OBJC_ARC: 'YES', IPHONEOS_DEPLOYMENT_TARGET: minimum, SDKROOT: 'iphoneos' };
  const target = {
    ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon', ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME: 'AccentColor', CODE_SIGN_STYLE: 'Automatic', CURRENT_PROJECT_VERSION: '1', DEVELOPMENT_TEAM: '', ENABLE_PREVIEWS: 'YES', GENERATE_INFOPLIST_FILE: 'YES',
    INFOPLIST_KEY_UIApplicationSceneManifest_Generation: 'YES', INFOPLIST_KEY_UILaunchScreen_Generation: 'YES', INFOPLIST_KEY_UISupportedInterfaceOrientations: 'UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
    MARKETING_VERSION: '1.0', PRODUCT_BUNDLE_IDENTIFIER: bundleId, PRODUCT_NAME: '$(TARGET_NAME)', SWIFT_VERSION: '5.0', TARGETED_DEVICE_FAMILY: '1,2',
  };
  const list = (lid: string, owner: string, a: string, b: string) => `\t\t${lid} /* Build configuration list for ${owner} */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${a} /* Debug */,\n\t\t\t\t${b} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};\n`;
  const phase = (pid: string, isa: string, label: string) => `\t\t${pid} /* ${label} */ = {\n\t\t\tisa = ${isa};\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n`;
  const n = /^[\w.]+$/.test(name) ? name : `"${name}"`;
  return `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 77;
	objects = {
		${APP} /* ${name}.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = "${name}.app"; sourceTree = BUILT_PRODUCTS_DIR; };
		${SOURCES} /* ${name} */ = {
			isa = PBXFileSystemSynchronizedRootGroup;
			path = ${n};
			sourceTree = "<group>";
		};
${phase(PHASE_F, 'PBXFrameworksBuildPhase', 'Frameworks')}		${MAIN} = {
			isa = PBXGroup;
			children = (
				${SOURCES} /* ${name} */,
				${PRODUCTS} /* Products */,
			);
			sourceTree = "<group>";
		};
		${PRODUCTS} /* Products */ = {
			isa = PBXGroup;
			children = (
				${APP} /* ${name}.app */,
			);
			name = Products;
			sourceTree = "<group>";
		};
		${TARGET} /* ${name} */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = ${LIST_T};
			buildPhases = (
				${PHASE_S} /* Sources */,
				${PHASE_F} /* Frameworks */,
				${PHASE_R} /* Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			fileSystemSynchronizedGroups = (
				${SOURCES} /* ${name} */,
			);
			name = ${n};
			packageProductDependencies = (
			);
			productName = ${n};
			productReference = ${APP} /* ${name}.app */;
			productType = "com.apple.product-type.application";
		};
		${PROJECT} /* Project object */ = {
			isa = PBXProject;
			attributes = {
				BuildIndependentTargetsInParallel = 1;
				LastSwiftUpdateCheck = 1600;
				LastUpgradeCheck = 1600;
			};
			buildConfigurationList = ${LIST_P};
			developmentRegion = en;
			hasScannedForEncodings = 0;
			knownRegions = (
				en,
				Base,
			);
			mainGroup = ${MAIN};
			minimizedProjectReferenceProxies = 1;
			preferredProjectObjectVersion = 77;
			productRefGroup = ${PRODUCTS} /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				${TARGET} /* ${name} */,
			);
		};
${phase(PHASE_R, 'PBXResourcesBuildPhase', 'Resources')}${phase(PHASE_S, 'PBXSourcesBuildPhase', 'Sources')}${config(DEBUG_P, 'Debug', { ...shared, DEBUG_INFORMATION_FORMAT: 'dwarf', ENABLE_TESTABILITY: 'YES', GCC_OPTIMIZATION_LEVEL: '0', ONLY_ACTIVE_ARCH: 'YES', SWIFT_ACTIVE_COMPILATION_CONDITIONS: 'DEBUG $(inherited)', SWIFT_OPTIMIZATION_LEVEL: '-Onone' })}${config(RELEASE_P, 'Release', { ...shared, DEBUG_INFORMATION_FORMAT: 'dwarf-with-dsym', SWIFT_COMPILATION_MODE: 'wholemodule', VALIDATE_PRODUCT: 'YES' })}${config(DEBUG_T, 'Debug', target)}${config(RELEASE_T, 'Release', target)}${list(LIST_P, `PBXProject "${name}"`, DEBUG_P, RELEASE_P)}${list(LIST_T, `PBXNativeTarget "${name}"`, DEBUG_T, RELEASE_T)}	};
	rootObject = ${PROJECT} /* Project object */;
}
`;
}
