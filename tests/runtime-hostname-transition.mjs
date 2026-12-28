// Synthetic hostnames and loopback only. No DNS, trust store or account changes.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { Agent, request } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { deploymentBlocker } from "../shared/platform/deployment-rooms.mjs";
import { io } from "socket.io-client";
import { startTlsFixture } from "./nginx-tls-fixture.mjs";

const root = resolve(import.meta.dirname, "..");
const nginx = process.env.HGR_LAB_NGINX_EXE;
const tlsDir = process.env.HGR_LAB_TLS_DIR;
assert.ok(nginx && tlsDir, "Supply a disposable Nginx and loopback certificate");
const release = JSON.parse(await readFile(join(root, "RELEASE.json"), "utf8"));
const ca = await readFile(join(tlsDir, "cert.pem"));
const names = ["legacy.hgr.test", "trial.hgr.test"];
const client = new Agent({
  ca, rejectUnauthorized: true, keepAlive: false,
  lookup(host, opts, done) {
    if (!names.includes(host)) return done(Error("Non-lab domain"));
    if (opts.all) return done(null, [{ address: "127.0.0.1", family: 4 }]);
    done(null, "127.0.0.1", 4);
  },
});
const work = await mkdtemp(join(tmpdir(), "hgr-host-transition-"));
const sockets = new Set();
let app, origin, edge, legacyURL, trialURL, args;
async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function call(base, path, { body, cookie, origin = base } = {}) {
  assert.ok([legacyURL, trialURL].includes(base));
  return new Promise((ok, fail) => {
    const req = request(base + path, {
      method: body ? "POST" : "GET", agent: client, headers: {
        Origin: origin, ...(cookie ? { Cookie: cookie } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
    }, res => {
      const chunks = [];
      res.on("error", fail);
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => {
        const data = Buffer.concat(chunks);
        ok({ status: res.statusCode, headers: res.headers, data, json: () => JSON.parse(data.toString()) });
      });
    });
    req.on("error", fail);
    req.setTimeout(6000, () => req.destroy(Error("Local request timeout")));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
async function ready(base, service) {
  for (let n = 0; n < 100; n++) {
    assert.equal(service.exitCode, null, "Local service exited");
    const res = await call(base, "/health").catch(e => {
      if (!["ECONNREFUSED", "ECONNRESET"].includes(e.code)) throw e;
    });
    if (res?.status === 200) {
      const health = res.json();
      assert.equal(health.releaseFingerprint, release.fingerprint);
      assert.equal(health.publicAppUrl, legacyURL);
      return;
    }
    await wait(100);
  }
  assert.fail("Local health check did not pass");
}
function nginxPath(file) {
  const clean = resolve(file).replaceAll("\\", "/");
  assert.doesNotMatch(clean, /["$\r\n]/);
  return clean;
}
async function startTrial(port, upstream) {
  const dir = join(work, "edge");
  for (const folder of ["logs", "conf", "temp"]) await mkdir(join(dir, folder), {recursive:true});
  const crt = nginxPath(join(tlsDir, "cert.pem"));
  const key = nginxPath(join(tlsDir, "key.pem"));
  const config = [
    "worker_processes 1; pid logs/nginx.pid; error_log logs/error.log;",
    "events { worker_connections 128; }",
    "http { access_log off; map $http_upgrade $ws { default upgrade; '' close; }",
    "server { listen 127.0.0.1:" + port + " ssl; server_name trial.hgr.test;",
    'ssl_certificate "' + crt + '"; ssl_certificate_key "' + key + '";',
    "if ($host != trial.hgr.test) { return 421; }",
    "location / { proxy_pass https://127.0.0.1:" + upstream + ";",
    'proxy_ssl_trusted_certificate "' + crt + '"; proxy_ssl_verify on;',
    "proxy_ssl_server_name on; proxy_ssl_name legacy.hgr.test;",
    "proxy_cache off; proxy_buffering off; proxy_http_version 1.1;",
    "proxy_set_header Host $http_host; proxy_set_header Upgrade $http_upgrade;",
    "proxy_set_header Connection $ws; proxy_set_header X-Forwarded-Proto https;",
    "proxy_set_header X-Forwarded-For $remote_addr; } } }",
  ].join("\n");
  await writeFile(join(dir, "conf", "nginx.conf"), config, {flag:"wx"});
  args = ["-p", nginxPath(dir) + "/", "-c", "conf/nginx.conf"];
  execFileSync(nginx, [...args, "-t"], {windowsHide:true, stdio:"pipe"});
  edge = spawn(nginx, [...args, "-g", "daemon off;"], {windowsHide:true, stdio:"ignore"});
  await ready(trialURL, edge);
}
async function stopTrial() {
  if (!edge || edge.exitCode !== null || edge.signalCode) return;
  const pid = Number((await readFile(join(work, "edge/logs/nginx.pid"), "utf8")).trim());
  assert.equal(pid, edge.pid, "Only the disposable listener may be stopped");
  const exited = once(edge, "exit");
  execFileSync(nginx, [...args, "-s", "quit"], {windowsHide:true, stdio:"pipe", timeout:3000});
  await Promise.race([exited, wait(5000, undefined, {ref:false})]);
  assert.equal(edge.exitCode, 0, "Temporary proxy must exit cleanly");
}
async function signIn(base, endpoint, body) {
  const res = await call(base, endpoint, {body});
  assert.ok([200,201].includes(res.status), endpoint + " failed");
  const raw = res.headers["set-cookie"]?.find(c => c.startsWith("halieus_session="));
  assert.ok(raw && /;\s*Secure/i.test(raw) && /;\s*HttpOnly/i.test(raw) && /SameSite=Lax/i.test(raw));
  assert.ok(!/;\s*Domain=/i.test(raw), "Only host-specific sessions are allowed");
  return { cookie: raw.split(";")[0], id: res.json().account.id };
}
async function connect(base, cookie, upgrade = false) {
  const socket = io(base, {agent:client, ca, rejectUnauthorized:true, autoConnect:false,
    reconnection:false, forceNew:true, timeout:6000,
    extraHeaders:{Cookie:cookie, Origin:base}, transports:upgrade ? ["polling","websocket"] : ["websocket"]});
  sockets.add(socket);
  const upgraded = upgrade && new Promise(resolve => {
    socket.io.once("open", () => {
      const engine = socket.io.engine;
      assert.equal(engine.transport.name, "polling");
      engine.once("upgrade", t => resolve(t.name));
    });
  });
  socket.connect();
  await new Promise((ok, fail) => {
    socket.once("connect", ok);
    socket.once("connect_error", () => fail(Error("Local socket connection failed")));
  });
  if (upgrade) assert.equal(await Promise.race([upgraded,wait(6500,undefined,{ref:false})]), "websocket");
  return socket;
}
async function ack(socket, event, ...parameters) {
  const result = await socket.timeout(6000).emitWithAck(event, ...parameters);
  assert.ok(result.ok, event + " rejected in rehearsal");
  return result;
}

try {
  const appPort = await freePort();
  origin = await startTlsFixture(appPort);
  const originalPort = Number(new URL(origin.base).port);
  const edgePort = await freePort();
  assert.ok(new Set([appPort, originalPort, edgePort]).size === 3);
  legacyURL = "https://" + names[0] + ":" + originalPort;
  trialURL = "https://" + names[1] + ":" + edgePort;
  const accountFile = join(work, "bootstrap.txt");
  const data = join(work, "data");
  await mkdir(data);
  // The compiled server normally checks for updates. Keep this rehearsal offline.
  const offline = join(work, "local-only.cjs");
  await writeFile(offline, [
    'const net = require("node:net");',
    'const connect = net.Socket.prototype.connect;',
    'net.Socket.prototype.connect = function(...args) {',
    '  const opts = Array.isArray(args[0]) ? args[0][0] : args[0];',
    '  const host = typeof opts === "object" ? opts.host : args[1];',
    '  if (host !== "127.0.0.1") throw Error("External connection disabled in this rehearsal");',
    '  return connect.apply(this, args);',
    '};',
    'globalThis.fetch = async () => { throw Error("Offline test"); };',
  ].join("\n"), {flag:"wx"});
  app = spawn(process.execPath, ["--require",offline,join(root,"server/dist/server/src/index.js")], {
    cwd:join(root,"server"), windowsHide:true, stdio:"ignore",
    env:{ SystemRoot:process.env.SystemRoot, PATH:process.env.PATH, TEMP:work, TMP:work, HOME:work,
      USERPROFILE:work, NODE_ENV:"test", SERVE_CLIENT:"true", PORT:String(appPort),
      HALIEUS_BIND_HOST:"127.0.0.1", HALIEUS_DATA_DIR:data, HALIEUS_ACCOUNT_DATA_DIR:join(data,"accounts"),
      HALIEUS_OWNER_BOOTSTRAP_FILE:accountFile, MEGA_MONOPOLY_DATA_DIR:join(data,"boards"),
      ROOM_SAVE_PATH:join(data,"rooms.json"), PUBLIC_APP_URL:legacyURL,
      CLIENT_ORIGINS:[legacyURL,trialURL].join(","), HGR_COUCH_COOP_PILOT:"1" },
  });
  await ready(legacyURL, app);
  const bootstrapCode = (await readFile(accountFile,"utf8")).match(/OWNER-[A-Z0-9-]+/)?.[0];
  assert.ok(bootstrapCode);
  const login = {username:"legacyowner", password:randomBytes(24).toString("hex")};
  const owner = await signIn(legacyURL, "/auth/setup-owner", {...login,displayName:"Legacy Owner",bootstrapCode});
  const invite = await call(legacyURL,"/admin/invites",{cookie:owner.cookie,body:{label:"Local play"}});
  const guest = await signIn(legacyURL,"/auth/redeem-invite",{inviteCode:invite.json().code,
    username:"trialguest",displayName:"Trial Guest",password:randomBytes(24).toString("hex")});
  await startTrial(edgePort, originalPort);
  await origin.verifyUntrusted();
  for (const base of [legacyURL, trialURL]) {
    assert.equal(deploymentBlocker((await call(base, "/health")).json()), null);
  }
  console.log("PASS original address remains canonical behind both TLS routes");
  for (const base of [legacyURL,trialURL]) {
    for (const [route, file] of [
      ["/","index.html"],["/sw.js","sw.js"],["/site.webmanifest","site.webmanifest"],
      ["/control/","control/index.html"],["/control/sw.js","control/sw.js"],
      ["/control/manifest.webmanifest","control/manifest.webmanifest"],
      ["/app-icon-192.png","app-icon-192.png"],["/app-icon-512.png","app-icon-512.png"],
    ]) {
      const res = await call(base,route);
      assert.equal(res.status,200,route);
      assert.ok(res.data.equals(await readFile(join(root,"client/dist",file))), route + " must serve built bytes");
    }
    for (const route of ["/health","/auth/status","/tournaments/capabilities"]) {
      const res = await call(base,route);
      assert.match(res.headers["cache-control"] || "",/no-store/i,route);
      assert.equal(res.headers["access-control-allow-origin"],base);
    }
    assert.equal((await call(base,"/internal/maintenance")).status,404);
  }
  console.log("PASS both shells, service workers, manifests, original icons, no-store and allowed origins");
  const anonymous = await call(trialURL,"/auth/status");
  assert.equal(anonymous.json().authenticated,false);
  const trial = await signIn(trialURL, "/auth/login", login);
  assert.equal(owner.id,trial.id);
  assert.ok(owner.cookie !== trial.cookie, "Each hostname needs a fresh session");
  for (const [cookie,id] of [[trial.cookie,owner.id],[undefined,null],[trial.cookie,owner.id]]) {
    const status = await call(trialURL,"/auth/status",{cookie});
    assert.equal(status.json().account?.id ?? null,id);
  }
  console.log("PASS separate secure host cookies and no shared login response");
  const host = await connect(trialURL,trial.cookie,true);
  const visitor = await connect(legacyURL,guest.cookie);
  const pair = (s,action,payload) => ack(s,"couch:pair",action,payload);
  const {code} = await pair(host,"create",{game:"connect-four",matchMode:"casual"});
  await pair(visitor,"request",{code});
  const {room} = await pair(host,"approve",{code,bestOf:1});
  let state;
  host.on("connect-four:state",next=>{state=next;});
  await ack(host,"connect-four:start",{code:room.code});
  await ack(host,"connect-four:drop",{code:room.code,column:0,expectedActionSequence:state.actionLog.at(-1).sequence});
  assert.equal(state.board.filter(Boolean).length,1);
  const before = {board:state.board,turn:state.currentTurnPlayerId,players:state.players.map(p=>p.id)};
  console.log("PASS polling upgrades to WebSocket and players on different routes complete one move");
  for (const base of [legacyURL, trialURL]) {
    const active = (await call(base, "/health")).json();
    assert.equal(active.activeConnectFourRooms, 1);
    assert.match(deploymentBlocker(active), /Connect Four \(1\)/);
  }
  console.log("PASS a live game blocks installation on both addresses");
  host.disconnect();
  await stopTrial();
  await assert.rejects(call(trialURL,"/health"),{code:"ECONNREFUSED"});
  assert.ok(visitor.connected);
  assert.equal((await call(legacyURL,"/auth/status",{cookie:owner.cookie})).json().account.id,owner.id);
  const after = (await call(legacyURL, "/health")).json();
  assert.match(deploymentBlocker(after), /Connect Four \(1\)/, "a disconnected player still has a recoverable room");
  const returning = await connect(legacyURL,owner.cookie);
  const noToken = await returning.timeout(6000).emitWithAck("connect-four:reconnect", {code:room.code});
  assert.equal(noToken.ok, false);
  console.log("PASS the account alone cannot reclaim a seat without its reconnect token");
  returning.on("connect-four:state",next=>{state=next;});
  const recovered = await ack(returning,"connect-four:reconnect",{code:room.code,reconnectToken:room.reconnectToken});
  state = recovered.state;
  assert.deepEqual({board:state.board,turn:state.currentTurnPlayerId,players:state.players.map(p=>p.id)},before);
  for (const column of [1,0,1,0,1,0]) {
    await ack(returning,"connect-four:drop",{code:room.code,column,expectedActionSequence:state.actionLog.at(-1).sequence});
  }
  assert.equal(state.phase,"finished");
  assert.equal(state.winnerPlayerId,before.players[0]);
  console.log("PASS trial shut down while original session, opponent, board and turn survive. Match finished.");
} finally {
  for (const s of sockets) s.disconnect();
  client.destroy();
  try {
    if (edge?.exitCode === null && !edge.signalCode) await stopTrial();
  } finally {
    try { await origin?.close(); } finally {
      if (app?.exitCode === null && !app.signalCode) {
        const ended = once(app, "exit");
        app.kill();
        await Promise.race([ended,wait(3000,undefined,{ref:false})]);
      }
      assert.equal(dirname(resolve(work)), resolve(tmpdir()));
      assert.match(basename(work), /^hgr-host-transition-[A-Za-z0-9_-]+$/);
      await rm(work,{recursive:true,force:true,maxRetries:4,retryDelay:150});
    }
  }
}
