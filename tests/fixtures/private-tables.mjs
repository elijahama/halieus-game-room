import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const data = mkdtempSync(join(tmpdir(), "hgr-private-tables-"));
process.env.HALIEUS_DATA_DIR = data;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(data, "accounts");
process.on("exit", () => rmSync(data, { recursive: true, force: true, maxRetries: 3 }));
const blackjack = await import("../../server/src/games/blackjack/handlers.ts");
const dictator = await import("../../server/src/games/hidden-dictator/handlers.ts");

// Drive the real handlers, retaining separate snapshots for each Socket.IO recipient.
export function table(t, game, code, count, options = {}) {
  const handlers = new Map(), states = new Map(), tokens = new Map();
  const io = {
    emit() {},
    to(id) {
      return { emit(event, state) { if (event === game + ":state") states.set(id, structuredClone(state)); } };
    },
  };
  const bj = game === "blackjack";
  const register = bj ? blackjack.registerBlackjackHandlers : dictator.registerHiddenDictatorHandlers;
  t.after(bj ? blackjack.closeAllBlackjackRooms : dictator.closeAllHiddenDictatorRooms);
  const players = Array.from({ length: count }, (_, index) => "p" + index);
  for (const id of [...players, "watch", "back"]) {
    register(io, { id, join() {}, on(event, fn) { handlers.set(id + ":" + event, fn); } });
  }
  const send = (id, event, payload = {}, ok = true) => {
    let response;
    handlers.get(id + ":" + game + ":" + event)({ code, ...payload }, value => { response = value; });
    assert.equal(response?.ok, ok, [game, id, event, response?.reason].join(" "));
    return response;
  };
  const reject = (id, event, payload) => send(id, event, payload, false);
  for (const id of players) tokens.set(id, send(id, id === "p0" ? "create" : "join", { ...options, playerName: id }).reconnectToken);
  send("watch", "spectate");
  return { players, tokens, send, reject, view: (id = "watch") => states.get(id) };
}
