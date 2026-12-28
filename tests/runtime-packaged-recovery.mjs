// Private, local acceptance of two already built checkouts. No deployment engine,
// service manager, production data, remote paths or externally supplied URLs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const [baseline, candidate] = await Promise.all(["HGR_LAB_BASELINE", "HGR_LAB_PACKAGE"].map(async key => {
  assert(process.env[key], "Specify a private built checkout in " + key);
  const root = await realpath(process.env[key]);
  const entry = join(root, "server/dist/server/src/index.js");
  const source = await readFile(entry, "utf8");
  assert(source.includes('httpServer.listen(PORT, "127.0.0.1",') ||
    source.includes("httpServer.listen({ port: PORT, host: process.env.HALIEUS_BIND_HOST"),
    "Only a loopback-capable lab build may run");
  const manifest = JSON.parse(await readFile(join(root, "RELEASE.json"), "utf8"));
  return { root, entry, manifest };
}));
assert.notEqual(candidate.root, baseline.root);
assert.notEqual(candidate.manifest.fingerprint, baseline.manifest.fingerprint);
const icons = ["app-icon-192.png", "app-icon-512.png"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const root = await mkdtemp(join(tmpdir(), "hgr-built-rehearsal-"));
const data = join(root, "store"), setup = join(root, "setup.txt");
let instance, base, cookie;
async function stop(signal = "SIGTERM") {
  if (!instance) return;
  const child = instance;
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill(signal);
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
  instance = undefined;
}
async function request(route, options = {}) {
  return fetch(base + route, { ...options, redirect: "error", signal: AbortSignal.timeout(3000) });
}
async function boot(build, damaged = false) {
  assert(!instance);
  const stage = await mkdtemp(join(root, "stage-"));
  const cwd = join(stage, "server"), files = join(stage, "client/dist");
  await mkdir(cwd);
  await cp(join(build.root, "client/dist"), files, { recursive: true });
  if (damaged) await writeFile(join(files, icons[1]), "fixture: invalid asset");
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  base = "http://127.0.0.1:" + port;
  const env = { HALIEUS_BIND_HOST: "127.0.0.1", HALIEUS_DATA_DIR: data,
    HALIEUS_OWNER_BOOTSTRAP_FILE: setup, ROOM_SAVE_PATH: join(data, "rooms.json"),
    NODE_ENV: "test", PORT: String(port), SERVE_CLIENT: "true",
    CLIENT_ORIGINS: base, PUBLIC_APP_URL: base, HGR_INTERNAL_MAINTENANCE_AUTH_FILE: join(root, "absent.header") };
  for (const key of ["SystemRoot", "PATH", "TEMP", "TMP", "HOME", "USERPROFILE"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  instance = spawn(process.execPath, [build.entry], { env, cwd, stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 120; i++) {
    assert.equal(instance.exitCode, null, "Isolated application exited during startup");
    const health = await request("/health").then(res => res.ok ? res.json() : null).catch(() => null);
    if (health?.status === "online") return health;
    await wait(100);
  }
  throw Error("Local readiness timeout");
}
async function accept(build, health) {
  assert.equal(health.version, build.manifest.version);
  assert.equal(health.releaseFingerprint, build.manifest.fingerprint, "Unexpected running release");
  assert.equal(health.activeRooms, 0);
  for (const file of icons) {
    const r = await request("/" + file);
    assert.equal(r.status, 200);
    const expected = sha(await readFile(join(build.root, "client/public", file)));
    assert.equal(sha(Buffer.from(await r.arrayBuffer())), expected, "Served asset mismatch " + file);
  }
  if (cookie) {
    const response = await request("/admin/public-access", { headers: { cookie } });
    assert.equal(response.status, 200, "Original owner session was lost");
    assert.equal(await readFile(join(data, "sentinel"), "utf8"), "synthetic data");
  }
}
try {
  await mkdir(data);
  await writeFile(join(data, "sentinel"), "synthetic data");
  await accept(baseline, await boot(baseline));
  const bootstrapCode = (await readFile(setup, "utf8")).match(/OWNER-[A-Z0-9-]+/)?.[0];
  assert(bootstrapCode);
  const account = await request("/auth/setup-owner", { method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ bootstrapCode, username: "testowner", displayName: "Test Owner",
      password: randomBytes(24).toString("hex") }) });
  assert.equal(account.status, 201);
  cookie = account.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  await stop();
  console.log("PASS compiled baseline identity, both served icons and isolated owner setup");
  const active = await boot(candidate);
  await accept(candidate, active);
  assert.equal(active.roomCountSchema, 1);
  console.log("PASS rebuilt package and original owner session after transition");
  await stop("SIGKILL");
  await accept(candidate, await boot(candidate));
  console.log("PASS abrupt application termination and restart with the same durable store");
  await stop();
  const broken = await boot(candidate, true);
  await assert.rejects(accept(candidate, broken), /Served asset mismatch app-icon-512/);
  console.log("PASS online process with damaged served bytes rejected");
  await stop();
  await accept(baseline, await boot(baseline));
  console.log("PASS baseline fingerprint, served icons, owner session and data restored");
  await stop();
  await accept(baseline, await boot(baseline));
  console.log("PASS baseline remains usable after a further restart");
} finally {
  await stop();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
