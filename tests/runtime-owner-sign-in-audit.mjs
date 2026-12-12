import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";

// Real session cookies and disposable account files. Never resolve the host's
// default store, bootstrap path or persistent audit data.
const root = await mkdtemp(join(tmpdir(), "hgr-owner-sign-in-audit-"));
process.env.HALIEUS_DATA_DIR = root;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(root, "accounts");
process.env.HALIEUS_OWNER_BOOTSTRAP_FILE = join(root, "setup.txt");
const { loadAccountStore, registerAccountRoutes } = await import("../server/src/platform/accounts.ts");
const app = express();
app.use(express.json());
const realNow = Date.now;
let now = Date.UTC(2026, 11, 11, 23, 58, 55);
Date.now = () => now;
registerAccountRoutes(app);
const server = app.listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const summary = "/admin/snapshot?view=sign-in-audit";
const password = "FixturePasswordOnly-1";
async function request(path, cookie = "", body, headers = {}) {
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Cookie: cookie, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, headers: response.headers, body: await response.json(),
    cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
try {
  await loadAccountStore();
  const bootstrapCode = (await readFile(process.env.HALIEUS_OWNER_BOOTSTRAP_FILE, "utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
  const owner = await request("/auth/setup-owner", "", { bootstrapCode, username:"owner", displayName:"Owner", password });
  assert.equal(owner.status, 201);
  const members = {};
  for (const name of ["admin", "player"]) {
    const invite = await request("/admin/invites", owner.cookie, {label:name});
    const created = await request("/auth/redeem-invite", "", {
      inviteCode:invite.body.code, username:name, displayName:name, password,
    });
    assert.equal(created.status, 201);
    members[name] = created;
  }
  const { admin, player } = members;
  const adminPath = "/admin/accounts/" + admin.body.account.id;
  const playerPath = "/admin/accounts/" + player.body.account.id;
  assert.equal((await request(adminPath + "/role", owner.cookie, {role:"admin"})).status, 200);

  for (const cookie of ["", player.cookie, admin.cookie]) {
    const denied = await request(summary, cookie);
    assert.equal(denied.status, 403);
    assert.match(denied.headers.get("cache-control"), /no-store/);
    assert.deepEqual(Object.keys(denied.body).sort(), ["ok","reason"]);
  }
  const crossSite = await request(summary, owner.cookie, undefined, {Origin:"https://unrelated.invalid"});
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.body.signInAudit, undefined);
  const normal = await request("/admin/snapshot", owner.cookie);
  assert.equal(normal.body.canReviewSignIns, true);
  assert.equal((await request("/admin/snapshot", admin.cookie)).body.canReviewSignIns, undefined);
  assert.equal(normal.body.signInAudit, undefined, "Ordinary dashboard refresh must not load the audit");
  const initial = await request(summary, owner.cookie, undefined, {Origin:origin});
  assert.equal(initial.status, 200);
  assert.match(initial.headers.get("cache-control"), /private.*no-store/);
  assert.equal(initial.body.signInAudit.counts.deniedViews.count, 4);
  assert.equal(initial.body.signInAudit.counts.ownerViews.count, 1);
  assert.equal((await request("/auth/login", "", {username:"owner", password})).status, 200);
  assert.equal((await request(playerPath + "/status", owner.cookie, {status:"suspended"})).status, 200);
  assert.equal((await request("/auth/login", "", {username:"player", password})).status, 403);

  const accountFile = join(process.env.HALIEUS_ACCOUNT_DATA_DIR, "accounts.json");
  const before = await readFile(accountFile, "utf8");
  const wrong = { username:"owner", password:"DiscardedCredential" };
  const unknown = { ...wrong, username:"discarded-identity", deviceId:"DiscardedDevice" };
  const sent = { "X-Forwarded-For":"203.0.113.17", "User-Agent":"DiscardedAgent" };
  const rejected = await request("/auth/login", "", unknown, sent);
  const incorrect = await request("/auth/login", "", wrong);
  assert.equal(rejected.status, 401);
  assert.equal(incorrect.status, 401);
  assert.deepEqual(rejected.body, incorrect.body);
  assert.deepEqual(rejected.body, {ok:false, reason:"Username or password is incorrect."});
  for (let i = 0; i < 8; i++) {
    assert.equal((await request("/auth/login", "", {}, sent)).status, 401);
  }
  const limited = await request("/auth/login", "", unknown, sent);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);

  const result = await request(summary, owner.cookie);
  const minute = Math.floor(now / 60000) * 60000;
  const counter = count => ({ count, lastMinute: minute });
  assert.deepEqual(result.body, {ok:true, signInAudit: {asOf:minute, counts:{
    unknown:counter(1), invalid:counter(9), suspended:counter(1), limited:counter(1),
    ownerViews:counter(2), deniedViews:counter(4),
  }}}, "Only coarse times and counts are disclosed, including access to this view");
  assert.equal(await readFile(accountFile,"utf8"), before, "No disk writes from rejections or summary reads");
  const regular = await request("/admin/snapshot", admin.cookie);
  assert.equal(regular.body.signInAudit, undefined);
  assert.deepEqual(regular.body.audit, (await request("/admin/snapshot", owner.cookie)).body.audit);
  assert.doesNotMatch(JSON.stringify(regular.body), /discarded|203\.0\.113\.17|deniedViews|ownerViews/i);

  now = Date.UTC(2026, 11, 12);
  const reset = (await request(summary, owner.cookie)).body.signInAudit;
  for (const [reason, value] of Object.entries(reset.counts)) {
    assert.deepEqual(value, reason === "ownerViews" ? {count:1,lastMinute:now} : {count:0,lastMinute:null});
  }
  // Rollover never clears or weakens the existing authentication rate limit.
  assert.equal((await request("/auth/login", "", unknown)).status, 429);
  assert.equal((await request("/auth/logout", owner.cookie, {})).status, 200);
  assert.equal((await request(summary, owner.cookie)).status, 403);
  console.log("PASS rejected sign-ins: owner-only explicit counts, permissions, privacy, UTC expiry, unchanged throttling and logout");
} finally {
  Date.now = realNow;
  await new Promise(resolve => server.close(resolve));
  await rm(root, {recursive:true, force:true});
}
