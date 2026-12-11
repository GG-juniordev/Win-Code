// Ties long-running tools to WinCode's lifetime with a Windows job object, so they end even if WinCode crashes.
import { createRequire } from 'node:module';

const KILL_ON_JOB_CLOSE = 0x2000;
const EXTENDED_LIMIT_INFORMATION = 9;
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_TERMINATE = 0x0001;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

export interface JobObject {
  /** Adds a running process. What it starts from then on belongs to the job too. */
  assign(pid: number): boolean;
  /** True when the process is in this job. */
  contains(pid: number): boolean;
  /** Ends every process in the job. */
  close(): void;
}

type Native = {
  CreateJobObjectW(attributes: null, name: null): unknown;
  SetInformationJobObject(job: unknown, kind: number, info: object, size: number): number;
  OpenProcess(access: number, inherit: number, pid: number): unknown;
  AssignProcessToJobObject(job: unknown, process: unknown): number;
  IsProcessInJob(process: unknown, job: unknown, result: number[]): number;
  CloseHandle(handle: unknown): number;
  size: number;
};

let native: Native | null | undefined;
/** Loads kernel32 through koffi, once. Null when that is not possible, such as on another operating system. */
function load(): Native | null {
  if (native !== undefined) return native;
  native = null;
  if (process.platform !== 'win32') return null;
  try {
    const koffi = createRequire(import.meta.url)('koffi');
    const basic = koffi.struct('WINCODE_JOBOBJECT_BASIC_LIMIT_INFORMATION', {
      PerProcessUserTimeLimit: 'int64', PerJobUserTimeLimit: 'int64', LimitFlags: 'uint32', MinimumWorkingSetSize: 'size_t', MaximumWorkingSetSize: 'size_t',
      ActiveProcessLimit: 'uint32', Affinity: 'uintptr_t', PriorityClass: 'uint32', SchedulingClass: 'uint32',
    });
    const io = koffi.struct('WINCODE_IO_COUNTERS', { ReadOperationCount: 'uint64', WriteOperationCount: 'uint64', OtherOperationCount: 'uint64', ReadTransferCount: 'uint64', WriteTransferCount: 'uint64', OtherTransferCount: 'uint64' });
    const extended = koffi.struct('WINCODE_JOBOBJECT_EXTENDED_LIMIT_INFORMATION', { BasicLimitInformation: basic, IoInfo: io, ProcessMemoryLimit: 'size_t', JobMemoryLimit: 'size_t', PeakProcessMemoryUsed: 'size_t', PeakJobMemoryUsed: 'size_t' });
    const k32 = koffi.load('kernel32.dll');
    native = {
      CreateJobObjectW: k32.func('void *__stdcall CreateJobObjectW(void *attributes, const char16_t *name)'),
      SetInformationJobObject: k32.func('int __stdcall SetInformationJobObject(void *job, int kind, _In_ WINCODE_JOBOBJECT_EXTENDED_LIMIT_INFORMATION *info, uint32_t size)'),
      OpenProcess: k32.func('void *__stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      AssignProcessToJobObject: k32.func('int __stdcall AssignProcessToJobObject(void *job, void *process)'),
      IsProcessInJob: k32.func('int __stdcall IsProcessInJob(void *process, void *job, _Out_ int *result)'),
      CloseHandle: k32.func('int __stdcall CloseHandle(void *handle)'),
      size: koffi.sizeof(extended),
    };
  } catch {
    native = null;
  }
  return native;
}

/** Creates a job that ends its processes when its last handle closes, which Windows does when WinCode exits for any reason. */
export function createJob(): JobObject | null {
  const k = load();
  if (!k) return null;
  let job = k.CreateJobObjectW(null, null);
  if (!job) return null;
  const limits = {
    BasicLimitInformation: { PerProcessUserTimeLimit: 0, PerJobUserTimeLimit: 0, LimitFlags: KILL_ON_JOB_CLOSE, MinimumWorkingSetSize: 0, MaximumWorkingSetSize: 0, ActiveProcessLimit: 0, Affinity: 0, PriorityClass: 0, SchedulingClass: 0 },
    IoInfo: { ReadOperationCount: 0, WriteOperationCount: 0, OtherOperationCount: 0, ReadTransferCount: 0, WriteTransferCount: 0, OtherTransferCount: 0 },
    ProcessMemoryLimit: 0, JobMemoryLimit: 0, PeakProcessMemoryUsed: 0, PeakJobMemoryUsed: 0,
  };
  if (!k.SetInformationJobObject(job, EXTENDED_LIMIT_INFORMATION, limits, k.size)) { k.CloseHandle(job); return null; }
  const withProcess = <T,>(pid: number, access: number, f: (h: unknown) => T, fallback: T): T => {
    const h = k.OpenProcess(access, 0, pid);
    if (!h) return fallback;
    try { return f(h); } finally { k.CloseHandle(h); }
  };
  return {
    assign: (pid) => Boolean(job) && withProcess(pid, PROCESS_SET_QUOTA | PROCESS_TERMINATE, (h) => k.AssignProcessToJobObject(job, h) !== 0, false),
    contains: (pid) => Boolean(job) && withProcess(pid, PROCESS_QUERY_LIMITED_INFORMATION, (h) => { const r = [0]; return k.IsProcessInJob(h, job, r) !== 0 && r[0] !== 0; }, false),
    close: () => { if (job) { k.CloseHandle(job); job = null; } },
  };
}
