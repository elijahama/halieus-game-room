import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInitialGameState } from "../shared/games/mega-board/game-state.ts";
import { BOARD_SPACES, getPropertyGroupSpaces } from "../shared/games/mega-board/board.ts";
import { canRaisePurchaseFunds } from "../shared/games/mega-board/purchase-management.ts";

// Handlers enqueue real saves and arm the post-purchase turn clock.
const dir = await mkdtemp(join(tmpdir(), "hgr-purchase-"));
process.env.HALIEUS_DATA_DIR = dir;
process.env.ROOM_SAVE_PATH = join(dir, "rooms.json");
const { rooms } = await import("../server/src/games/mega-board/state/rooms.ts");
const { registerAssetHandlers } = await import("../server/src/games/mega-board/handlers/assetHandlers.ts");
const { registerPurchaseHandlers } = await import("../server/src/games/mega-board/handlers/purchaseHandlers.ts");
const { registerDepotHandlers } = await import("../server/src/games/mega-board/handlers/depotHandlers.ts");
const { registerBuildingHandlers } = await import("../server/src/games/mega-board/handlers/buildingHandlers.ts");
const { registerTradeHandlers } = await import("../server/src/games/mega-board/handlers/tradeHandlers.ts");
const { registerTurnHandlers } = await import("../server/src/games/mega-board/handlers/turnHandlers.ts");
const { flushRoomSaveStrict, loadRoomsFromDisk } = await import("../server/src/games/mega-board/utils/persistence.ts");
const { reconnectRoomPlayer } = await import("../server/src/games/mega-board/utils/reconnection.ts");
const { syncOptionalActionTimer } = await import("../server/src/games/mega-board/utils/game-state.ts");

const code = "PURCH1";
const landed = BOARD_SPACES.find(s => s.name === "Knightsbridge");
const [a, b, c] = getPropertyGroupSpaces("brown");
const station = BOARD_SPACES.find(s => s.type === "railroad");
const utility = BOARD_SPACES.find(s => s.type === "utility");
const emitted = [];
const io = { to() { return this; }, emit(event) { emitted.push(event); } };
const handlers = new Map();
for (const id of ["buyer", "opponent", "observer", "restored"]) {
  const map = new Map();
  const socket = { id, on(event, callback) { map.set(event, callback); } };
  for (const register of [registerAssetHandlers, registerPurchaseHandlers, registerDepotHandlers,
    registerBuildingHandlers, registerTradeHandlers, registerTurnHandlers]) register(io, socket);
  handlers.set(id, map);
}

function fixture() {
  const players = ["buyer", "opponent"].map(id => ({
    id, name: id, isAi: false, isConnected: true, reconnectToken: "test-" + id,
  }));
  const state = createInitialGameState(code, players);
  const buyer = state.players[0];
  state.phase = "playing";
  state.turnPhase = "purchase";
  state.currentPlayerIndex = 0;
  state.pendingPurchase = { playerId: buyer.id, spaceId: landed.id, price: landed.price };
  buyer.cash = landed.price - 1;
  buyer.position = landed.position;
  buyer.properties = [a.id, b.id, c.id, station.id, utility.id];
  for (const id of buyer.properties) state.propertyOwners[id] = buyer.id;
  state.railroadDepots[station.id] = true;
  state.bankInventory.depots--;
  rooms.set(code, { code, hostId: buyer.id, started: true, gameState: state, players,
    createdAt: Date.now(), updatedAt: Date.now(), ranked: false, blitz: false, betaTournamentTest: true });
  return state;
}

function request(action, space, id = "buyer") {
  const fn = handlers.get(id).get("game:" + action);
  assert.equal(typeof fn, "function", action);
  let reply;
  fn({ code, spaceId: space?.id }, response => { reply = response; });
  assert.ok(reply, action);
  return reply;
}

function denied(action, space, id) {
  const state = rooms.get(code).gameState;
  const before = structuredClone(state);
  const result = request(action, space, id);
  assert.equal(result.ok, false, "Must deny " + action + " for " + (id ?? "buyer"));
  assert.deepEqual(state, before, action + " must not change state");
}

function liquidate(action, space, refund, id) {
  const state = rooms.get(code).gameState;
  const pending = { ...state.pendingPurchase };
  const before = state.players[0].cash;
  const result = request(action, space, id);
  assert.equal(result.ok, true, result.reason);
  assert.equal(state.players[0].cash, before + refund);
  assert.equal(state.turnPhase, "purchase");
  assert.deepEqual(state.pendingPurchase, pending);
  assert.deepEqual(result.state.pendingPurchase, pending);
  assert.equal(result.state.players[0].cash, before + refund);
}

