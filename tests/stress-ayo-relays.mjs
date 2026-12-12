// Additional deterministic coverage for the relay work bound. Run with node --import tsx.
import assert from "node:assert/strict";
import { hasSeeds, legalAyoPits, sowAyo } from "../shared/games/ayo/rules.ts";

let moves = 0, longest = 0;
for (let seed = 1; seed <= 10_000; seed++) {
  let pits = Array(12).fill(4), random = seed, captured = 0;
  for (let turn = 0; ; turn++) {
    assert.ok(turn < 1000, "Non-terminating Ayo match for seed " + seed);
    const seat = turn % 2;
    const legal = legalAyoPits(pits, seat);
    if (!legal.length) {
      assert.equal(hasSeeds(pits, seat), false, "No finite move from a nonempty row for seed " + seed);
      break;
    }
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const frames = [];
    const move = sowAyo(pits, seat, legal[random % legal.length], frames);
    assert.ok(move, "Unresolvable legal move for seed " + seed);
    longest = Math.max(longest, frames.length);
    pits = move.pits;
    captured += move.captured;
    assert.equal(pits.reduce((sum, n) => sum + n, captured), 48, "Lost seeds in match " + seed);
    moves++;
  }
}
console.log("PASS 10,000 deterministic Ayo games", {moves, longestRelayFrames:longest});
