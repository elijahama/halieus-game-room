import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { legalAyoPits, sowAyo } from "../shared/games/ayo/rules.ts";

const opening = Array(12).fill(4);
const frames = [];
const capture = sowAyo(opening, 0, 3, frames);
assert.deepEqual(capture, {pits: [0,5,5,0,6,6,0,1,6,6,6,0], captured:7, last:0});
assert.deepEqual(frames.at(-1).pits, capture.pits);
assert.ok(frames.some(f => f.activePit === 7 && f.kind === "pickup"));
assert.ok(frames.slice(1).every(f => f.activePit !== 3), "skip the vacated house on each relay");
assert.deepEqual(opening, Array(12).fill(4));
assert.equal(sowAyo(opening, 1, 0), null);
assert.equal(sowAyo(opening, 0, 0.5), null);
assert.deepEqual(legalAyoPits([1,0,0,0,0,1,0,0,0,0,0,0], 0), [5]);
assert.deepEqual(legalAyoPits([0,0,0,0,0,0,1,0,0,0,0,1], 1), [11]);
assert.deepEqual(legalAyoPits([1,0,0,0,0,0,0,0,0,0,0,0], 0), [0]);

// A repeated pickup never resolves. A genuinely long finite relay must still finish.
const cycling = [0,1,0,7,0,4,0,1,0,1,0,3];
assert.equal(sowAyo(cycling,0,5),null);
assert.deepEqual(legalAyoPits(cycling,0),[1,3]);
assert.deepEqual(sowAyo([1,0,11,0,1,10,4,6,0,9,1,2],1,9).pits,[11,8,5,4,1,1,0,1,5,0,9,0]);

const root = await mkdtemp(join(tmpdir(), "hgr-ayo-turns-"));
process.env.HALIEUS_DATA_DIR = root;
const { registerAyoHandlers, closeAllAyoRooms } = await import("../server/src/games/ayo/handlers.ts");
const { flushFinalSessionWrites } = await import("../server/src/platform/sessionArchive.ts");
const { registerProgressionIdentity } = await import("../server/src/platform/progression.ts");
const io = new Server();
const clients = [];
const code = "AYO112";
const play = (client, event, data = {}) => client.timeout(5000).emitWithAck("ayo:" + event, {code, ...data});
function nextState(client, check) {
  return new Promise((resolve,reject) => {
    const expired = setTimeout(() => {client.off("ayo:state", update);reject(new Error("Expected Ayo state did not arrive"));}, 5000);
    function update(state) {
      if (!check(state)) return;
      clearTimeout(expired);
      client.off("ayo:state", update);
      resolve(state);
    }
    client.on("ayo:state", update);
  });
}
const command = (state, pit) => ({startedAt:state.startedAt, sequence:state.actionLog.at(-1).sequence, pit});
const expectGood = async result => {
  const reply = await result;
  assert.equal(reply.ok, true, reply.reason);
  return reply;
};
const expectDenied = async result => assert.equal((await result).ok, false);
const countSeeds = state => state.players.reduce((sum,p) => sum + p.captured, 0) + state.pits.reduce((a,b) => a+b,0);
const noSecrets = state => assert.doesNotMatch(JSON.stringify(state), /reconnectToken|progressionIdentity|accountId/);

