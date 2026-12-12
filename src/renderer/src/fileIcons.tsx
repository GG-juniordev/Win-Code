// Icons for files and projects of the languages and frameworks WinCode opens, drawn small enough for a 14-point row.

type P = { size: number };
const Svg = ({ size, children }: P & { children: React.ReactNode }) => <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>{children}</svg>;
/** A rounded tile with a short label, as for TS and JS. */
const Tile = ({ size, fill, ink = '#fff', text }: P & { fill: string; ink?: string; text: string }) => (
  <Svg size={size}>
    <rect x="1" y="1" width="14" height="14" rx="2.6" fill={fill} />
    <text x="14" y="13.2" textAnchor="end" fontSize={text.length > 2 ? 5.2 : 6.6} fontWeight="800" fontFamily="Segoe UI, system-ui, sans-serif" fill={ink}>{text}</text>
  </Svg>
);

export const DartIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4.2 3.4 9.4 1.2c.5-.2 1.1-.1 1.5.3l3.3 3.3H6.6z" fill="#01579B" />
    <path d="M4.2 3.4 1.6 8.8c-.2.5-.1 1 .2 1.4l3.6 3.6 9.1-.1V4.8H6.6z" fill="#40C4FF" />
    <path d="M4.2 3.4 1.8 9.6c0 .3.1.5.3.7l3.3 3.5h9.1z" fill="#29B6F6" opacity=".55" />
    <path d="M5.4 13.8 14.5 13.7V4.8z" fill="#01579B" opacity=".9" />
  </Svg>
);

export const FlutterIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9.6 1 2.5 8.1l2.2 2.2L14 1z" fill="#54C5F8" />
    <path d="M9.6 7.5 5.8 11.3l3.8 3.7H14l-3.8-3.7L14 7.5z" fill="#54C5F8" />
    <path d="m7.9 13.2 1.7 1.8H14l-3.8-3.7z" fill="#01579B" />
    <path d="m5.8 11.3 2.2-2.2 2.2 2.2-2.2 2.2z" fill="#29B6F6" />
  </Svg>
);

export const ReactIcon = ({ size, color = '#61DAFB' }: P & { color?: string }) => (
  <Svg size={size}>
    <g fill="none" stroke={color} strokeWidth="0.95">
      <ellipse cx="8" cy="8" rx="6.8" ry="2.6" />
      <ellipse cx="8" cy="8" rx="6.8" ry="2.6" transform="rotate(60 8 8)" />
      <ellipse cx="8" cy="8" rx="6.8" ry="2.6" transform="rotate(120 8 8)" />
    </g>
    <circle cx="8" cy="8" r="1.35" fill={color} />
  </Svg>
);

/** Expo's mark: an arch on a dark tile. */
export const ExpoIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="0.5" y="0.5" width="15" height="15" rx="3.6" fill="#1B1F23" />
    <path d="M7.4 4.6c.3-.5.9-.5 1.2 0l4 6.6c.3.4-.1 1-.6.8-1.1-.5-2.7-3.6-4-5.6-1.3 2-2.9 5.1-4 5.6-.5.2-.9-.4-.6-.8z" fill="#fff" />
  </Svg>
);

const NpmIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="1" y="1" width="14" height="14" rx="2.6" fill="#CB3837" />
    <path d="M4 12V4h8v8h-2.2V6.2H8V12z" fill="#fff" />
  </Svg>
);
const KotlinIcon = ({ size }: P) => (
  <Svg size={size}>
    <defs><linearGradient id="kt" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#E44857" /><stop offset=".5" stopColor="#C711E1" /><stop offset="1" stopColor="#7F52FF" /></linearGradient></defs>
    <path d="M1.5 14.5h13L8 8l6.5-6.5h-13z" fill="url(#kt)" />
  </Svg>
);
const LockIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="7" width="10" height="7.5" rx="1.6" fill="#9A9AA0" />
    <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="#9A9AA0" strokeWidth="1.4" />
  </Svg>
);
const GitIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M15.2 7.3 8.7.8a1 1 0 0 0-1.4 0L5.9 2.2l1.8 1.8a1.2 1.2 0 0 1 1.5 1.5L11 7.3a1.2 1.2 0 1 1-.7.7L8.6 6.3v4.4a1.2 1.2 0 1 1-1-.1V6.2a1.2 1.2 0 0 1-.6-1.6L5.2 2.9.8 7.3a1 1 0 0 0 0 1.4l6.5 6.5a1 1 0 0 0 1.4 0l6.5-6.5a1 1 0 0 0 0-1.4z" fill="#F05033" />
  </Svg>
);
const Shield = ({ size, fill, text }: P & { fill: string; text: string }) => (
  <Svg size={size}>
    <path d="M2 1.5h12l-1.1 12L8 15l-4.9-1.5z" fill={fill} />
    <text x="8" y="11" textAnchor="middle" fontSize="6.2" fontWeight="800" fontFamily="Segoe UI, system-ui, sans-serif" fill="#fff">{text}</text>
  </Svg>
);

/** The icon for a file, by its name, or null for files that keep the generic icons. */
export function languageIcon(name: string, size: number): React.ReactElement | null {
  const lower = name.toLowerCase();
  if (lower === 'pubspec.yaml' || lower === 'pubspec.lock' || lower === 'analysis_options.yaml') return <FlutterIcon size={size} />;
  if (lower === 'package.json' || lower === 'package-lock.json') return <NpmIcon size={size} />;
  if (lower === 'app.json' || lower.startsWith('app.config.')) return <ExpoIcon size={size} />;
  if (/^(yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|podfile\.lock|gemfile\.lock)$/.test(lower)) return <LockIcon size={size} />;
  if (/^\.git(ignore|attributes|modules)$/.test(lower)) return <GitIcon size={size} />;
  if (/^(build|settings)\.gradle(\.kts)?$/.test(lower) || lower === 'gradlew' || lower === 'gradlew.bat' || lower === 'gradle.properties') return <Tile size={size} fill="#02303A" ink="#7FD4C8" text="G" />;
  if (/^(babel|metro|tailwind|eslint|prettier|jest|vite)\.config\./.test(lower) || lower === 'tsconfig.json') return <Tile size={size} fill="#3A3A40" ink="#E5C07B" text="{}" />;
  const ext = lower.split('.').at(-1)!;
  switch (ext) {
    case 'dart': return <DartIcon size={size} />;
    case 'tsx': return <ReactIcon size={size} color="#3FA8F5" />;
    case 'jsx': return <ReactIcon size={size} />;
    case 'ts': case 'mts': case 'cts': return <Tile size={size} fill="#3178C6" text="TS" />;
    case 'js': case 'mjs': case 'cjs': return <Tile size={size} fill="#F7DF1E" ink="#1F1F1F" text="JS" />;
    case 'kt': case 'kts': return <KotlinIcon size={size} />;
    case 'java': return <Tile size={size} fill="#E76F00" text="J" />;
    case 'gradle': return <Tile size={size} fill="#02303A" ink="#7FD4C8" text="G" />;
    case 'html': case 'htm': return <Shield size={size} fill="#E44D26" text="5" />;
    case 'css': case 'scss': return <Shield size={size} fill="#1572B6" text="3" />;
    case 'arb': return <Tile size={size} fill="#5C6BC0" text="AR" />;
    default: return null;
  }
}