try {
  const state = fixture();
  const buyer = state.players[0];
  assert.equal(canRaisePurchaseFunds(state, buyer.id), true);
  assert.equal(canRaisePurchaseFunds(state, "opponent"), false);
  denied("purchase");
  handlers.get("buyer").get("game:trade-live-update")({ code });
  assert.equal(emitted.includes("game:trade-live"), false);
  for (const patch of [{ playerId: "opponent" }, { price: 1 }, { spaceId: a.id }]) {
    const old = state.pendingPurchase;
    state.pendingPurchase = { ...old, ...patch };
    denied("mortgage", utility);
    denied("decline-purchase");
    state.pendingPurchase = old;
  }
  denied("mortgage", landed);
  for (const id of ["opponent", "observer"]) {
    denied("mortgage", a, id);
    denied("sell-depot", station, id);
    denied("purchase", undefined, id);
    denied("decline-purchase", undefined, id);
  }
  for (const field of ["pauseState", "pendingCard", "pendingDebt", "pendingAuction",
    "pendingMegaAction", "pendingSpeedDieAction", "pendingTrade", "pendingJailMove",
    "pendingPurchase", "turnPhase", "currentPlayerIndex"]) {
    const old = state[field];
    state[field] = field === "pendingPurchase" ? null : field === "turnPhase" ? "roll" :
      field === "currentPlayerIndex" ? 1 : {};
    assert.equal(canRaisePurchaseFunds(state, buyer.id), false, field);
    denied("mortgage", a);
    denied("sell-depot", station);
    denied("decline-purchase");
    state[field] = old;
  }
  for (const field of ["isBankrupt", "autopilotEnabled", "isAi", "isConnected"]) {
    const old = buyer[field];
    buyer[field] = !old;
    assert.equal(canRaisePurchaseFunds(state, buyer.id), false, field);
    denied("mortgage", a);
    denied("sell-depot", station);
    denied("decline-purchase");
    buyer[field] = old;
  }

  // Full sale path, including lack of replacement buildings and even-selling.
  state.propertyDevelopments = { [a.id]: 6, [b.id]: 5, [c.id]: 5 };
  state.bankInventory.hotels = 0;
  denied("sell-building", a);
  denied("sell-building", b);
  denied("mortgage", b);
  state.bankInventory.hotels = 1;
  const skyscrapers = state.bankInventory.skyscrapers;
  const refund = Math.floor(a.houseCost / 2);
  liquidate("sell-building", a, refund);
  assert.equal(state.propertyDevelopments[a.id], 5);
  assert.equal(state.bankInventory.skyscrapers, skyscrapers + 1);
  assert.equal(state.bankInventory.hotels, 0);
  state.bankInventory.houses = 3;
  denied("sell-building", a);
  state.bankInventory.houses = 12;
  liquidate("sell-building", a, refund);
  assert.equal(state.bankInventory.houses, 8);
  assert.equal(state.bankInventory.hotels, 1);
  denied("sell-building", a);
  for (const space of [b, c]) liquidate("sell-building", space, refund);
  liquidate("sell-building", a, refund);
  assert.equal(state.propertyDevelopments[a.id], 3);
  assert.equal(state.bankInventory.houses, 1);
  denied("mortgage", station);
  const depots = state.bankInventory.depots;
  liquidate("sell-depot", station, Math.floor(station.depotCost / 2));
  assert.equal(state.bankInventory.depots, depots + 1);
  denied("sell-depot", station);
  denied("build-depot", station);
  liquidate("mortgage", station, station.mortgage);
  denied("mortgage", station);
  denied("unmortgage", station);
  denied("trade-propose");
  denied("build", a);
  denied("end-turn");
  await flushRoomSaveStrict();
  rooms.clear();
  assert.equal(await loadRoomsFromDisk({ strict: true }), 1);
  const restored = rooms.get(code);
  assert.deepEqual(restored.gameState.pendingPurchase, state.pendingPurchase);
  assert.equal(restored.gameState.players[0].cash, buyer.cash);
  denied("mortgage", utility);
  assert.equal(reconnectRoomPlayer(restored, "test-buyer", "restored").oldPlayerId, "buyer");
  denied("mortgage", utility);
  liquidate("mortgage", utility, utility.mortgage, "restored");
  const cash = restored.gameState.players[0].cash;
  const purchase = request("purchase", undefined, "restored");
  assert.equal(purchase.ok, true, purchase.reason);
  assert.equal(restored.gameState.players[0].cash, cash - landed.price);
  assert.equal(restored.gameState.propertyOwners[landed.id], "restored");
  assert.equal(restored.gameState.pendingPurchase, null);
  denied("purchase", undefined, "restored");

  // A scheduled automatic bonus resumes only after the initial landing and auction.
  const next = fixture();
  next.pendingSpeedDieAction = { type: "mr-monopoly", playerId: "buyer", resumeAction: "advance-turn", whiteDiceTotal: 5 };
  liquidate("mortgage", a, a.mortgage);
  assert.equal(request("decline-purchase").ok, true);
  assert.equal(next.pendingPurchase, null);
  assert.equal(next.pendingAuction.spaceId, landed.id);
  assert.equal(next.pendingAuction.resumePhase, "speed-die-choice");
  denied("mortgage", utility);
  console.log("PASS isolated purchase decisions, sales, depot, guards, save/reconnect, Buy and Pass to Auction");
} finally {
  syncOptionalActionTimer(io, code, { turnPhase: "finished" });
  rooms.clear();
  await flushRoomSaveStrict();
  await rm(dir, { recursive: true, force: true });
}
