// Installs a throwaway copy of WinCode and lets it update itself from a local server. Needs two builds with their own
// identity, so it never touches an installed WinCode. For 9.0.0 and 9.0.1, into <folder>/<version>:
//   electron-builder --win --publish never -c.appId=dev.wincode.updatetest -c.productName=WinCodeUpdateTest
//     -c.extraMetadata.name=wincode-updatetest -c.extraMetadata.version=<version> -c.directories.output=<folder>/<version>
// Then run with WINCODE_UPDATE_BUILDS=<folder>.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
const S = process.env.WINCODE_UPDATE_BUILDS!;
const ps = (c: string) => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();
test('updates itself', async () => {
  test.skip(!S, 'needs two special builds');
  test.setTimeout(400_000);
  const dir = mkdtempSync(join(tmpdir(), 'wincode-upd-'));
  const where = join(dir, 'app');
  execFileSync(`${S}/9.0.0/WinCodeUpdateTest-Setup-9.0.0.exe`, ['/S', `/D=${where}`], { windowsVerbatimArguments: true } as any);
  const exe = join(where, 'WinCodeUpdateTest.exe');
  await expect.poll(() => existsSync(exe) && existsSync(join(where, 'resources/app.asar')), { timeout: 90_000 }).toBe(true);
  expect(ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`)).toBe('9.0.0.0');
  let bad = true;
  const hits: string[] = [];
  const setup = `${S}/9.0.1/WinCodeUpdateTest-Setup-9.0.1.exe`;
  const yml = `${readFileSync(`${S}/9.0.1/latest.yml`, 'utf8')}releaseNotes: "<h2>Better glass</h2><ul><li>Edges <b>bend</b> light</li></ul><p>Plain text</p><script>window.hacked = 1</script><img src=x onerror='window.hacked=1'>"\n`;
  const server = createServer((q, r) => {
    const path = new URL(q.url!, 'http://x').pathname;
    hits.push(`${path} ${q.headers.range ?? ''}`);
    if (path === '/latest.yml') { r.end(yml); return; }
    if (path.endsWith('.blockmap')) { r.statusCode = 404; r.end(); return; }
    r.setHeader('content-length', statSync(setup).size);
    if (bad) { const b = readFileSync(setup); b[5_000_000] ^= 255; r.end(b); } else createReadStream(setup).pipe(r);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const app = await _electron.launch({ executablePath: exe, args: [], env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data'), WINCODE_UPDATE_URL: `http://127.0.0.1:${(server.address() as any).port}/` } as any });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1280, height: 800 }));
  await page.getByRole('button', { name: 'Update', exact: true }).click({ timeout: 30_000 });
  const d = page.getByRole('dialog', { name: 'Software Update' });
  await expect(d).toContainText('WinCode 9.0.1');
  await expect(d).toContainText('You have 9.0.0. The download is 123 MB.');
  await expect(d).toContainText('Edges bend light');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'out/shots/update.png' });
  await d.getByRole('button', { name: 'Download' }).click();
  await expect(d).toContainText('The download was damaged, so it was not installed', { timeout: 90_000 });
  bad = false;
  await d.getByRole('button', { name: 'Try Again' }).click();
  await expect(d.getByRole('progressbar')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Restart to Update' })).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
  await page.screenshot({ path: 'out/shots/update-ready.png' });
  const pid = app.process().pid;
  void d.getByRole('button', { name: 'Restart to Update' }).click().catch(() => {});
  await expect.poll(() => ps(`(Get-Process -Id ${pid} -ErrorAction SilentlyContinue | Measure-Object).Count`), { timeout: 40_000 }).toBe('0');
  await expect.poll(() => { try { return ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`); } catch { return ''; } }, { timeout: 120_000 }).toBe('9.0.1.0');
  await expect.poll(() => ps(`(Get-Process WinCodeUpdateTest -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | Measure-Object).Count -gt 0`), { timeout: 60_000 }).toBe('True');
  expect(hits.some((h) => h.startsWith('/latest.yml'))).toBe(true);
  ps(`Get-Process WinCodeUpdateTest | Where-Object Path -eq '${exe}' | Stop-Process -Force; Start-Sleep 1; Start-Process '${join(where, 'Uninstall WinCodeUpdateTest.exe')}' '/S' -Wait`);
  server.close();
});
