// Running an app on a phone: the steps a run goes through, Android's wireless pairing, and what an iPhone needs from
// this PC, GitHub and Apple to install apps.

export type DeployStepId = 'check' | 'signing' | 'metro' | 'build' | 'download' | 'verify' | 'install' | 'launch' | 'logs';
export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface DeployStep { id: DeployStepId; label: string; status: StepStatus; detail?: string }

/** Something the person can do from the run's panel, such as opening the app in Sideloadly. */
export type DeployAction =
  | { kind: 'signing-setup' }
  | { kind: 'open-with'; app: 'sideloadly' | 'altserver'; label: string }
  | { kind: 'show-file'; path: string }
  | { kind: 'prebuild' }
  | { kind: 'uninstall'; appId: string }
  | { kind: 'open-url'; url: string; label: string }
  | { kind: 'install-tools' };

export interface OtaLink {
  /** The itms-services link the QR code holds. */
  url: string;
  /** The QR code, as an SVG data URL. */
  qr: string;
  expiresAt: number;
}

export interface DeployRun {
  id: string;
  deviceId: string;
  deviceName: string;
  platform: 'ios' | 'android';
  state: 'running' | 'done' | 'failed' | 'cancelled';
  steps: DeployStep[];
  /** Why it failed, or what to do next. */
  message?: string;
  actions: DeployAction[];
  /** The framework session that runs the app, for Android. */
  sessionId?: string;
  /** The downloaded app, for iPhone. */
  ipa?: string;
  ota?: OtaLink;
  startedAt: number;
}

export const STEP_LABELS: Record<DeployStepId, string> = {
  check: 'Checking the phone',
  signing: 'Preparing signing',
  metro: 'Starting Metro',
  build: 'Building',
  download: 'Downloading the app',
  verify: 'Checking signing',
  install: 'Installing',
  launch: 'Launching',
  logs: 'Streaming logs',
};

export const steps = (ids: DeployStepId[], labels: Partial<Record<DeployStepId, string>> = {}): DeployStep[] =>
  ids.map((id) => ({ id, label: labels[id] ?? STEP_LABELS[id], status: 'pending' }));

// MARK: Android wireless debugging

export interface PairingState {
  phase: 'waiting' | 'pairing' | 'connecting' | 'paired' | 'failed' | 'idle';
  /** The QR code Android's "Pair device with QR code" scans, as an SVG data URL. */
  qr?: string;
  /** The service name and password in the QR code. */
  name?: string;
  message?: string;
  /** The phone's address once it is connected. */
  address?: string;
}

/** What Android's QR pairing reads: the Wi-Fi QR format with type ADB. */
export const pairingPayload = (name: string, password: string) => `WIFI:T:ADB;S:${name};P:${password};;`;

// MARK: iPhone

export interface SigningStatus {
  configured: boolean;
  issuerId?: string;
  keyId?: string;
  teamId?: string;
  /** Whether safeStorage can encrypt the key on this PC. */
  encryptionAvailable: boolean;
}

export interface IosSetup {
  /** libimobiledevice's folder, when it is installed. */
  libimobiledevice?: string;
  pymobiledevice3?: string;
  /** Python, which installs pymobiledevice3. */
  python?: string;
  /** Apple's device service, from Apple Devices or iTunes, which both tools talk to. */
  usbmuxd: boolean;
  cloudflared?: string;
  sideloadly?: string;
  altserver?: string;
  signing: SigningStatus;
  /** Why cloud builds can't run yet, such as no GitHub repository. Undefined when they can. */
  cloudProblem?: string;
  /** The cloud build service: GitHub Actions, or EAS for Expo apps set up for it. */
  cloudProvider: 'github' | 'eas';
}
