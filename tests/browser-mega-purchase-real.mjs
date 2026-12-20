import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { createInitialGameState } from "../shared/games/mega-board/game-state.ts";
import { BOARD_SPACES, isOwnableBoardSpace } from "../shared/games/mega-board/board.ts";

const root = resolve(import.meta.dirname, "..");
const dir = await mkdtemp(join(tmpdir(), "hgr-board-qa-"));
process.env.HALIEUS_DATA_DIR = dir;
process.env.ROOM_SAVE_PATH = join(dir, "rooms.json");
const { rooms } = await import("../server/src/games/mega-board/state/rooms.ts");
const { registerAssetHandlers } = await import("../server/src/games/mega-board/handlers/assetHandlers.ts");
const { registerPurchaseHandlers } = await import("../server/src/games/mega-board/handlers/purchaseHandlers.ts");
const { registerDepotHandlers } = await import("../server/src/games/mega-board/handlers/depotHandlers.ts");
const { syncOptionalActionTimer } = await import("../server/src/games/mega-board/utils/game-state.ts");
const { flushRoomSaveStrict } = await import("../server/src/games/mega-board/utils/persistence.ts");

const code = "FUNDS1";
const players = Array.from({ length: 8 }, (_, i) => ({ id: "p" + i, name: "Seat " + (i + 1), isAi: false, isConnected: true }));
const io = { to() { return this; }, emit() {} };
const handlers = new Map();
const socket = { id: players[0].id, on(event, fn) { handlers.set(event, fn); } };
for (const register of [registerAssetHandlers, registerPurchaseHandlers, registerDepotHandlers]) register(io, socket);

function match() {
  const state = createInitialGameState(code, players);
  state.phase = "playing";
  state.currentPlayerIndex = 0;
  state.turnPhase = "purchase";
  state.players.forEach((p, i) => { p.position = i === 0 ? 51 : 20; });
  Object.assign(state.players[0], { cash: 300, properties: [1, 3, 4, 6, 10] });
  for (const id of state.players[0].properties) state.propertyOwners[id] = "p0";
  state.propertyDevelopments = { 1: 2, 3: 1, 4: 1 };
  state.railroadDepots[6] = true;
  state.bankInventory.depots--;
  state.pendingPurchase = { playerId: "p0", spaceId: 51, price: BOARD_SPACES[51].price };
  rooms.set(code, { code, players, hostId: "p0", gameState: state, started: true,
    createdAt: Date.now(), updatedAt: Date.now(), ranked: false, blitz: false, betaTournamentTest: true });
  return state;
}

