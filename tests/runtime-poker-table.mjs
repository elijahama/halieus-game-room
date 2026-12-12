import assert from "node:assert/strict";
import { pokerMatchViews, pokerTable } from "./fixtures/poker-table.mjs";
import { buildPokerGameReport } from "../client/src/games/poker/utils/gameReport.ts";

const views = pokerMatchViews();
assert.equal(views.preflop.legalActions.callAmount, 50);
assert.equal(views.waiting.legalActions, null);
assert.equal(views.facingRaise.legalActions.callAmount, 600);
assert.equal(views.turn.legalActions.canCheck, true);
assert.equal(views.spectator.legalActions, null);
assert.ok(views.spectator.players.every(p => p.holeCards === null));
assert.equal(views.turn.players.filter(p => p.holeCards).length, 1);
assert.ok(!("deck" in views.turn.hand));
const report = buildPokerGameReport(views.turn);
assert.doesNotMatch(report, /visible cards|EIGHT/);
assert.equal(report.match(/[♠♥♦♣]/g)?.length, 4, "Only community cards can appear during this turn");

const { call, send, tokens, view, act, close } = pokerTable("THREE", 3);
try {
  assert.equal(call("p1", "join", { playerName: "Duplicate" }).ok, false);
  assert.equal(call("p1", "spectate").ok, false);
  assert.equal(call("p1", "reconnect", { reconnectToken: tokens.get("p0") }).ok, false);
  send("p0", "start");
  assert.equal(call("p0", "start").ok, false);
  assert.equal(call("watch", "action", { action: "fold" }).ok, false);
  assert.equal(call("p1", "action", { action: "call" }).ok, false);
  assert.equal(call("p0", "action", { action: "raise", amount: 99 }).ok, false);
  assert.equal(call("p0", "action", { action: "raise", amount: 5001 }).ok, false);
  assert.equal(view().hand.pot, 75);
  send("p0", "leave", { preserveSeat: true });
  assert.equal(call("p0", "set-autopilot", { mode: "full" }).ok, false);
  assert.equal(call("p0", "action", { action: "call" }).ok, false);
  send("return", "reconnect", { reconnectToken: tokens.get("p0") });
  assert.equal(view().hand.currentTurnPlayerId, "return");
  assert.equal(view("return").players.find(p => p.id === "return").holeCards.length, 2);
  act("fold");
  act("fold");
  assert.equal(view().hand.winners[0].handName, "Uncontested");
  assert.deepEqual(view().hand.winners[0].cards, []);
  assert.ok(view().players.every(p => p.holeCards === null));
  assert.equal(view("p2").players.filter(p => p.holeCards).length, 1);

  send("p1", "next-hand");
  act("fold");
  act("call");
  act("check");
  for (let i = 0; i < 6; i++) act("check");
  assert.equal(view().hand.phase, "showdown");
  assert.equal(view().players.filter(p => p.holeCards).length, 2);
  assert.ok(view().players.every(p => p.folded ? p.holeCards === null : p.holeCards.length === 2));
  assert.ok(view().hand.winners[0].cards.length === 5);
  for (const token of tokens.values()) assert.equal(JSON.stringify(view()).includes(token), false);

  send("p1", "next-hand");
  send("p1", "end-table");
  assert.ok(view().players.every(p => p.holeCards === null), "Early closure is not a showdown");
  console.log("PASS Poker table authority, recovery, side pot, showdown privacy and report");
} finally {
  close();
}
