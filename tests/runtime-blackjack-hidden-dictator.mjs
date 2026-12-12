import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const data = mkdtempSync(join(tmpdir(), "hgr-private-tables-"));
process.env.HALIEUS_DATA_DIR = data;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(data, "accounts");
process.on("exit", () => rmSync(data, { recursive: true, force: true, maxRetries: 3 }));
const blackjack = await import("../server/src/games/blackjack/handlers.ts");
const dictator = await import("../server/src/games/hidden-dictator/handlers.ts");

// Drive the real handlers, retaining separate snapshots for each Socket.IO recipient.
function table(t, game, code, count, options = {}) {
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

for (const game of ["blackjack", "hidden-dictator"]) {
  test(game + " keeps players, observers and recovered seats distinct", t => {
    const { send, reject, tokens, view } = table(t, game, "SEATS", 2);
    reject("p0", "join", { playerName: "Another player" });
    reject("p0", "spectate");
    reject("p0", "reconnect", { reconnectToken: tokens.get("p1") });
    send("back", "spectate");
    send("p1", "leave");
    send("back", "reconnect", { reconnectToken: tokens.get("p1") });
    assert.equal(view("back").viewerPlayerId, "back");
    assert.equal(view("back").isSpectator, false);
    assert.equal(view().spectatorCount, 1);
    assert.equal(view().players.length, 2);
  });
}

test("Blackjack protects hands, wagers and settled results", t => {
  // Leave the six-deck shoe in rank order. The hands are K/10, Q/9, dealer J/8.
  t.mock.method(Math, "random", () => 0.999999);
  const { send, reject, tokens, view } = table(t, "blackjack", "HANDS", 2, { startingChips: 500, minimumBet: 250 });
  send("p0", "start");
  assert.deepEqual(view("p0").players[0].hand.map(c => c.rank), ["K", "10"]);
  assert.deepEqual(view("p1").players[0].hand, []);
  assert.ok(view().players.every(p => p.cardCount === 2 && p.hand.length === 0));
  assert.equal(view().dealerHand.length, 1);
  assert.equal(view().dealerHoleHidden, true);
  assert.deepEqual(view().legalActions, []);
  reject("watch", "action", { action: "hit" });
  reject("p1", "action", { action: "stand" });
  reject("p0", "start");
  assert.equal(view().roundNumber, 1);
  send("p0", "leave");
  reject("p0", "action", { action: "stand" });
  send("back", "reconnect", { reconnectToken: tokens.get("p0") });
  send("back", "action", { action: "stand" });
  send("p1", "action", { action: "double" });
  assert.deepEqual(view().players.map(p => p.chips), [750, 0]);
  assert.equal(view().dealerHand.length, 2);
  assert.equal(view().dealerHoleHidden, false);
  assert.equal(view().phase, "finished");
  reject("back", "next-round");
  reject("back", "start");
});

test("Blackjack validates deal and payout options against the shared rules", t => {
  const { view } = table(t, "blackjack", "RULES", 2, {
    rules: { deckCount: 0, blackjackPayout: 42, doubleAnyTwo: false, dealerHitsSoft17: "no", other: "ignored" },
  });
  assert.deepEqual(view().rules, {
    deckCount: 6, blackjackPayout: 1.5, doubleAnyTwo: false, dealerHitsSoft17: false, dealerPeeksForBlackjack: true,
  });
});

test("Hidden Dictator keeps votes and policies private and rejects invalid decisions", t => {
  const { send, reject, view, players, tokens } = table(t, "hidden-dictator", "VOTING", 5);
  send("p0", "start");
  reject("p0", "start");
  assert.equal(view().viewerRole, null);
  assert.deepEqual(view().knownAuthoritarianPlayerIds, []);
  assert.ok(view().players.every(p => !("role" in p || "vote" in p || "reconnectToken" in p)));
  send("p0", "nominate", { playerId: "p1" });
  reject("watch", "vote", { vote: "reject" });
  reject("p0", "vote", { vote: "invalid" });
  send("p0", "vote", { vote: "approve" });
  reject("p0", "vote", { vote: "reject" });
  assert.equal(view("p0").viewerVote, "approve");
  assert.equal(view("p1").viewerVote, null);
  assert.equal(view().revealedVotes, null);
  for (const id of players.slice(1)) send(id, "vote", { vote: "approve" });
  assert.equal(view().revealedVotes.length, 5);
  assert.deepEqual(view().viewerPolicyHand, []);
  assert.deepEqual(view("p1").viewerPolicyHand, []);
  const hand = view("p0").viewerPolicyHand;
  assert.equal(hand.length, 3);
  send("p0", "leave");
  reject("p0", "speaker-discard", { index: 0 });
  send("back", "reconnect", { reconnectToken: tokens.get("p0") });
  assert.deepEqual(view("back").viewerPolicyHand, hand);
  reject("p1", "speaker-discard", { index: 0 });
  for (const index of [0.5, -1, 3, null]) reject("back", "speaker-discard", { index });
  send("back", "speaker-discard", { index: 0 });
  assert.deepEqual(view("p1").viewerPolicyHand, hand.slice(1));
  assert.deepEqual(view("back").viewerPolicyHand, []);
  assert.deepEqual(view().viewerPolicyHand, []);
  reject("p1", "deputy-enact", { index: 2 });
  send("p1", "deputy-enact", { index: 1 });
  assert.equal(view().civicPolicies + view().controlPolicies, 1);
  assert.equal(view().roundNumber, 2);
});

test("A rejected government cannot restart a host-ended Hidden Dictator room", async t => {
  const { send, view, players } = table(t, "hidden-dictator", "VETO", 5);
  send("p0", "start");
  send("p0", "nominate", { playerId: "p1" });
  for (const id of players) send(id, "vote", { vote: "reject" });
  send("p0", "end-game");
  assert.equal(view().phase, "finished");
  await wait(750);
  assert.equal(view().phase, "finished");
  assert.equal(view().roundNumber, 1);
});

test("Blackjack hits do not broadcast another player's running total", t => {
  // Move a two into the first draw, leaving the next six cards in order.
  let first = true;
  t.mock.method(Math, "random", () => {
    if (!first) return 0.999999;
    first = false;
    return 1.1 / 312;
  });
  const { send, view } = table(t, "blackjack", "TOTAL", 2);
  send("p0", "start");
  send("p0", "action", { action: "hit" });
  assert.deepEqual(view("p0").players[0].hand.map(c => c.rank), ["2", "10", "7"]);
  assert.doesNotMatch(view("p1").status, /19/);
  assert.doesNotMatch(view().status, /19/);
});

test("Hidden Dictator exposes rejected votes only after everyone votes and advances after recovery", async t => {
  const { send, view, players, tokens } = table(t, "hidden-dictator", "REJECT", 5);
  send("p0", "start");
  send("p0", "nominate", { playerId: "p1" });
  for (const id of players) {
    assert.equal(view().revealedVotes, null);
    send(id, "vote", { vote: "reject" });
  }
  assert.equal(view().revealedVotes.length, 5);
  send("p1", "leave");
  send("back", "reconnect", { reconnectToken: tokens.get("p1") });
  await wait(750);
  assert.equal(view().phase, "nomination");
  assert.equal(view().speakerPlayerId, "back");
  assert.equal(view().roundNumber, 2);
  assert.equal(view().revealedVotes, null);
});

test("Hidden Dictator election after three Control policies ends the game once", t => {
  t.mock.method(Math, "random", () => 0.999999);
  const { send, view, players, reject } = table(t, "hidden-dictator", "ELECT", 5);
  send("p0", "start");
  assert.equal(view("p0").viewerRole, "dictator");
  for (let round = 1; round <= 7; round++) {
    const speaker = view().speakerPlayerId;
    const deputy = round === 7 ? "p0" : speaker === "p1" ? "p2" : "p1";
    send(speaker, "nominate", { playerId: deputy });
    for (const id of players) send(id, "vote", { vote: "approve" });
    if (round === 7) break;
    send(speaker, "speaker-discard", { index: 0 });
    send(deputy, "deputy-enact", { index: 0 });
  }
  assert.equal(view().controlPolicies, 3);
  assert.equal(view().winner, "authoritarians");
  assert.equal(view().phase, "finished");
  assert.deepEqual(view().players.map(p => p.result), ["Winner", "Winner", "Defeated", "Defeated", "Defeated"]);
  reject("p0", "start");
  reject("p0", "end-game");
});
