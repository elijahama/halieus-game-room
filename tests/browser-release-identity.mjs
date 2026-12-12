import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { verifySpectatorRecovery } from './browser-spectator-recovery.mjs';

const root = resolve(import.meta.dirname, '..');
const version = (await readFile(resolve(root, 'VERSION'), 'utf8')).trim();
// HGR 5.0.0 requires a separately accepted complete Tournament Mode milestone.
assert.match(version, /^4\.(?:6|7|8|9)\.\d+[a-z]?$/, `Approved HGR pre-5.0 tournament development intent (got ${version})`);
const label = version.replace(/\.0$/, '');
const release = JSON.parse(await readFile(resolve(root, 'RELEASE.json'), 'utf8'));
const data = await mkdtemp(resolve(tmpdir(), 'hgr-built-identity-'));
const port = process.env.HGR_IDENTITY_TEST_PORT || '39461';
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [resolve(root, 'server/dist/server/src/index.js')], {
  cwd: resolve(root, 'server'),
  env: { ...process.env, PORT: port, SERVE_CLIENT: 'true', CLIENT_ORIGINS: base, HALIEUS_DATA_DIR: data,
    HALIEUS_ACCOUNT_DATA_DIR: resolve(data, 'accounts'), MEGA_MONOPOLY_DATA_DIR: resolve(data, 'mega-board'),
    ROOM_SAVE_PATH: resolve(data, 'rooms.json'), HALIEUS_OWNER_BOOTSTRAP_FILE: resolve(data, 'bootstrap.txt') },
  windowsHide: true, stdio: 'pipe',
});
let output = '';
server.stdout.on('data', (s) => output += s);
server.stderr.on('data', (s) => output += s);
let browser;
try {
  let health;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(output);
    try { health = await (await fetch(`${base}/health`)).json(); break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(health?.version, version, output);
  assert.equal(health.releaseFingerprint, release.fingerprint, 'Built server fingerprint');
  browser = await chromium.launch({ headless: true, executablePath: process.env.HGR_BROWSER_EXECUTABLE || undefined });
  const context = await browser.newContext();
  await context.addInitScript(() => sessionStorage.setItem('halieus-intro-seen-v4', '1'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/auth/status', (route) => route.fulfill({ json: {
    ok: true, setupRequired: false, authenticated: true, registration: 'invite-only', accessRequestsEnabled: true,
    account: { id: 'identity-test', username: 'tester', displayName: 'Release Test', role: 'player', status: 'active', avatar: 'H', playerColor: '#8b5cf6', createdAt: 0, lastLoginAt: null },
  } }));
  await page.goto(base);
  await page.locator('.halieus-side-account').click();
  const info = page.locator('.account-build-info-label');
  await info.waitFor();
  assert.equal((await info.textContent()).trim(), `Build ${label}`);
  assert.equal(await info.getAttribute('aria-label'), `Halieus Game Room build ${label}`);
  assert.equal(await page.getByRole('button', { name: 'Build Info', exact: true }).count(), 0);
  assert.equal(await page.locator('html').getAttribute('data-halieus-build'), version);
  assert.equal(await page.locator('html').getAttribute('data-halieus-release'), release.fingerprint);
  const expectedCache = `halieus-shell-v${version.replaceAll('.', '-')}-${release.fingerprint}`;
  await page.waitForFunction(async (expected) => (await caches.keys()).includes(expected), expectedCache);
  const activeWorker = await page.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL);
  assert.equal(new URL(activeWorker).searchParams.get('release'), release.fingerprint);
  // Runtime identity guard moves both favicon links to a fresh, release-aware
  // revision so Chrome/Brave cannot keep the superseded H.
  assert.equal(
    await page.locator('#halieus-dynamic-favicon').getAttribute('href'),
    `/halieus-mark.svg?v=${version}-brand-h9`,
  );
  assert.equal(
    await page.locator('link[rel="shortcut icon"]').getAttribute('href'),
    `/halieus-mark.svg?v=${version}-brand-h9`,
  );
  assert.deepEqual(errors, []);
  console.log(`PASS: rendered Build ${label}; browser/server ${version}; ${release.fingerprint}; cache ${expectedCache}; favicon identity; no page errors`);
  await context.close();
  await verifySpectatorRecovery(browser, base, resolve(data, 'bootstrap.txt'));
} finally {
  await browser?.close();
  server.kill();
  if (server.exitCode === null) await new Promise((r) => server.once('exit', r));
  await rm(data, { recursive: true, force: true });
}
