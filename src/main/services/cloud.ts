// Builds iOS apps remotely. GitHub Actions is the first provider.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CloudRun, CloudStatus, Project } from '@shared/types';
import { run } from './toolchain';

export interface CloudBuildProvider {
  status(): Promise<CloudStatus>;
  /** Writes provider configuration into the project and returns its path. */
  install(): Promise<string>;
  start(signed: boolean): Promise<void>;
  runs(): Promise<CloudRun[]>;
  log(id: number): Promise<string>;
  /** Downloads a finished build and returns the folder. */
  download(id: number): Promise<string>;
}

const WORKFLOW = 'wincode-ios.yml';

export class GitHubActions implements CloudBuildProvider {
  constructor(private project: () => Project) {}

  private async gh(args: string[]): Promise<string> {
    const r = await run('gh', args, { cwd: this.project().root, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || 'GitHub CLI failed');
    return r.stdout;
  }
  private get file() { return join(this.project().root, '.github', 'workflows', WORKFLOW); }

  async status(): Promise<CloudStatus> {
    const workflowInstalled = (await readFile(this.file, 'utf8').catch(() => '')) !== '';
    const fail = (problem: string): CloudStatus => ({ ready: false, workflowInstalled, problem });
    if (!this.project().projectFile) return fail('Cloud builds need an Xcode project');
    if ((await run('gh', ['--version'])).code !== 0) return fail('Install the GitHub CLI: winget install GitHub.cli');
    if ((await run('gh', ['auth', 'status'])).code !== 0) return fail('Sign in with: gh auth login');
    let repo: string;
    try { repo = JSON.parse(await this.gh(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner; } catch { return fail('This project has no GitHub repository yet. Create one with: gh repo create'); }
    if (!workflowInstalled) return { ...fail('Add the build workflow to this project'), repo };
    const pushed = await this.gh(['workflow', 'view', WORKFLOW]).then(() => true, () => false);
    return pushed ? { ready: true, repo, workflowInstalled } : { ...fail('Commit and push the build workflow to the default branch'), repo };
  }

  async install() {
    const p = this.project();
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, workflow(p.name, p.targets.find((t) => t.type === 'app')?.name ?? p.name));
    return this.file;
  }

  async start(signed: boolean) {
    const branch = (await run('git', ['branch', '--show-current'], { cwd: this.project().root })).stdout.trim();
    await this.gh(['workflow', 'run', WORKFLOW, '--ref', branch || 'main', '-f', `signed=${signed}`]);
  }
  async runs(): Promise<CloudRun[]> {
    const list = JSON.parse(await this.gh(['run', 'list', '--workflow', WORKFLOW, '--limit', '20', '--json', 'databaseId,displayTitle,status,conclusion,headBranch,createdAt,url']));
    return list.map((r: any) => ({ id: r.databaseId, title: r.displayTitle, status: r.status === 'completed' || r.status === 'in_progress' ? r.status : 'queued', conclusion: r.conclusion, branch: r.headBranch, createdAt: r.createdAt, url: r.url }));
  }
  async log(id: number) { return this.gh(['run', 'view', String(Number(id)), '--log']); }
  async download(id: number) {
    const dir = join(this.project().root, '.wincode', 'cloud', String(Number(id)));
    await mkdir(dir, { recursive: true });
    await this.gh(['run', 'download', String(Number(id)), '--dir', dir]);
    return dir;
  }
}

export function workflow(project: string, scheme: string): string {
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  return `# Created by WinCode. Builds the app on a macOS runner.
name: WinCode iOS build
on:
  workflow_dispatch:
    inputs:
      signed:
        description: Build a signed IPA (needs the Apple secrets below)
        type: boolean
        default: false
permissions:
  contents: read
env:
  PROJECT: ${q(`${project}.xcodeproj`)}
  SCHEME: ${q(scheme)}
jobs:
  simulator:
    if: \${{ !inputs.signed }}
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
  signed:
    if: \${{ inputs.signed }}
    runs-on: macos-26
    timeout-minutes: 45
    env:
      # Add these in the repository settings under Secrets and variables > Actions.
      CERTIFICATE: \${{ secrets.APPLE_CERTIFICATE_P12_BASE64 }}
      CERTIFICATE_PASSWORD: \${{ secrets.APPLE_CERTIFICATE_PASSWORD }}
      PROFILE: \${{ secrets.APPLE_PROVISIONING_PROFILE_BASE64 }}
      TEAM: \${{ secrets.APPLE_TEAM_ID }}
      METHOD: \${{ vars.APPLE_EXPORT_METHOD || 'debugging' }}
    steps:
      - uses: actions/checkout@v4
      - name: Install signing files
        run: |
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
      - name: Archive and export
        run: |
          set -o pipefail
          xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -destination 'generic/platform=iOS' -archivePath "$RUNNER_TEMP/app.xcarchive" CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="$TEAM" PROVISIONING_PROFILE_SPECIFIER="$PROFILE_NAME" archive
          BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print ApplicationProperties:CFBundleIdentifier' "$RUNNER_TEMP/app.xcarchive/Info.plist")
          OPTIONS="$RUNNER_TEMP/export.plist"
          /usr/libexec/PlistBuddy -c "Add :method string $METHOD" -c "Add :teamID string $TEAM" -c "Add :signingStyle string manual" -c "Add :provisioningProfiles dict" -c "Add :provisioningProfiles:$BUNDLE string $PROFILE_NAME" "$OPTIONS"
          xcodebuild -exportArchive -archivePath "$RUNNER_TEMP/app.xcarchive" -exportOptionsPlist "$OPTIONS" -exportPath output
          # Debug symbols turn crash reports into readable code locations.
          cp -R "$RUNNER_TEMP/app.xcarchive/dSYMs" output/
      - uses: actions/upload-artifact@v4
        with:
          name: ipa
          path: |
            output/*.ipa
            output/dSYMs
`;
}
