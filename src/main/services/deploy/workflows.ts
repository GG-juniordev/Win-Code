// The GitHub Actions workflows that build iPhone apps on macOS runners: Swift Xcode projects, Flutter apps and React
// Native or Expo apps. Each builds a signed .ipa with the secrets WinCode sets, or an unsigned one for Sideloadly.
import type { Framework } from '@shared/frameworks';

export const WORKFLOW = 'wincode-ios.yml';
/** Marks the workflow's version, so an older one in a project is offered an update. */
export const WORKFLOW_VERSION = 2;
export const workflowVersion = (text: string) => Number(/# wincode-workflow: (\d+)/.exec(text)?.[1] ?? (text ? 1 : 0));

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

export type WorkflowKind = 'swift' | Framework;
export interface WorkflowOptions { kind: WorkflowKind; project?: string; scheme?: string; packageManager?: string }

const HEADER = (name: string, simulator: boolean) => `# Created by WinCode. Builds the app on a macOS runner.
# wincode-workflow: ${WORKFLOW_VERSION}
name: ${name}
on:
  workflow_dispatch:
    inputs:
      signed:
        description: Build a signed IPA (needs the Apple secrets WinCode sets)
        type: boolean
        default: false
      ipa:
        description: ${simulator ? 'Build an unsigned IPA for Sideloadly or AltServer instead of a simulator app' : 'Build an IPA (always on for this project)'}
        type: boolean
        default: ${simulator ? 'false' : 'true'}
permissions:
  contents: read
`;

/** Puts the certificate in a keychain and the profile where Xcode looks, and names the profile for later steps. */
const INSTALL_SIGNING = `      - name: Install signing files
        if: \${{ inputs.signed }}
        env:
          CERTIFICATE: \${{ secrets.APPLE_CERTIFICATE_P12_BASE64 }}
          CERTIFICATE_PASSWORD: \${{ secrets.APPLE_CERTIFICATE_PASSWORD }}
          PROFILE: \${{ secrets.APPLE_PROVISIONING_PROFILE_BASE64 }}
        run: |
          if [ -z "$CERTIFICATE" ] || [ -z "$PROFILE" ]; then echo "::error::Set up signing in WinCode first: it adds the Apple secrets to this repository."; exit 1; fi
          KEYCHAIN="$RUNNER_TEMP/build.keychain-db"
          PASS=$(uuidgen)
          echo "$CERTIFICATE" | base64 --decode > "$RUNNER_TEMP/cert.p12"
          echo "$PROFILE" | base64 --decode > "$RUNNER_TEMP/app.mobileprovision"
          security create-keychain -p "$PASS" "$KEYCHAIN"
          security set-keychain-settings -lut 3600 "$KEYCHAIN"
          security unlock-keychain -p "$PASS" "$KEYCHAIN"
          security import "$RUNNER_TEMP/cert.p12" -P "$CERTIFICATE_PASSWORD" -A -t cert -f pkcs12 -k "$KEYCHAIN"
          security set-key-partition-list -S apple-tool:,apple: -k "$PASS" "$KEYCHAIN" > /dev/null
          security list-keychains -d user -s "$KEYCHAIN" login.keychain-db
          security cms -D -i "$RUNNER_TEMP/app.mobileprovision" > "$RUNNER_TEMP/profile.plist"
          UUID=$(/usr/libexec/PlistBuddy -c 'Print UUID' "$RUNNER_TEMP/profile.plist")
          echo "PROFILE_NAME=$(/usr/libexec/PlistBuddy -c 'Print Name' "$RUNNER_TEMP/profile.plist")" >> "$GITHUB_ENV"
          for DIR in "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"; do
            mkdir -p "$DIR"
            cp "$RUNNER_TEMP/app.mobileprovision" "$DIR/$UUID.mobileprovision"
          done
`;

/**
 * Signs only the app target with the profile. Passing the profile to xcodebuild would apply it to every target,
 * and CocoaPods' targets refuse a provisioning profile.
 */
const SIGN_APP_TARGET = `      - name: Sign the app target
        if: \${{ inputs.signed }}
        env:
          TEAM: \${{ secrets.APPLE_TEAM_ID }}
        run: |
          ruby -e '
            require "xcodeproj"
            project = Xcodeproj::Project.open(ARGV[0])
            project.targets.select { |t| t.respond_to?(:product_type) && t.product_type == "com.apple.product-type.application" }.each do |t|
              t.build_configurations.each do |c|
                c.build_settings["CODE_SIGN_STYLE"] = "Manual"
                c.build_settings["DEVELOPMENT_TEAM"] = ENV["TEAM"]
                c.build_settings["PROVISIONING_PROFILE_SPECIFIER"] = ENV["PROFILE_NAME"]
                c.build_settings["CODE_SIGN_IDENTITY"] = "Apple Development"
                c.build_settings["CODE_SIGN_IDENTITY[sdk=iphoneos*]"] = "Apple Development"
              end
            end
            project.save' "$XCODEPROJ"
`;

/** Archives with $BUILD_KIND (-workspace or -project), $BUILD_PATH and $SCHEME, then exports a signed .ipa or zips an unsigned one. */
const ARCHIVE_AND_EXPORT = `      - name: Archive
        env:
          SIGNED: \${{ inputs.signed }}
        run: |
          set -o pipefail
          if [ "$SIGNED" = "true" ]; then SIGNING=(); else SIGNING=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""); fi
          xcodebuild "$BUILD_KIND" "$BUILD_PATH" -scheme "$SCHEME" -configuration Release -destination 'generic/platform=iOS' -archivePath "$RUNNER_TEMP/app.xcarchive" "\${SIGNING[@]}" archive | tee "$RUNNER_TEMP/xcodebuild.log" | grep -E '^(error|warning: .*deprecated|\\*\\*)|error:' || true
          test -d "$RUNNER_TEMP/app.xcarchive" || { tail -80 "$RUNNER_TEMP/xcodebuild.log"; exit 1; }
      - name: Export the signed app
        if: \${{ inputs.signed }}
        env:
          TEAM: \${{ secrets.APPLE_TEAM_ID }}
          METHOD: \${{ vars.APPLE_EXPORT_METHOD || 'debugging' }}
        run: |
          BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print ApplicationProperties:CFBundleIdentifier' "$RUNNER_TEMP/app.xcarchive/Info.plist")
          OPTIONS="$RUNNER_TEMP/export.plist"
          /usr/libexec/PlistBuddy -c "Add :method string $METHOD" -c "Add :teamID string $TEAM" -c "Add :signingStyle string manual" -c "Add :provisioningProfiles dict" -c "Add :provisioningProfiles:$BUNDLE string $PROFILE_NAME" "$OPTIONS"
          xcodebuild -exportArchive -archivePath "$RUNNER_TEMP/app.xcarchive" -exportOptionsPlist "$OPTIONS" -exportPath output
          # Debug symbols turn crash reports into readable code locations.
          cp -R "$RUNNER_TEMP/app.xcarchive/dSYMs" output/ || true
      - name: Package the unsigned app
        if: \${{ !inputs.signed }}
        run: |
          APP=$(find "$RUNNER_TEMP/app.xcarchive/Products/Applications" -maxdepth 1 -name '*.app' | head -1)
          mkdir -p "$RUNNER_TEMP/ipa/Payload" output
          cp -R "$APP" "$RUNNER_TEMP/ipa/Payload/"
          (cd "$RUNNER_TEMP/ipa" && zip -qry "$GITHUB_WORKSPACE/output/$(basename "$APP" .app)-unsigned.ipa" Payload)
      - uses: actions/upload-artifact@v4
        with:
          name: \${{ inputs.signed && 'ipa' || 'ipa-unsigned' }}
          path: |
            output/*.ipa
            output/dSYMs
`;

function swift(project: string, scheme: string): string {
  return `${HEADER('WinCode iOS build', true)}env:
  PROJECT: ${q(`${project}.xcodeproj`)}
  XCODEPROJ: ${q(`${project}.xcodeproj`)}
  BUILD_KIND: -project
  BUILD_PATH: ${q(`${project}.xcodeproj`)}
  SCHEME: ${q(scheme)}
jobs:
  simulator:
    if: \${{ !inputs.signed && !inputs.ipa }}
    runs-on: macos-26
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - name: Build for the simulator
        run: |
          set -o pipefail
          xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
      - name: Launch and take a screenshot
        run: |
          APP=$(find build/Build/Products/Debug-iphonesimulator -maxdepth 1 -name '*.app' | head -1)
          BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Info.plist")
          DEVICE=$(xcrun simctl list devices available -j | /usr/bin/python3 -c 'import json,sys; print(next(d["udid"] for l in json.load(sys.stdin)["devices"].values() for d in l if d["name"].startswith("iPhone")))')
          xcrun simctl bootstatus "$DEVICE" -b
          xcrun simctl install "$DEVICE" "$APP"
          xcrun simctl launch "$DEVICE" "$BUNDLE"
          sleep 8
          mkdir -p output
          xcrun simctl io "$DEVICE" screenshot output/screenshot.png
          ditto -c -k --keepParent "$APP" output/simulator-app.zip
      - uses: actions/upload-artifact@v4
        with:
          name: simulator
          path: output
  device:
    if: \${{ inputs.signed || inputs.ipa }}
    runs-on: macos-26
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v4
${INSTALL_SIGNING}${SIGN_APP_TARGET}${ARCHIVE_AND_EXPORT}`;
}

function flutter(): string {
  return `${HEADER('WinCode iOS build (Flutter)', false)}jobs:
  device:
    runs-on: macos-26
    timeout-minutes: 60
    env:
      XCODEPROJ: ios/Runner.xcodeproj
      BUILD_KIND: -workspace
      BUILD_PATH: ios/Runner.xcworkspace
      SCHEME: Runner
    steps:
      - uses: actions/checkout@v4
      - uses: subosito/flutter-action@v2
        with:
          channel: stable
          cache: true
      - name: Get packages and prepare the Xcode project
        run: |
          flutter pub get
          # Writes Flutter's build settings and installs the CocoaPods the plugins need, without building.
          flutter build ios --config-only --release --no-codesign
${INSTALL_SIGNING}${SIGN_APP_TARGET}${ARCHIVE_AND_EXPORT}`;
}

function reactNative(expo: boolean, packageManager = 'npm'): string {
  const install = { npm: 'npm ci', yarn: 'yarn install --frozen-lockfile', pnpm: 'corepack enable && pnpm install --frozen-lockfile', bun: 'npm i -g bun && bun install --frozen-lockfile' }[packageManager] ?? 'npm ci';
  return `${HEADER(`WinCode iOS build (${expo ? 'Expo' : 'React Native'})`, false)}jobs:
  device:
    runs-on: macos-26
    timeout-minutes: 60
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install packages
        run: ${install}
      - name: Prepare the Xcode project
        run: |
${expo ? `          # Expo apps without an ios folder get one made from app.json.
          if [ ! -d ios ]; then npx expo prebuild --platform ios --no-install; fi
` : ''}          (cd ios && pod install)
          WORKSPACE=$(ls -d ios/*.xcworkspace | head -1)
          echo "BUILD_KIND=-workspace" >> "$GITHUB_ENV"
          echo "BUILD_PATH=$WORKSPACE" >> "$GITHUB_ENV"
          echo "SCHEME=$(basename "$WORKSPACE" .xcworkspace)" >> "$GITHUB_ENV"
          echo "XCODEPROJ=\${WORKSPACE%.xcworkspace}.xcodeproj" >> "$GITHUB_ENV"
${INSTALL_SIGNING}${SIGN_APP_TARGET}${ARCHIVE_AND_EXPORT}`;
}

export function workflowFor(o: WorkflowOptions): string {
  if (o.kind === 'flutter') return flutter();
  if (o.kind === 'react-native' || o.kind === 'expo') return reactNative(o.kind === 'expo', o.packageManager);
  return swift(o.project ?? 'App', o.scheme ?? o.project ?? 'App');
}
