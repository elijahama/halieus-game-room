import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const dir = await mkdtemp(join(tmpdir(), "hgr-replay-window-"));
process.env.HALIEUS_DATA_DIR = dir;
process.env.ROOM_SAVE_PATH = join(dir, "rooms.json");
const { createInitialGameState } = await import("../shared/games/mega-board/game-state.ts");
const { captureMegaReplayFrame } = await import("../server/src/games/mega-board/utils/replay.ts");
const { createMegaBoardGameReplayArchive } = await import("../server/src/games/mega-board/utils/mega-game-replay.ts");
const { serializeHgrReplay } = await import("../shared/platform/game-replay.ts");
const { createSaveSlot, restoreSaveSlot } = await import("../server/src/games/mega-board/utils/saved-games.ts");
const { rooms } = await import("../server/src/games/mega-board/state/rooms.ts");
const { flushRoomSaveStrict, loadRoomsFromDisk } = await import("../server/src/games/mega-board/utils/persistence.ts");
const { reconnectRoomPlayer } = await import("../server/src/games/mega-board/utils/reconnection.ts");
const { archiveCompletedMegaGame } = await import("../server/src/games/mega-board/utils/mega-history.ts");
const { gameHistory } = await import("../server/src/platform/game-history.ts");
const code = "RETAIN";
const players = ["Ada","Lena"].map((name, index) => ({
  id:"socket-"+index, name, isHost: !index, isConnected: !index,
  reconnectToken:"private-token-"+index, replayAccountId:"account-"+index, isAi:false, hasLeft:false,
}));
const state = createInitialGameState(code, players);
state.phase = "playing";
state.turnPhase = "roll";
state.players[0].properties = [1,5];
state.players[0].inJail = true;
state.railroadDepots[5] = true;
state.propertyOwners[1] = players[0].id;
state.propertyDevelopments[1] = 2;
const room = {code, started:true, hostId:players[0].id, players, gameState:state, ranked:false, createdAt:Date.now()};
rooms.set(code, room);
function step(current, index) {
  current.turnNumber = index;
  current.players[0].cash = 1000 + index;
  current.activityLog.push({id:"intern-"+index, turnNumber:index, at:current.gameStartedAt+index,
    kind:"turn", playerId:current.players[0].id, message:"Turn "+index});
  captureMegaReplayFrame(current, current.gameStartedAt+index);
}
function finish(current){
  current.phase = "finished";
  current.turnPhase = "finished";
  current.winnerId = current.players[0].id;
  captureMegaReplayFrame(current);
}
async function reload(){
  rooms.clear();
  assert.equal(await loadRoomsFromDisk({strict:true}), 1);
  const savedRoom = rooms.get(code);
  assert.ok(!("replayPrefix" in savedRoom));
  assert.ok(!JSON.stringify(savedRoom.gameState).includes("replayPrefix"));
  return savedRoom;
}
try {
  for (let i=1;i<=320;i++) step(state, i);
  assert.equal(state.replayFrames.length,240);
  assert.equal(state.replayFrames[0].sequence,81);
  await createSaveSlot(room,"slot-1");
  // Resume an earlier branch. The discarded turn must not leak into the replay.
  step(state,321);
  state.replayFrames.at(-1).label="Discarded step";
  await restoreSaveSlot(room,"slot-1");
  await flushRoomSaveStrict();
  const snapshot = JSON.parse(await readFile(process.env.ROOM_SAVE_PATH,"utf8"));
  const prefix = snapshot.rooms[0].replayPrefix;
  assert.equal(prefix.entries.length,80);
  const first = inflateSync(Buffer.from(prefix.entries[0],"base64")).toString();
  assert.doesNotMatch(first,/socket-|private-token-|account-|chanceDeck/);
  const resumed = await reload();
  assert.equal(typeof reconnectRoomPlayer(resumed,"private-token-0","new-connection",undefined,true),"object");
  finish(resumed.gameState);
  const id = await archiveCompletedMegaGame(resumed);
  const replay = await gameHistory.get("account-0",id);
  assert.equal(replay.track.frames.length,321);
  assert.equal(replay.track.truncated,false);
  assert.equal(replay.track.frames[0].players[0].cash,1001);
  assert.equal(replay.track.frames[0].propertyOwners[1],"seat-1");
  assert.equal(replay.track.frames[0].lastActivityId,"event-1");
  assert.equal(replay.track.frames[0].depots[5],true);
  assert.equal(replay.track.frames[0].players[0].inJail,true);
  assert.equal(replay.track.frames.at(-1).winnerId,"seat-1");
  assert.ok(replay.track.frames.every((frame,i)=>frame.sequence===i+1));
  assert.equal(await gameHistory.get("other",id),null);
  const injected = replay.track.frames[0];
  injected.mortgages[2]={private:"secret-data"};
  injected.developments[7]="secret-data";
  injected.propertyOwners[4]="secret-data";
  injected.propertyOwners["secret-data"]="seat-1";
  injected.players[0].owned.push("secret-data");
  assert.doesNotMatch(serializeHgrReplay(replay),/socket-|new-connection|intern-|Discarded step|secret-data|account-|private-token/);

  // Incomplete legacy saves, a reused code and damaged compressed data should
  // degrade to the recent replay without stopping a playable room restoration.
  for(const substitute of [undefined, {...prefix,startedAt:0},
      {...prefix,entries:["broken",...prefix.entries.slice(1)]}]) {
    snapshot.rooms[0].replayPrefix=substitute;
    await writeFile(process.env.ROOM_SAVE_PATH,JSON.stringify(snapshot));
    const legacy = await reload();
    finish(legacy.gameState);
    const track=createMegaBoardGameReplayArchive(legacy.gameState).track;
    assert.equal(track.truncated,true);
    assert.equal(track.frames[0].sequence, substitute?.entries[0] === "broken" ? 82 : 81);
  }
  const long = createInitialGameState(code,players);
  long.phase="playing";
  long.turnPhase="roll";
  for(let i=1;i<=1500;i++) step(long,i);
  finish(long);
  const track = createMegaBoardGameReplayArchive(long).track;
  assert.equal(track.truncated,true);
  assert.ok(track.frames.length<=1264 && track.frames.length>240);
  assert.equal(track.frames.at(-1).sequence,1501);
  assert.ok(track.frames.every((f,i)=>f.sequence===track.frames[0].sequence+i));
  console.log("PASS Mega Board replay: 321 saved/recovered checkpoints, 240 live, private seat remap, legacy/corrupt fallback and bounded 1501-checkpoint game ("+track.frames.length+" retained)");
} finally {
  rooms.clear();
  await rm(dir,{recursive:true,force:true});
}
