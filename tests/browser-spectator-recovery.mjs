// Uses only the release test's own compiled server and disposable data directory.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { io } from "socket.io-client";

export async function verifySpectatorRecovery(browser, base, setupFile) {
  const sockets = [];
  const context = await browser.newContext({
    viewport: { width: 820, height: 1180 }, reducedMotion: "reduce", serviceWorkers: "block",
  });
  async function post(path, body, account) {
    const response = await fetch(base + path, {
      method: "POST", headers: { Origin: base, "Content-Type": "application/json",
        ...(account ? { Cookie: account.cookie } : {}) }, body: JSON.stringify(body),
    });
    assert.ok(response.ok, path + " failed with " + response.status);
    return { ...await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  async function connect(account) {
    const socket = io(base, { extraHeaders: { Cookie: account.cookie }, transports: ["websocket"],
      forceNew: true, reconnection: false, timeout: 5000 });
    sockets.push(socket);
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    return socket;
  }
  async function ack(socket, event, payload) {
    const result = await socket.timeout(5000).emitWithAck(event, payload);
    assert.ok(result.ok, event + " failed");
    return result;
  }
  try {
    const bootstrapCode = (await readFile(setupFile, "utf8")).match(/OWNER-[A-Z0-9-]+/)?.[0];
    const user = username => ({ username, displayName: username, password: "temporary-identity-fixture" });
    const owner = await post("/auth/setup-owner", { bootstrapCode, ...user("smokeowner") });
    async function createPlayer(username) {
      const invite = await post("/admin/invites", { label: username }, owner);
      return post("/auth/redeem-invite", { inviteCode: invite.code, ...user(username) });
    }
    const viewer = await createPlayer("viewerqa");
    const own = await connect(viewer);
    const a = await connect(owner);
    const b = await connect(await createPlayer("guestqa"));
    const seat = await ack(own, "game:create", { code: "SAVEDQ", playerName: "viewerqa" });
    const code = "WATCHQ";
    const room = await ack(a, "game:create", { code, playerName: "smokeowner" });
    await ack(b, "game:join", { code, playerName: "guestqa" });
    let { state } = await ack(a, "game:start", { code });
    // The spectator banner belongs to the board, after the initial turn-order screen.
    for (let n = 0; state.phase === "ordering"; n++) {
      assert.ok(n < 40);
      const id = state.orderRollEligiblePlayerIds.find(id => !state.orderRollCompletedPlayerIds.includes(id));
      ({ state } = await ack([a, b].find(s => s.id === id), "game:order-roll", { code }));
    }
    const access = disabledFeatures => post("/admin/accounts/" + viewer.account.id + "/access", { disabledFeatures }, owner);
    await access(["host", "join", "roomChat", "history", "feedback"]);
    const [name, value] = viewer.cookie.split("=");
    await context.addCookies([{ name, value, url: base, httpOnly: true }]);
    await context.addInitScript(session => {
      sessionStorage.setItem("halieus-intro-seen-v4", "1");
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("mega-board-session-v1", JSON.stringify(session));
        sessionStorage.setItem("seeded", "1");
      }
    }, { code: "SAVEDQ", playerName: "viewerqa", reconnectToken: seat.reconnectToken });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const route = base + "/spectate/mega/" + code + "?createdAt=";
    const banner = page.locator(".mega-spectator-banner");
    const checkSeat = async () => assert.ok(await page.evaluate(token =>
      JSON.parse(localStorage.getItem("mega-board-session-v1") || "{}").reconnectToken === token,
    seat.reconnectToken), "The separate player seat must remain recoverable");
    await page.goto(route + room.room.createdAt);
    await banner.waitFor();
    await checkSeat();
    await page.reload();
    await banner.waitFor();
    await checkSeat();
    for (const stale of [true, false]) {
      if (!stale) await access(["watch"]);
      await page.goto(route + (room.room.createdAt - Number(stale)));
      await page.waitForURL(base + "/");
      await checkSeat();
      assert.equal(await banner.count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log("PASS signed-in spectator reload, stale match and revoked access preserve a separate player seat");
  } finally {
    for (const socket of sockets) socket.disconnect();
    await context.close();
  }
}