try {
  io.on("connection", socket => {
    const clear = registerProgressionIdentity(socket.id, () => ({accountId:socket.handshake.auth.testAccount, beta:false}));
    socket.once("disconnect", clear);
    registerAyoHandlers(io, socket);
  });
  io.listen(0);
  await once(io.httpServer, "listening");
  async function seat(testAccount, transport="websocket") {
    const socket = connect("http://127.0.0.1:" + io.httpServer.address().port,
      {auth:{testAccount}, transports:[transport], forceNew:true, reconnection:false, timeout:5000});
    clients.push(socket);
    socket.on("ayo:state", state => socket.board = state);
    await once(socket, "connect");
    return socket;
  }
  let a = await seat("a");
  const b = await seat("b", "polling");
  const spectator = await seat("viewer");
  const sameAccount = await seat("a");
  const alice = await expectGood(play(a,"create",{playerName:"Alice",matchMode:"ranked"}));
  await expectDenied(play(a,"forfeit"));
  await expectDenied(play(a,"add-ai"));
  await expectDenied(play(a,"join",{playerName:"Duplicate"}));
  await expectDenied(play(sameAccount,"join",{playerName:"Duplicate"}));
  await expectDenied(play(a,"spectate"));
  const bob = await expectGood(play(b,"join",{playerName:"Bob"}));
  await expectDenied(play(a,"reconnect",{reconnectToken:bob.reconnectToken}));
  await expectGood(play(spectator,"spectate"));
  await expectDenied(play(b,"start"));
  await expectGood(play(b,"leave"));
  await expectDenied(play(a,"start"));
  await expectGood(play(b,"reconnect",{reconnectToken:bob.reconnectToken}));
  const firstWatch = nextState(spectator,state=>state.phase==="playing");
  await expectGood(play(a,"start"));
  const observed = await firstWatch;
  assert.equal(observed.viewerPlayerId, null);
  noSecrets(observed);
  noSecrets(a.board);
  assert.equal(a.board.currentPlayerId,a.id);
  assert.deepEqual(a.board.pits,opening);
  const original = command(a.board, 0);
  await expectDenied(play(spectator,"sow",original));
  await expectDenied(play(b,"sow",command(a.board,6)));
  for (const pit of [null, false, "0", 0.1, 6, -1, 12]) await expectDenied(play(a,"sow",command(a.board,pit)));
  await expectDenied(play(a,"sow",{pit:0}));
  await expectGood(play(a,"sow",original));
  await expectDenied(play(a,"sow",original));
  const after = once(a,"ayo:state");
  await expectGood(play(b,"sow",command(a.board,6)));
  await after;
  assert.ok(a.board.pits[0] > 0);
  await expectDenied(play(a,"sow",original)); // Same house and player on a later turn.
  const before = a.board;
  const disconnected = nextState(b,state=>!state.players[0].isConnected);
  a.disconnect();
  await disconnected;
  a = await seat("a");
  await expectGood(play(a,"spectate"));
  await expectGood(play(a,"reconnect",{reconnectToken:alice.reconnectToken}));
  assert.deepEqual(a.board.pits,before.pits);
  assert.equal(a.board.currentPlayerId,a.id);
  assert.equal(a.board.spectatorCount,1);
  assert.equal(a.board.isSpectator,false);
  assert.equal(a.board.actionLog[1].playerId,a.id);
  const beforeLeave = command(a.board,0);
  await expectGood(play(a,"leave"));
  await expectDenied(play(a,"sow",beforeLeave));
  await expectDenied(play(a,"forfeit"));
  await expectGood(play(a,"reconnect",{reconnectToken:alice.reconnectToken}));
  await expectGood(play(a,"sow",beforeLeave));
  await expectGood(play(b,"forfeit",{startedAt:a.board.startedAt}));
  await expectDenied(play(b,"forfeit"));

  // Fixed inputs exercise two complete endings, including the final seed sweep.
  for (const [seed, moves, expected] of [[1,26,[24,24]],[2,29,[17,31]]]) {
    await expectGood(play(a,"start"));
    assert.equal(a.board.actionLog.length,1);
    await expectDenied(play(a,"end-game",original));
    await expectDenied(play(b,"forfeit",original));
    await expectDenied(play(a,"sow",original)); // Same sequence in an earlier match.
    let rng = seed;
    for (let move=0;move<moves;move++) {
      const player = move%2 ? b : a;
      assert.equal(a.board.currentPlayerId,player.id);
      const legal = legalAyoPits(a.board.pits,move%2);
      rng = (Math.imul(rng,1664525) + 1013904223) >>> 0;
      const input = command(a.board,legal[rng % legal.length]);
      const update = once(a,"ayo:state");
      await expectGood(play(player,"sow",input));
      await update;
      assert.equal(countSeeds(a.board),48);
    }
    assert.deepEqual(a.board.players.map(p=>p.captured),expected);
    assert.equal(a.board.phase,"finished");
    assert.equal(a.board.currentPlayerId,null);
    assert.equal(a.board.winnerPlayerId,seed === 1 ? null : b.id);
    assert.deepEqual(a.board.pits,Array(12).fill(0));
  }
  await flushFinalSessionWrites();
  const finalDir = join(root,"sessions","finalized");
  const archives = await readdir(finalDir);
  assert.equal(archives.length,3);
  const records = await Promise.all(archives.map(async path => JSON.parse(await readFile(join(finalDir,path),"utf8"))));
  assert.equal(new Set(records.map(r=>r.sessionId)).size,3);
  assert.equal(records.filter(r=>r.status==="forfeit-completed").length,1);
  for (const {state} of records) {
    assert.equal(countSeeds(state),48);
    assert.equal(state.actionLog.filter(e=>e.action==="start").length,1);
    assert.equal(state.actionLog.filter(e=>e.action==="finish").length,1);
    assert.doesNotMatch(JSON.stringify(state),/reconnectToken/);
  }
  // This real normal AI position once preferred a cycle over three legal moves
  // with equal capture values and then stopped scheduling turns.
  const botCode = "BOT112";
  const botPlay = (event,data={}) => expectGood(play(a,event,{code:botCode,...data}));
  await botPlay("create",{playerName:"Alice"});
  await botPlay("add-ai",{difficulty:"normal"});
  await botPlay("start");
  for (const pit of [2,3,5,5,3,1,0,1,5,1]) {
    const reply = nextState(a,s=>s.code===botCode && s.currentPlayerId===a.id);
    await botPlay("sow",command(a.board,pit));
    await reply;
    assert.equal(countSeeds(a.board),48);
  }
  assert.equal(a.board.actionLog.filter(e=>e.action==="sow").at(-1).pit,7);
  await botPlay("end-game",{startedAt:a.board.startedAt});
  console.log("PASS Ayo cyclic and long relays, AI recovery, capture, feeding, replay and seat guards, actual polling/WebSocket recovery, 48-seed draw and win, three separate archives");
} finally {
  closeAllAyoRooms();
  for (const socket of clients) socket.disconnect();
  await io.close();
  await flushFinalSessionWrites();
  // A lobby working record can still have a pending 250 ms debounce.
  await new Promise(resolve=>setTimeout(resolve,350));
  await rm(root,{recursive:true,force:true,maxRetries:3});
}
