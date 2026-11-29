import assert from "node:assert/strict";
import {mkdtemp,rm,readdir,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const root=await mkdtemp(join(tmpdir(),"hgr-ttt-archive-"));
process.env.HALIEUS_DATA_DIR=root;
const {TicTacToeCouchRoom}=await import("../server/src/games/tic-tac-toe/couchRoom.ts");
const {finalizeSession,flushFinalSessionWrites}=await import("../server/src/platform/sessionArchive.ts");
const {createGameHistory}=await import("../server/src/platform/game-history.ts");
const {buildTicTacToeCouchReplay,recordTicTacToeCouchReplay}=await import("../server/src/games/tic-tac-toe/couchReplay.ts");
const {serializeHgrReplay,reconstructTicTacToeReplay}=await import("../shared/platform/game-replay.ts");
const host={accountId:"private-host-account",socketId:"private-host-socket"},guest={accountId:"private-guest-account",socketId:"private-guest-socket"};
const room=new TicTacToeCouchRoom(host,{game:"tic-tac-toe",boardSize:3,hostAccountId:host.accountId,guestAccountId:guest.accountId},{host:"Host",guest:"Guest"});
const token=room.hostRecoveryToken(host),history=createGameHistory(join(root,"test-replays"));
try{
 let s=room.start(host,0),first;
 for(let game=0;game<2;game++){
  for(const index of [0,3,1,4,2])s=room.move(host,index,s.actionSequence);
  const p=room.archivePayload();
  assert.equal(p.phase,"finished");assert.equal(p.actionLog.length,5);
  assert.equal(p.winnerPlayerId,p.players[game].id);
  assert.equal(p.players[0].progressionIdentity.accountId,host.accountId);
  assert.equal(JSON.stringify(p).includes(token),false);
  assert.equal(JSON.stringify(p).includes(host.socketId),false);
  const replay=buildTicTacToeCouchReplay(p),json=serializeHgrReplay(replay);
  assert.equal(replay.track.kind,"tic-tac-toe-board");
  const boards=reconstructTicTacToeReplay(replay.track);assert.equal(boards.length,6);assert.deepEqual(boards.at(-1).board,p.state.board);
  const corrupt=structuredClone(replay);corrupt.track.frames[1].index=corrupt.track.frames[0].index;
  assert.throws(()=>serializeHgrReplay(corrupt),/occupied/);
  const extra=structuredClone(replay);extra.track.frames[0].secret=token;assert.equal(serializeHgrReplay(extra).includes(token),false);
  assert.equal(replay.events.length,5);assert.match(replay.events[0].description,/row 1, column 1/);
  for(const secret of [host.accountId,guest.accountId,token,host.socketId,p.players[0].id])assert.equal(json.includes(secret),false);
  const id=await recordTicTacToeCouchReplay(p,history);
  assert.equal(await recordTicTacToeCouchReplay(p,history),id);
  assert.ok(await history.get(host.accountId,id));assert.ok(await history.get(guest.accountId,id));assert.equal(await history.get("outsider",id),null);
  await finalizeSession("tic-tac-toe",p.code,p.createdAt,"completed",p,{playStyle:"couch-coop",matchMode:"casual"});
  if(game===0){first=p;s=room.start(host,s.actionSequence);}else assert.ok(p.startedAt>first.startedAt);
 }
 assert.equal((await history.list(host.accountId)).matches.length,2);
 const finished=room.archivePayload();room.withdraw(guest);assert.equal(room.archivePayload().winnerPlayerId,finished.winnerPlayerId);
 const other=new TicTacToeCouchRoom(host,{game:"tic-tac-toe",boardSize:3,hostAccountId:host.accountId,guestAccountId:guest.accountId},{host:"Host",guest:"Guest"});
 other.start(host,0);other.closeByOwner();assert.equal(other.reserves(guest.accountId),false);
 assert.throws(()=>buildTicTacToeCouchReplay(other.archivePayload()),/completed/);
 await flushFinalSessionWrites();
 const dir=join(root,"sessions","finalized");
 const files=(await readdir(dir)).filter(f=>f.startsWith("tic-tac-toe-")&&f.endsWith(".json"));
 assert.equal(files.length,2);
 for(const file of files){const record=JSON.parse(await readFile(join(dir,file),"utf8"));assert.equal(record.state.playStyle,"couch-coop");assert.equal(record.state.actionLog.length,5);}
 console.log("PASS Tic-Tac-Toe durable distinct rematches, verified ownership, private timeline and owner closure");
}finally{await flushFinalSessionWrites();await rm(root,{recursive:true,force:true});}
