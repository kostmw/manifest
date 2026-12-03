/**
 * `npm run speed`: the in-app speed test (app/src/recognize/speedTest.ts) in
 * Chromium, emulating a Pixel 7 with the CPU slowed down, as a stand-in for a
 * real phone. Chrome's own guidance puts a mid-range phone at about 4× slower
 * than a desktop and a low-end one at about 6×; here "4×" means a quarter of
 * this machine's CPU time (see limitCpu). It is a guide between real phone
 * runs, not a replacement for them: a phone has more, slower cores, throttles
 * when warm, and its GPU and memory differ. The in-app test on a real phone
 * decides.
 *
 *   npm run speed                      # build with data/, then 1×, 4× and 6×
 *   npm run speed -- --cpu 4 --no-build
 *   npm run speed -- --executable /opt/pw-browsers/chromium
 *
 * Needs the real index in data/ (npm run index:build) and Scryfall's image CDN
 * for the 12 card pictures. Writes .cache/speed/<date>.json.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { chromium, devices, expect } from '@playwright/test';

const { values } = parseArgs({
  options: {
    cpu: { type: 'string', default: '1,4,6' },
    'no-build': { type: 'boolean', default: false },
    port: { type: 'string', default: '4180' },
    executable: { type: 'string' },
  },
});

const rates = values.cpu.split(',').map(Number).filter((rate) => rate >= 1);
const url = `http://localhost:${values.port}/`;

if (!values['no-build']) {
  const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, MANIFEST_REQUIRE_DATA: '1', MANIFEST_BASE: '/' } });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const server = spawn('npx', ['vite', 'preview', '--port', values.port, '--strictPort'], { stdio: 'ignore', env: process.env });
const stop = () => server.kill();
process.on('exit', stop);

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The preview server didn't start on ${url}`);
}

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;

const CGROUP = '/sys/fs/cgroup/cpu/manifest-speed';

/**
 * Chrome's CPU throttling slows pages only ("Operation is only supported for
 * pages, not workers"), and recognition runs in workers. So on Linux the
 * browser runs in a cgroup that gives it 1/rate of this machine's CPU time,
 * workers included: this process joins it just before launching Chromium,
 * which inherits it, and leaves it after. Elsewhere only the page is slowed,
 * which barely moves the numbers, and the script says so.
 */
async function limitCpu(rate: number): Promise<{ how: string; release: () => Promise<void> }> {
  const cores = availableParallelism();
  try {
    await mkdir(CGROUP, { recursive: true });
    const period = 100_000;
    await writeFile(`${CGROUP}/cpu.cfs_period_us`, String(period));
    await writeFile(`${CGROUP}/cpu.cfs_quota_us`, rate <= 1 ? '-1' : String(Math.round((period * cores) / rate)));
    await writeFile(`${CGROUP}/cgroup.procs`, String(process.pid));
    return {
      how: rate <= 1 ? 'no limit' : `${(cores / rate).toFixed(2)} of ${cores} cores (cgroup)`,
      release: () => writeFile('/sys/fs/cgroup/cpu/cgroup.procs', String(process.pid)),
    };
  } catch {
    return { how: 'page only: workers are not slowed (no writable cgroup)', release: async () => {} };
  }
}

async function run(rate: number): Promise<{ rate: number; text: string }> {
  const limit = await limitCpu(rate);
  console.log(`  CPU: ${limit.how}`);
  const browser = await chromium.launch({ ...(values.executable ? { executablePath: values.executable } : {}), ...(proxy ? { proxy } : {}) });
  await limit.release();
  try {
    const context = await browser.newContext({ ...devices['Pixel 7'], ignoreHTTPSErrors: true });
    const page = await context.newPage();
    if (limit.how.startsWith('page only')) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
    await page.goto(url);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(page.getByLabel('Scan a photo')).toBeEnabled({ timeout: 120_000 });
    await page.getByRole('button', { name: 'Scanner settings' }).click();
    await page.getByText('Debugging', { exact: true }).click();
    await page.getByRole('button', { name: 'Run speed test' }).click();
    const result = page.getByTestId('speed-result');
    await result.waitFor({ timeout: 15 * 60_000 });
    return { rate, text: (await result.textContent()) ?? '' };
  } finally {
    await browser.close();
  }
}

await waitForServer();
const results: { rate: number; text: string }[] = [];
for (const rate of rates) {
  console.log(`\nCPU slowed ${rate}×…`);
  const result = await run(rate);
  console.log(result.text);
  results.push(result);
}
await mkdir('.cache/speed', { recursive: true });
const file = `.cache/speed/${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
await writeFile(file, JSON.stringify(results, null, 2));
console.log(`\nSaved ${file}`);
stop();
