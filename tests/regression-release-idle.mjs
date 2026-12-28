import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const run=input=>spawnSync(process.execPath,["scripts/assert-release-idle.mjs"],{input:JSON.stringify(input),encoding:"utf8"});
assert.equal(run({status:"online",activeRooms:0,activePokerRooms:0}).status,0);
for(const state of [{status:"online",activeRooms:1},{status:"online",activeRooms:0,activePokerRooms:1},{status:"online"},{status:"online",activeRooms:"0"},{status:"offline",activeRooms:0},{status:"online",activeRooms:0,activeNewGameRooms:3}])assert.notEqual(run(state).status,0);
const counts = { status:"online", roomCountSchema:1, activeRooms:0, activePokerRooms:0,
  activeBlackjackRooms:0, activeWhotRooms:0, activeClassicRooms:0, activeLudoRooms:0,
  activeConnectFourRooms:0, activeHiddenDictatorRooms:0, activeWordArenaRooms:0,
  activeAyoRooms:0, activeSparRooms:0, activeWordBoardRooms:0, activeTicTacToeCouchRooms:0 };
assert.equal(run(counts).status,0);
for (const key of Object.keys(counts).filter(key=>key.startsWith("active"))) {
  const occupied=run({...counts,[key]:1});
  assert.equal(occupied.status,1);
  assert.match(occupied.stderr,/Registered rooms/);
  const missing=run({...counts,[key]:undefined});
  assert.equal(missing.status,1);
  assert.match(missing.stderr,/cannot be verified/);
}
for (const invalid of [-1,0.5,"0",null,false,Number.MAX_SAFE_INTEGER+1]) {
  assert.match(run({...counts,activePokerRooms:invalid}).stderr,/cannot be verified/);
}
const unknown=run({...counts,activePrivateIdentifierRooms:2,roomCode:"SECRET"});
assert.match(unknown.stderr,/Other game \(2\)/);
assert.doesNotMatch(unknown.stderr,/PrivateIdentifier|SECRET/);
for (const gate of ["maintenance announcement","service activation"]) {
  const result=spawnSync(process.execPath,["scripts/assert-release-idle.mjs",gate],{
    input:JSON.stringify({...counts,activeRooms:1,activeSparRooms:2}),encoding:"utf8"});
  assert.equal(result.status,1);
  assert.ok(result.stderr.startsWith("[STOPPED] Oracle room check failed before "+gate+"."));
  assert.match(result.stderr,/Mega Board \(1\), Spar \(2\)/);
}
const source=readFileSync("tests/dev-tools/Oracle Quick Deploy/quick-install.sh","utf8");
assert.ok(source.indexOf('assert-release-idle.mjs')<source.indexOf('MAINTENANCE_JSON='));
assert.ok(source.lastIndexOf('assert-release-idle.mjs')<source.indexOf('systemctl stop halieus-game-room'));
assert.equal(source.split('assert-release-idle.mjs').length-1,1,"Both gates must reuse the same checked health parser");
assert.match(source,/verify_live_rooms_idle "maintenance announcement"/,"Do not notify players without valid local health");
assert.match(source,/if ! verify_live_rooms_idle "service activation"/,"Recheck immediately before activation");
assert.match(source,/\[STOPPED\] Oracle \/health is unreachable/,"Curl failure must produce an actionable operation error");
const runRaw=input=>spawnSync(process.execPath,["scripts/assert-release-idle.mjs"],{input,encoding:"utf8"});
for(const invalid of ["", "{", "null", "[]", "not-json"]){
  const result=runRaw(invalid);
  assert.notEqual(result.status,0,"Empty/invalid health is not proof of an idle site");
  assert.match(result.stderr,/room occupancy cannot be verified/,"Use a safe clear error, never raw SyntaxError");
  assert.doesNotMatch(result.stderr,/SyntaxError|JSON\.parse/);
}
console.log("PASS deployment refuses active/malformed/unavailable room state before maintenance and activation");
