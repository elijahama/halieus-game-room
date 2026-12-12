// Real Poker handlers and engine with an in-process Socket.IO transport. Never read a user's archive.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const data = mkdtempSync(join(tmpdir(), "hgr-poker-table-"));
process.env.HALIEUS_DATA_DIR = data;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(data, "accounts");
// Session archive writes are debounced, so remove the scratch directory after those timers drain.
process.on("exit", () => rmSync(data, { recursive: true, force: true, maxRetries: 3 }));
const { registerPokerHandlers, closeAllPokerRooms } = await import("../../server/src/games/poker/handlers.ts");

export function pokerTable(code, count) {
  const handlers = new Map();
  const states = new Map();
  const tokens = new Map();
  const io = {
    emit() {},
    to(id) {
      return { emit(event, value) { if (event === "poker:state") states.set(id, structuredClone(value)); } };
    },
  };
  const call = (id, event, payload = {}) => {
    let result;
    handlers.get(id + ":" + event)({ code, ...payload }, response => { result = response; });
    assert.ok(result, "Missing ack for " + event);
    return result;
  };
  const send = (id, event, payload) => {
    const result = call(id, event, payload);
    assert.equal(result.ok, true, id + " " + event + " " + result.reason);
    return result;
  };
  for (const id of ["watch", "return", ...Array.from({ length: count }, (_, i) => "p" + i)]) {
    registerPokerHandlers(io, { id, join() {}, leave() {}, on(event, fn) { handlers.set(id + ":" + event.slice(6), fn); } });
  }
  for (let i = 0; i < count; i++) {
    const id = "p" + i;
    const playerName = i === 2 ? "Alexandria Longname" : "Player " + (i + 1);
    const response = send(id, i ? "join" : "create", { playerName, startingChips: 5000, smallBlind: 25, bigBlind: 50 });
    tokens.set(id, response.reconnectToken);
  }
  send("watch", "spectate", { playerName: "Observer" });
  const view = (id = "watch") => states.get(id);
  const act = (action, amount) => send(view().hand.currentTurnPlayerId, "action", { action, amount });
  return { call, send, view, act, tokens, close: closeAllPokerRooms };
}

export function pokerMatchViews() {
  const { send, act, view, close } = pokerTable("EIGHT", 8);
  try {
    send("p0", "start");
    const preflop = view("p3");
    const waiting = view("p4");
    act("raise", 600);
    const facingRaise = view("p4");
    act("call");
    act("fold");
    act("raise", 1200);
    for (let i = 0; i < 6; i++) act("fold");
    assert.equal(view().hand.phase, "showdown");
    // Two short stacks now have 4400 each. The second deal builds an actual side pot.
    send("p0", "next-hand");
    act("all-in");
    for (let i = 0; i < 7; i++) act("call");
    assert.equal(view().hand.phase, "flop");
    act("raise", 50);
    for (let i = 0; i < 5; i++) act("call");
    assert.equal(view().hand.phase, "turn");
    assert.equal(view().hand.pot, 35500);
    return { preflop, waiting, facingRaise, turn: view("p2"), spectator: view() };
  } finally {
    close();
  }
}
