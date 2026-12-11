// Turns Dart, Gradle, Kotlin, Java, Metro and adb output into issues the Issue navigator and editor can show.
import type { Issue, Severity } from '@shared/types';
import { projectPath } from './detect';

const severity = (word: string): Severity => (/^(error|e|fatal)$/i.test(word) ? 'error' : /^(warning|w)$/i.test(word) ? 'warning' : 'note');

/** Why adb refused to install an app, in words, with what to do about it. */
export const INSTALL_FAILURES: Record<string, string> = {
  INSTALL_FAILED_UPDATE_INCOMPATIBLE: 'A copy of this app signed with a different key is already on the phone. Uninstall it, then run again.',
  INSTALL_FAILED_VERSION_DOWNGRADE: 'The phone has a newer version of this app. Uninstall it, or raise the version code.',
  INSTALL_FAILED_INSUFFICIENT_STORAGE: 'The phone is out of storage. Free some space and run again.',
  INSTALL_FAILED_NO_MATCHING_ABIS: 'The app was built for a different processor than this phone has. Build it for the phone’s ABI.',
  INSTALL_FAILED_OLDER_SDK: 'The phone’s Android version is older than the app’s minSdkVersion.',
  INSTALL_FAILED_USER_RESTRICTED: 'The phone blocked the install. Allow “Install via USB” in Developer options, then run again.',
  INSTALL_FAILED_TEST_ONLY: 'The app is marked test-only. Install it with adb install -t.',
  INSTALL_PARSE_FAILED_NO_CERTIFICATES: 'The APK is not signed.',
  INSTALL_FAILED_ALREADY_EXISTS: 'The app is already installed. Reinstall with adb install -r.',
};

/**
 * Reads issues from a tool's output. Several formats are recognised at once, because a Flutter or React Native build
 * prints Dart, Gradle, Kotlin and Java errors into the same stream.
 */
export function parseToolOutput(text: string, root: string): Issue[] {
  const out = new Map<string, Issue>();
  const add = (i: Issue) => out.set(`${i.file ?? ''}:${i.line ?? ''}:${i.column ?? ''}:${i.message}`, i);
  const where = (path: string) => projectPath(root, dartPath(path.trim()));
  const lines = text.split(/\r?\n/);

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    let m: RegExpExecArray | null;
    // Dart's compiler: lib/main.dart:12:5: Error: Expected ';' after this.
    if ((m = /^((?:org-dartlang-app:\/\/\/|package:)?(?:[A-Za-z]:)?[^:\r\n]+?\.dart):(\d+):(\d+): (Error|Warning|Context|Info): (.+)$/.exec(line))) {
      if (m[4] !== 'Context') add({ severity: severity(m[4]), message: m[5], file: where(m[1]), line: Number(m[2]), column: Number(m[3]), source: 'build' });
      continue;
    }
    // Kotlin: e: file:///C:/app/MainActivity.kt:12:5 Unresolved reference: foo
    if ((m = /^([ew]): (file:\/\/\/[^\s]+?\.kts?):(\d+):(\d+) (.+)$/.exec(line))) { add({ severity: severity(m[1]), message: m[5], file: where(m[2]), line: Number(m[3]), column: Number(m[4]), source: 'build' }); continue; }
    // Older Kotlin: e: C:\app\MainActivity.kt: (12, 5): Unresolved reference: foo
    if ((m = /^([ew]): ((?:[A-Za-z]:)?[^:]+?\.kts?): \((\d+), (\d+)\): (.+)$/.exec(line))) { add({ severity: severity(m[1]), message: m[5], file: where(m[2]), line: Number(m[3]), column: Number(m[4]), source: 'build' }); continue; }
    // javac: C:\app\Foo.java:12: error: cannot find symbol
    if ((m = /^((?:[A-Za-z]:)?[^:\r\n]+?\.java):(\d+): (error|warning): (.+)$/.exec(line))) { add({ severity: severity(m[3]), message: m[4], file: where(m[1]), line: Number(m[2]), source: 'build' }); continue; }
    // Metro and Babel: SyntaxError: C:\app\App.tsx: Unexpected token (12:5)
    if ((m = /^(?:error:? )?(?:SyntaxError|TransformError|Error): ((?:[A-Za-z]:)?[^:\r\n]+?\.[cm]?[jt]sx?): (.+?) \((\d+):(\d+)\)\s*$/.exec(line))) { add({ severity: 'error', message: m[2], file: where(m[1]), line: Number(m[3]), column: Number(m[4]) + 1, source: 'build' }); continue; }
    // Metro: Unable to resolve module ./Foo from C:\app\App.tsx: ...
    if ((m = /Unable to resolve module (\S+) from ((?:[A-Za-z]:)?[^:\r\n]+?\.[cm]?[jt]sx?)(?::\s*(.*))?$/.exec(line))) {
      const at = /^>?\s*(\d+) \|/.exec(lines.slice(n + 1, n + 12).find((l) => /^>\s*\d+ \|/.test(l)) ?? '');
      add({ severity: 'error', message: `Unable to resolve module ${m[1]}${m[3] ? `: ${m[3].trim()}` : ''}`, file: where(m[2]), ...(at ? { line: Number(at[1]) } : {}), source: 'build' });
      continue;
    }
    // adb: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: ...]
    if ((m = /\b(INSTALL_(?:FAILED|PARSE_FAILED)_[A-Z_]+)\b/.exec(line))) { add({ severity: 'error', message: INSTALL_FAILURES[m[1]] ? `${INSTALL_FAILURES[m[1]]} (${m[1]})` : `The phone refused to install the app: ${m[1]}`, source: 'build' }); continue; }
    // Gradle: the explanation under "What went wrong", up to the next section.
    if (line.startsWith('* What went wrong:')) {
      const body: string[] = [];
      for (let k = n + 1; k < lines.length && !/^\* (Try|Exception is|Get more help):/.test(lines[k]); k++) if (lines[k].trim()) body.push(lines[k].trim().replace(/^> /, ''));
      if (body.length) add({ severity: 'error', message: body.slice(0, 4).join(' '), source: 'build' });
    }
  }
  return [...out.values()];
}

/** The web compiler names files by URI: `org-dartlang-app:///lib/main.dart`, or `package:app/main.dart` for the app's own `lib`. */
const dartPath = (path: string) => path.replace(/^org-dartlang-app:\/\/\//, '').replace(/^package:[^/]+\//, 'lib/');

/** Keeps the end of a log for parsing, so a long session does not grow without limit. */
export class LogWindow {
  private text = '';
  constructor(private limit = 400_000) {}
  push(line: string) { this.text += `${line}\n`; if (this.text.length > this.limit) this.text = this.text.slice(this.text.indexOf('\n', this.text.length - this.limit) + 1); }
  reset() { this.text = ''; }
  toString() { return this.text; }
}
