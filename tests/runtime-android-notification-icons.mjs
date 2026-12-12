import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import { PNG } from "pngjs";
import { createHash } from "node:crypto";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (path) => readFile(resolve(root, path), "utf8");
const [main, control, sender, accounts, home] = await Promise.all([
  read("client/public/sw.js"),
  read("client/public/control/sw.js"),
  read("server/src/platform/pushNotifications.ts"),
  read("server/src/platform/accounts.ts"),
  read("client/src/platform/components/HomeScreen.tsx"),
]);

function bootServiceWorker(source, suffix) {
  const handlers = {};
  const notifications = [];
  const self = {
    location: { href: "https://halieus.remotewire.net/" + suffix },
    addEventListener(type, handler) { handlers[type] = handler; },
    registration: {
      showNotification(title, options) {
        notifications.push({ title, ...options });
        return Promise.resolve();
      },
    },
  };
  const precached = [];
  self.skipWaiting = () => Promise.resolve();
  const caches = { open: async () => ({ addAll: async paths => precached.push(...paths) }) };
  vm.runInNewContext(source, { self, URL, caches, console }, { filename: suffix });
  assert.equal(typeof handlers.push, "function");
  return {
    async install() {
      let done;
      handlers.install({waitUntil:promise=>done=promise});
      await done;
      return precached;
    },
    async push(payload) {
      let done;
      handlers.push({ data: { json: () => payload }, waitUntil(promise) { done = promise; } });
      assert.ok(done, "Service worker must keep push alive");
      await done;
      return notifications.at(-1);
    },
  };
}

const web = bootServiceWorker(main, "sw.js?release=4.7.4");
const general = await web.push({ title: "HGR", url: "/?inbox=1", tag: "general" });
assert.equal(general.icon, "/app-icon-192.png?identity=install-h6", "Use the approved main app icon");
assert.equal(general.badge, "/notification-badges/hgr.png", "Android status bar uses the H silhouette");
assert.equal(general.data.url, "/?inbox=1");

const mega = await web.push({ title: "Mega Board invite", game: "mega-board", url: "/?inbox=1" });
assert.equal(mega.icon, "/game-icons/mega-board.svg", "Use the existing Mega Board game icon");
assert.equal(mega.badge, "/notification-badges/mega-board.png", "Use the source-derived Mega Board M in the Android status bar");

const catalogue = await read("client/src/platform/games/catalog.ts");
const games = [...catalogue.matchAll(/\{ id: "([a-z-]+)", name: /g)].map(m=>m[1]);
assert.equal(new Set(games).size,15);
const precached=await web.install();
assert.deepEqual(precached.filter(p=>p.startsWith("/notification-badges/")).sort(),
  [...games,"hgr"].map(name=>`/notification-badges/${name}.png`).sort());
for(const game of games){
  const notice = await web.push({ title: "Game invitation", game });
  assert.equal(notice.icon,`/game-icons/${game}.svg`);
  assert.equal(notice.badge,`/notification-badges/${game}.png`);
  await read(`client/public/game-icons/${game}.svg`);
}
const unknown = await web.push({game:"tic-tac-toe",url:"https://example.org/"});
assert.equal(unknown.badge,general.badge);
assert.equal(unknown.data.url,"/");

const invalid = await web.push({ title: "Unexpected", game: "../../control/control-icon", icon: "https://invalid.example/icon.png" });
assert.equal(invalid.icon, general.icon, "Arbitrary game IDs must not become asset paths");
assert.equal(invalid.badge, general.badge, "Never accept arbitrary badge URLs");

const controlSw = bootServiceWorker(control, "control/sw.js?v=notification-identity");
const admin = await controlSw.push({ title: "HGR Control", icon: "/game-icons/mega-board.svg" });
assert.equal(admin.icon, "/control/control-icon.png?v=part26-control-approved2", "Control uses approved Control artwork only");
assert.equal(admin.badge, "/notification-badges/control.png", "Control status bar uses derived H-and-cog");
assert.equal(admin.data.url, "/control/", "Control notification stays in its own access area");

assert.match(sender, /game: typeof notice\.game === "string" \? notice\.game\.slice\(0,40\)/);
assert.match(accounts, /tag:"hgr-room-"\+invite\.id,\s*game:room\.game/);
assert.match(accounts, /tag:"hgr-request-"\+item\.id,\s*game:item\.game/);
assert.ok(home.includes("ACTIVE_GAME_IDS.has(newest.game as GameId)"));
assert.ok(home.includes("icon: noticeGame ? `/game-icons/${noticeGame}.svg`"));
assert.ok(home.includes("badge: noticeGame ? `/notification-badges/${noticeGame}.png`"));
const unique=new Set();
for (const name of ["hgr", "control", ...games]) {
  const bytes = await readFile(resolve(root, `client/public/notification-badges/${name}.png`));
  assert.equal(bytes.subarray(0,8).toString("hex"), "89504e470d0a1a0a", name + " must be PNG");
  assert.equal(bytes.readUInt32BE(16), 96, name + " must accommodate Android 4x status-bar resolution");
  assert.equal(bytes.readUInt32BE(20), 96, name + " must be square");
  assert.equal(bytes[25], 6, name + " must retain transparency (RGBA), not an opaque square");
  if (["control","hgr","mega-board"].includes(name)) continue;
  const {data}=PNG.sync.read(bytes);
  let visible=0;
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]===0) continue;
    assert.equal(data[i]+data[i+1]+data[i+2],765,name+" must be monochrome white");
    visible++;
  }
  assert.ok(visible>500&&visible<6800,name+" must be a non-empty silhouette with transparent edges");
  unique.add(createHash("sha256").update(data).digest("hex"));
}
assert.equal(unique.size,games.length-1);
console.log("PASS 15 game icons and badges, precache allowlist, hidden-page fallback, main H and Control isolation");
