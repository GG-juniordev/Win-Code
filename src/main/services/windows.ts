// Asks Windows about Apple USB devices, network adapters and firewall rules. One hidden
// PowerShell process answers every query, because starting one each time is slow.
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { ProcessStats } from '@shared/types';

export interface Adapter { address: string; description: string; gateway: boolean; network: string; /** 1 Domain, 2 Private, 4 Public, 0 unknown. */ profile: number }
export interface FirewallRule { allow: boolean; profiles: number }
export interface WindowsState {
  /** Hardware IDs of connected Apple devices, such as USB\VID_05AC&PID_12A8&REV_1502. */
  usb: { id: string; hardware: string }[];
  adapters: Adapter[];
  rules: FirewallRule[];
  /** Profiles whose firewall is on, and those that ignore every allow rule. */
  firewallOn: number;
  blockAll: number;
}

// Only single quotes, so the script survives command line quoting. It exits when WinCode closes stdin.
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$usb = @(); $again = $true; $checked = [DateTime]::MinValue
Register-CimIndicationEvent -ClassName Win32_DeviceChangeEvent -SourceIdentifier usb
while ($null -ne ($port = [Console]::In.ReadLine())) {
  # Looking up USB devices takes almost a second, so only do it after Windows reports a change.
  $changed = [bool](Get-Event -SourceIdentifier usb); if ($changed) { Remove-Event -SourceIdentifier usb }
  if ($changed -or $again -or ([DateTime]::UtcNow - $checked).TotalSeconds -gt 30) {
    $again = $changed; $checked = [DateTime]::UtcNow; $usb = @()
    if (Test-Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_05AC*') {
      $usb = @(Get-CimInstance Win32_PnPEntity -Filter 'DeviceID LIKE ''USB%VID[_]05AC%''' | Where-Object { $_.Present -and $_.DeviceID -notmatch '&MI_' } | ForEach-Object { @{ id = $_.DeviceID; hardware = [string]$_.HardwareID[0] } })
    }
  }
  $nets = @{}
  Get-CimInstance -Namespace root/StandardCimv2 MSFT_NetConnectionProfile | ForEach-Object { $nets[[int]$_.InterfaceIndex] = $_ }
  $adapters = @(Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=TRUE' | ForEach-Object {
    $a = $_; $n = $nets[[int]$a.InterfaceIndex]
    $profile = 0; if ($n) { $profile = @(4, 2, 1)[[int]$n.NetworkCategory] }
    $a.IPAddress | Where-Object { $_ -notmatch ':' } | ForEach-Object { @{ address = $_; description = [string]$a.Description; gateway = [bool]$a.DefaultIPGateway; network = [string]$n.Name; profile = $profile } }
  })
  $fw = New-Object -ComObject HNetCfg.FwPolicy2
  $on = 0; $all = 0
  foreach ($p in 1, 2, 4) { if ($fw.FirewallEnabled($p)) { $on += $p }; if ($fw.BlockAllInboundTraffic($p)) { $all += $p } }
  $rules = @($fw.Rules | Where-Object { $_.Enabled -and $_.Direction -eq 1 -and (6, 256) -contains $_.Protocol -and ($_.ApplicationName -eq $env:WINCODE_PROGRAM -or (-not $_.ApplicationName -and -not $_.ServiceName -and $_.LocalPorts -eq $port)) } | ForEach-Object { @{ allow = ($_.Action -eq 1); profiles = ($_.Profiles -band 7) } })
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 4 @{ usb = $usb; adapters = $adapters; rules = $rules; firewallOn = $on; blockAll = $all }))
}`;

export class WindowsProbe {
  private child: ChildProcess | null = null;
  private pending: Promise<WindowsState | null> | null = null;
  private answer: ((line: string | null) => void) | null = null;
  private stopped = false;

  /** Returns null when Windows does not answer. Callers asking at the same time share one query. */
  query(port: number): Promise<WindowsState | null> {
    this.pending ??= this.ask(port).finally(() => { this.pending = null; });
    return this.pending;
  }

  private async ask(port: number): Promise<WindowsState | null> {
    if (this.stopped) return null;
    const child = (this.child ??= this.open());
    const line = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => { child.kill(); resolve(null); }, 20_000);
      this.answer = (l) => { clearTimeout(timer); resolve(l); };
      child.stdin!.write(`${port}\n`);
    });
    this.answer = null;
    try { return line ? (JSON.parse(line) as WindowsState) : null; } catch { return null; }
  }

  private open(): ChildProcess {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, WINCODE_PROGRAM: process.execPath } });
    const gone = () => { if (this.child === child) { this.child = null; this.answer?.(null); } };
    child.on('error', gone);
    child.on('exit', gone);
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', (l) => this.answer?.(l));
    return child;
  }

  stop() { this.stopped = true; this.child?.stdin?.end(); this.child?.kill(); }
}

const MONITOR = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$states = @{ 2 = 'Listening'; 3 = 'Connecting'; 5 = 'Connected' }
$id = [int]$env:WINCODE_PID
while ($p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $id) -Property KernelModeTime, UserModeTime, WorkingSetSize, ThreadCount, ReadTransferCount, WriteTransferCount) {
  $net = @(Get-CimInstance -Namespace root/StandardCimv2 MSFT_NetTCPConnection -Filter ('OwningProcess=' + $id) | Where-Object { $states[[int]$_.State] } | Select-Object -First 20 | ForEach-Object {
    $to = [string]$_.RemoteAddress + ':' + $_.RemotePort; if ([int]$_.State -eq 2) { $to = 'Port ' + $_.LocalPort }
    @{ remote = $to; state = $states[[int]$_.State] } })
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 3 @{ at = [DateTime]::UtcNow.Ticks / 10000; cpu = ($p.KernelModeTime + $p.UserModeTime) / 10000; memory = $p.WorkingSetSize; threads = $p.ThreadCount; read = $p.ReadTransferCount; write = $p.WriteTransferCount; connections = $net }))
  Start-Sleep -Milliseconds 900
}`;

