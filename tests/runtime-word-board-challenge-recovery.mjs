import "./fixtures/temporary-game-store.mjs";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { registerWordBoardHandlers } from "../server/src/games/word-board/handlers.ts";
import { flushFinalSessionWrites } from "../server/src/platform/sessionArchive.ts";

const http = createServer();
const io = new Server(http);
io.on("connection", socket => registerWordBoardHandlers(io, socket));
await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
const clients = [], code = "WCUP01";
const data = join(process.env.HALIEUS_DATA_DIR,"sessions");
const words = new Set((await readFile(new URL("../server/data/word-board/scowl-en-us.dic",import.meta.url),"utf8"))
  .split(/\r?\n/).map(s=>s.trim().split("/")[0].replace(/[^a-z]/gi,"").toUpperCase()));
function client(){
  const socket=connect("http://127.0.0.1:"+http.address().port,{transports:["websocket"],forceNew:true,reconnection:false});
  clients.push(socket);
  socket.on("word-board:state",state=>{socket.state=state;});
  return socket;
}
async function action(socket,verb,payload={},ok=true){
  const r=await socket.timeout(4000).emitWithAck("word-board:"+verb,{code,...payload});
  assert.equal(r.ok,ok,verb+": "+(r.reason??"unexpected result"));
  return r;
}
async function eventually(read){
  for(let i=0;i<100;i++){
    const result=await read();
    if(result)return result;
    await wait(35);
  }
  assert.fail("Timed out waiting for "+String(read));
}
try {
  const a=client(), b=client(), spectator=client();
  const host=await action(a,"create",{playerName:"North",dictionaryMode:"challenge"});
  const guest=await action(b,"join",{playerName:"South"});
  await action(spectator,"spectate",{playerName:"Gallery"});
  await action(a,"start");
  await eventually(()=>b.state?.phase==="playing" && spectator.state?.phase==="playing");
  const oldA=a.state.rack, oldB=b.state.rack, bag=a.state.bagCount;
  assert.equal(oldA.length,7);
  assert.equal(oldB.length,7);
  assert.deepEqual(spectator.state.rack,[]);
  // Use the live deal. Pick a non-word from this rack against the shipped dictionary.
  const line=[...oldA].sort((a,b)=>a.letter.localeCompare(b.letter));
  const letters=tile=>tile.blank?"Z":tile.letter;
  for(let n=0;n<7 && words.has(line.map(letters).join(""));n++) line.push(line.shift());
  assert.ok(!words.has(line.map(letters).join("")));
  const placements=line.map((tile,i)=>({tileId:tile.id,letter:letters(tile),row:7,col:i+4}));
  await action(a,"play",{placements:placements.map(t=>({...t,row:4}))},false);
  await action(b,"play",{placements},false);
  await action(a,"play",{placements});
  await eventually(()=>b.state.currentPlayerId===b.id);
  assert.ok(a.state.players[0].score>0);
  const working=join(data,"working");
  await eventually(async()=>{
    const paths=await readdir(working).catch(()=>[]);
    for(const name of paths.filter(p=>p.endsWith(".json"))){
      const r=JSON.parse(await readFile(join(working,name),"utf8"));
      if(r.roomCode===code && r.state?.challenge && r.state.phase==="playing")return true;
    }
  });
  const a2=client(), b2=client();
  a.disconnect(); b.disconnect();
  await action(a2,"reconnect",{reconnectToken:host.reconnectToken});
  await action(b2,"reconnect",{reconnectToken:guest.reconnectToken});
  await action(a2,"challenge",{},false);
  await action(b2,"challenge");
  await eventually(()=>a2.state?.status.startsWith("Challenge successful"));
  assert.deepEqual(a2.state.rack,oldA,"Mover must recover the original seven tiles");
  assert.deepEqual(b2.state.rack,oldB,"Challenger must retain their own rack");
  assert.equal(a2.state.bagCount,bag);
  assert.equal(a2.state.currentPlayerId,b2.id);
  assert.ok(a2.state.players.every(p=>p.score===0));
  assert.ok(a2.state.board.every(cell=>!cell.tile));
  assert.deepEqual(spectator.state.rack,[]);
  await action(b2,"challenge",{},false);
  for(let i=0;i<6;i++) await action(i%2 ? a2 : b2,"pass");
  await eventually(()=>spectator.state.phase==="finished");
  assert.equal(spectator.state.currentPlayerId,null);
  assert.equal(spectator.state.players.filter(p=>p.result==="Winner").length,1);
  assert.deepEqual(spectator.state.players.map(p=>p.score),[oldA,oldB].map(rack=> -rack.reduce((s,t)=>s+t.value,0)));
  await action(b2,"pass",{},false);
  await flushFinalSessionWrites();
  const finalized=join(data,"finalized");
  const files=(await readdir(finalized)).filter(p=>p.endsWith(".json"));
  assert.equal(files.length,1);
  const raw=await readFile(join(finalized,files[0]),"utf8");
  const final=JSON.parse(raw);
  assert.equal(final.status,"completed");
  assert.equal(final.state.phase,"finished");
  assert.equal(final.state.winnerPlayerId,spectator.state.winnerPlayerId);
  for(const token of [host.reconnectToken,guest.reconnectToken])assert.ok(!raw.includes(token));
  console.log("PASS Word Board legal placement, challenge after both reconnect, rack and score restoration, spectator privacy, six passes and a single final archive");
} finally {
  for (const socket of clients)socket.disconnect();
  await new Promise(resolve=>io.close(resolve));
}