const main = await readFile(join(root, "client/src/main.tsx"), "utf8");
const paths = ["index.css", ...Array.from(main.matchAll(/import "\.\/styles\/([^"]+\.css)";/g), m => "styles/" + m[1])];
const css = (await Promise.all(paths.map(path => readFile(join(root, "client/src", path), "utf8")))).join("\n");
const bundle = await build({
  entryPoints: [join(root, "tests/fixtures/mega-purchase-real.tsx")], write: false, platform: "browser",
  bundle: true, format: "iife", loader: { ".svg": "dataurl", ".png": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" }, logLevel: "silent",
});
const browser = await chromium.launch({ headless: true, executablePath: process.env.HGR_BROWSER_EXECUTABLE || undefined });
const errors = [];
async function mount(viewport, state, spectator = false) {
  const page = await browser.newPage({ viewport, hasTouch: true });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  await page.exposeFunction("act", (action, spaceId) => {
    let result;
    handlers.get("game:" + action)({ code, spaceId }, response => { result = response; });
    assert.equal(result.ok, true, result.reason);
    return result.state;
  });
  await page.setContent('<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="fixture"></div></html>');
  await page.addStyleTag({ content: css });
  await page.evaluate(({state, spectator}) => { window.match = state; window.spectator = spectator; }, {state, spectator});
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.locator(".board-grid").waitFor();
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });

try {
  for (const [width, height] of [[320,568], [390,844], [844,390], [820,1180], [1440,900]]) {
    const state = match();
    if (width === 820) state.pendingSpeedDieAction = { type: "mr-monopoly", playerId: "p0", resumeAction: "advance-turn", whiteDiceTotal: 5 };
    const page = await mount({width,height}, state);
    try {
      assert.ok(await button(page, "Cannot afford").isDisabled());
      if (process.env.HGR_SHOTS) await page.screenshot({path:join(process.env.HGR_SHOTS,"buy-"+width+".png")});
      await button(page, "Manage properties").tap();
      const dialog = page.getByRole("dialog", {name:"Properties", exact:true});
      await dialog.waitFor();
      assert.equal(await page.locator(".purchase-reveal-panel").count(), 0);
      const rect = await dialog.boundingBox();
      assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1 && rect.y >= -1 && rect.y + rect.height <= height + 1,
        "Keep the whole dialog available " + JSON.stringify({rect,width,height}));
      assert.equal(await dialog.locator("button.property-build-action:enabled:not(.is-sell,.is-asset)").count(), 0);
      assert.equal(await button(dialog, "Sell level • £25").nth(1).isDisabled(), true, "No uneven sales");
      assert.match(await dialog.getByRole("status").innerText(), /Raise £100/);
      const cash = dialog.locator('[title="Available cash"]');
      for (const [name, expected] of [["Sell level • £25",325], ["Sell depot • £50",375], ["Mortgage • £75",450]]) {
        await button(dialog, name).first().tap();
        await page.waitForFunction(value => document.querySelector('[title="Available cash"]')?.textContent.includes("£" + value), expected);
        assert.equal(state.players[0].cash, expected);
        assert.equal(state.pendingPurchase.price, 400);
      }
      assert.match(await cash.innerText(), /£450/);
      if (process.env.HGR_SHOTS) await page.screenshot({path:join(process.env.HGR_SHOTS,"cash-"+width+".png")});
      assert.match(await dialog.getByRole("status").innerText(), /now afford/);
      await button(dialog, "Return to purchase").tap();
      assert.match(await page.locator(".purchase-reveal-panel").innerText(), /Knightsbridge/);
      assert.ok(await button(page, "Buy").isEnabled());
      await button(page, "Manage properties").tap();
      assert.match(await cash.innerText(), /£450/);
      await page.keyboard.press("Escape");
      const pass = width === 820;
      await button(page, pass ? "Pass to Auction" : "Buy").tap();
      await page.locator(".purchase-reveal-panel").waitFor({state:"detached"});
      if (pass) assert.equal(state.pendingAuction.spaceId, 51);
      else assert.equal(state.propertyOwners[51], "p0");
      assert.equal(state.pendingPurchase, null);
      console.log("PASS", width, height, "real board, property manager, three handler acknowledgements,", pass ? "Pass" : "Buy");
    } catch (error) {
      if (process.env.HGR_SHOTS) await page.screenshot({path:join(process.env.HGR_SHOTS,"failed-"+width+".png")});
      throw error;
    } finally { await page.close(); }
  }
  for (const mode of ["spectator", "paused", "autopilot"]) {
    const state = match();
    if (mode === "paused") state.pauseState = { pausedAt: Date.now() };
    if (mode === "autopilot") state.players[0].autopilotEnabled = true;
    const page = await mount({width:390,height:844}, state, mode === "spectator");
    assert.equal(await page.locator(".purchase-reveal-panel button").count(), 0, mode);
    await page.close();
  }
  const ownableNames = BOARD_SPACES.filter(isOwnableBoardSpace).map(space => space.name);
  for (const [width, height] of [[320,568], [390,844], [600,900], [820,1180], [1180,820], [1440,900]]) {
    const state = match();
    Object.assign(state, { pendingPurchase: null, turnPhase: "roll", pendingJailMove: { playerId: "p3", diceTotal: 3 } });
    state.players.forEach((player, index) => Object.assign(player, {
      position: index === 0 ? 0 : index <= 3 ? 13 : 6, inJail: index === 1, jailTurns: index === 1 ? 2 : 0,
      isConnected: index !== 4, isAi: index === 5, autopilotEnabled: index === 6, isBankrupt: index === 7,
    }));
    Object.assign(state.propertyDevelopments, { 1:4, 15:4, 27:4, 40:4, 48:5, 49:6 });
    const page = await mount({width,height}, state);
    try {
      if (width === 1440) await page.addStyleTag({content:".board-grid { zoom:1.25 }"});
      const jail = page.locator('.board-occupancy-counter[data-zone="jail"]');
      const station = page.locator('.board-occupancy-counter[data-zone="space"]');
      await jail.waitFor();
      // Measure after the board layout and the initial token positioning transition.
      await page.evaluate(() => Promise.all(document.querySelector(".animated-token-layer")
        .getAnimations({subtree:true}).filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))));
      const measurements = await page.evaluate(() => {
        const failures = [], names = [], compact = [];
        const intersects = (a,b) => Math.min(a.right,b.right) > Math.max(a.left,b.left) + 1 &&
          Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top) + 1;
        const outside = (a,b) => a.left < b.left - 1 || a.top < b.top - 1 || a.bottom > b.bottom + 1 || a.right > b.right + 1;
        for (const tile of document.querySelectorAll(".board-space:has(> .asset-class-strip)")) {
          const name = tile.querySelector(".board-space-name"), price = tile.querySelector(".board-space-price");
          const strip = tile.querySelector(".asset-class-strip").getBoundingClientRect();
          names.push(name.textContent);
          compact.push(name.dataset.compactName);
          if (name.textContent !== tile.dataset.spaceName || !tile.getAttribute("aria-label").includes(name.textContent)) failures.push("Name " + name.textContent);
          for (const item of [name,price]) {
            const rect = item.getBoundingClientRect();
            if (rect.height <= 0 || rect.width <= 0 || outside(rect,tile.getBoundingClientRect()) || intersects(rect,strip) ||
              item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1) failures.push("Fit " + name.textContent);
          }
          if (intersects(name.getBoundingClientRect(), price.getBoundingClientRect())) failures.push("Price " + name.textContent);
          for (const piece of tile.querySelectorAll(".development-piece,.depot-marker")) {
            if (outside(piece.getBoundingClientRect(), strip)) failures.push("Development " + name.textContent);
          }
        }
        const tokens = [...document.querySelectorAll(".animated-board-token,.board-occupancy-counter")].map(token => token.getBoundingClientRect());
        for (let i = 0; i < tokens.length; i++) {
          if (outside(tokens[i],document.querySelector(".board-grid").getBoundingClientRect())) failures.push("Token outside board " + i);
          if (tokens.slice(i+1).some(rect => intersects(rect,tokens[i]))) failures.push("Occupancy collision " + i);
        }
        return { failures, names, compact, count: tokens.length };
      });
      assert.deepEqual(measurements.names, ownableNames);
      assert.equal(new Set(measurements.compact).size, ownableNames.length, "Every compact name identifies one asset");
      assert.deepEqual(measurements.failures, [], "Board geometry " + width);
      assert.equal(measurements.count, 5, "Current player, three Jail zones and one station counter");
      assert.equal(await station.getAttribute("data-count"), "3", "AI, disconnected and autopilot, excluding bankruptcy");
      if (process.env.HGR_SHOTS) await page.screenshot({path:join(process.env.HGR_SHOTS,"occupancy-"+width+".png")});
      await jail.tap();
      assert.match(await page.getByRole("dialog",{name:"Jail",exact:true}).innerText(), /1 attempt left/);
      await button(page, "Close occupants").tap();
      await station.tap();
      assert.equal(await page.locator(".board-occupancy-list li").count(), 3);
      await button(page, "View title deed").tap();
      assert.equal(await page.locator(".property-deed-title-strip h2").innerText(), "King's Cross Station");
      const visitors = page.locator(".deed-visitors li bdi");
      assert.deepEqual(await visitors.allTextContents(), state.players.slice(4,7).map(player => player.name));
      assert.ok(await page.locator(".property-deed-card").evaluate(el => el.scrollWidth <= el.clientWidth));
      if (process.env.HGR_SHOTS) await page.screenshot({path:join(process.env.HGR_SHOTS,"deed-"+width+".png")});
      await button(page, "Close property card").tap();
      const tile = page.locator('[data-space-name="Knightsbridge"]');
      await tile.focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.locator(".property-deed-title-strip h2").innerText(), "Knightsbridge");
      assert.equal(await visitors.count(), 0);
      await page.keyboard.press("Escape");
      await page.locator(".property-deed-card").waitFor({state:"detached"});
      assert.ok(await tile.evaluate(el => el === document.activeElement));
      await page.locator(".is-jail-corner").focus();
      await page.keyboard.press("Enter");
      await button(page, "Jail release pending (1)").tap();
      assert.match(await page.locator(".board-occupancy-inspector").innerText(), /Movement pending/);
      await button(page, "Close occupants").tap();
      // Tickets still require selecting an allowed destination and confirming.
      state.pendingJailMove = null;
      state.pendingMegaAction = { type:"bus-ticket", playerId:"p0", allowedPositions:[1,3,6] };
      state.turnPhase = "mega-choice";
      await page.evaluate(value => window.nextState(value), state);
      const destinations = page.getByRole("combobox", {name:"Destination"});
      await destinations.waitFor();
      assert.ok(await station.isDisabled());
      await destinations.selectOption("6");
      await button(page, "Use Ticket").tap();
      assert.equal(await page.evaluate(() => window.busMove), 6);
      if (width === 390) {
        state.pendingMegaAction = null;
        state.turnPhase = "roll";
        await page.evaluate(value => window.nextState(value), state);
        await page.waitForFunction(() => document.querySelector('.board-occupancy-counter[data-zone="space"]')?.disabled === false);
        await station.tap();
        await button(page, "View title deed").tap();
        state.players[0].position = 6;
        await page.evaluate(value => window.nextState(value), state);
        await page.waitForFunction(() => document.querySelector(".is-travelling-token") &&
          document.querySelector('.board-occupancy-counter[data-zone="space"]')?.dataset.count === "3");
        assert.equal(await visitors.count(), 3);
        await page.waitForFunction(() => !document.querySelector(".is-travelling-token") &&
          document.querySelector('.board-occupancy-counter[data-zone="space"]')?.dataset.count === "4");
        assert.equal(await visitors.count(), 4);
      }
      console.log("PASS", width, height, "37 labels and prices, strips, development, Jail, station, deeds and ticket");
    } finally { await page.close(); }
  }
  assert.deepEqual(errors, []);
} finally {
  syncOptionalActionTimer(io, code, { turnPhase: "finished" });
  rooms.clear();
  await flushRoomSaveStrict();
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
