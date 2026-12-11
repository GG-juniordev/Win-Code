// Stands in for WinCode in the job object test: puts a long-running child in a job, reports its process id, and waits.
// Node runs this file's TypeScript directly, so it imports the module by its file name.
import { spawn } from 'node:child_process';

const { createJob } = await import(new URL('../../../src/main/services/process/jobObject.ts', import.meta.url).href);
const job = createJob();
const child = spawn('ping', ['-n', '120', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
const assigned = Boolean(job && child.pid && job.assign(child.pid));
process.stdout.write(`${JSON.stringify({ pid: child.pid, assigned, contains: Boolean(job?.contains(child.pid!)) })}\n`);
setInterval(() => {}, 1000);