/** Follows one process for the Debug navigator's gauges, from a single helper that ends with it. */
export class ProcessMonitor {
  private child: ChildProcess;
  constructor(pid: number, onStats: (s: ProcessStats) => void) {
    this.child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', MONITOR], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, WINCODE_PID: String(pid) } });
    this.child.on('error', () => {});
    let last: any = null;
    createInterface({ input: this.child.stdout! }).on('line', (line) => {
      let now: any;
      try { now = JSON.parse(line); } catch { return; }
      const rate = (k: string, unit: number) => (last && now.at > last.at ? Math.max(0, ((now[k] - last[k]) / (now.at - last.at)) * unit) : 0);
      onStats({ pid, memory: now.memory, threads: now.threads, cpu: rate('cpu', 100), read: rate('read', 1000), write: rate('write', 1000), connections: now.connections });
      last = now;
    });
  }
  stop() { this.child.kill(); }
}

export interface UsbPhone { udid: string; productType: string; family: string }

/** Reads iPhones and iPads from Windows' USB list. Their USB revision is the product type: 1502 means 15,2. */
export function applePhones(usb: WindowsState['usb']): UsbPhone[] {
  return usb.flatMap(({ id, hardware }): UsbPhone[] => {
    const m = /^USB\\VID_05AC&PID_(12[9A][0-9A-F])\\([0-9A-Z]+)$/i.exec(id);
    if (!m) return [];
    const family = /^12(9A|9F|A2|A3|A4|A5|A6|A9|AB)$/i.test(m[1]) ? 'iPad' : 'iPhone';
    const rev = /REV_(\d\d)(\d\d)/i.exec(hardware);
    return [{ udid: m[2].length === 24 ? `${m[2].slice(0, 8)}-${m[2].slice(8)}` : m[2].toLowerCase(), family, productType: rev ? `${family}${Number(rev[1])},${Number(rev[2])}` : '' }];
  });
}

export type Firewall = 'allowed' | 'blocked' | 'no-rule' | 'unknown';

/** What Windows Firewall does with connections to this program on a network of the given profile. */
export function firewallFor(profile: number, w: WindowsState | null): Firewall {
  if (!w || !profile) return 'unknown';
  if (!(w.firewallOn & profile)) return 'allowed';
  if (w.blockAll & profile) return 'blocked';
  const rules = w.rules.filter((r) => r.profiles & profile);
  // Block rules win over allow rules.
  return rules.some((r) => !r.allow) ? 'blocked' : rules.length ? 'allowed' : 'no-rule';
}
