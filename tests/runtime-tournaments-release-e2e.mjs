import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { io } from "socket.io-client";

// Exercise the assembled server, real account cookies and real Socket.IO clients.
// Every result comes from game:start + the losing player's game:forfeit, never
// an injected winner, fabricated receipt or direct mutation of game state.
const data=await mkdtemp(join(tmpdir(),"hgr-release-tournaments-"));
const codeFile=join(data,"owner-setup.txt"), sockets=new Set();
const portProbe=createServer();await new Promise(r=>portProbe.listen(0,"127.0.0.1",r));
const port=portProbe.address().port;await new Promise(r=>portProbe.close(r));
const base="http://127.0.0.1:"+port;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let server, log="", roomSequence=0;
async function start(flag){
 const env={...process.env,PORT:String(port),SERVE_CLIENT:"false",HALIEUS_DATA_DIR:data,
  HALIEUS_ACCOUNT_DATA_DIR:join(data,"accounts"),MEGA_MONOPOLY_DATA_DIR:join(data,"mega-board"),
  ROOM_SAVE_PATH:join(data,"rooms.json"),HALIEUS_OWNER_BOOTSTRAP_FILE:codeFile};
 delete env.HGR_SOLO_TOURNAMENT_ALPHA;
 if(flag!==undefined)env.HGR_SOLO_TOURNAMENT_ALPHA=flag;
 server=spawn(process.execPath,["--import","tsx","--import","./src/platform/control-cloud-server-preload.ts","src/index.ts"],{
  cwd:new URL("../server/",import.meta.url),env,windowsHide:true,shell:false,stdio:["ignore","pipe","pipe"]});
 log="";server.stdout.on("data",b=>log+=b);server.stderr.on("data",b=>log+=b);
 for(let i=0;i<100;i++){
  if(server.exitCode!==null)throw Error("Isolated server exited: "+log);
  try{if((await fetch(base+"/health")).ok)return;}catch{}
  await sleep(150);
 }
 throw Error("Isolated server did not start: "+log);
}
async function stop(){
 for(const s of sockets)s.disconnect();sockets.clear();
 if(!server||server.exitCode!==null)return;
 const exited=new Promise(r=>server.once("exit",r));server.kill("SIGTERM");await exited;
}
async function api(route,account,body){
 const res=await fetch(base+route,{method:body===undefined?"GET":"POST",headers:{
  ...(account?{Cookie:account.cookie}:{}),...(body===undefined?{}:{"Content-Type":"application/json",Origin:base})},
  body:body===undefined?undefined:JSON.stringify(body)});
 let json;try{json=await res.json();}catch{json={};}
 return {status:res.status,json,cookie:res.headers.get("set-cookie")?.split(";")[0]??account?.cookie};
}
async function post(route,account,body={}){
 const r=await api(route,account,body);assert.ok(r.status===200||r.status===201,route+" "+JSON.stringify(r.json));return r.json;
}
async function until(read,accept,label){
 let value;
 for(let i=0;i<60;i++){value=await read();if(accept(value))return value;await sleep(100);}
 assert.fail(label+": "+JSON.stringify(value));
}
async function connect(account){
 const socket=io(base,{transports:["websocket"],extraHeaders:account?{Cookie:account.cookie}:{},forceNew:true,reconnection:false});
 sockets.add(socket);
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("socket connection timeout")),5000);
  socket.once("connect",()=>{clearTimeout(timer);resolve();});socket.once("connect_error",e=>{clearTimeout(timer);reject(e);});});
 return socket;
}
async function ack(socket,name,payload){
 const result=await socket.timeout(5000).emitWithAck(name,payload);
 assert.equal(result.ok,true,name+" "+JSON.stringify(result));return result;
}
async function room(home,away){
 const code="E2E"+String(++roomSequence).padStart(5,"0");
 const a=await connect(home),b=await connect(away);
 const created=await ack(a,"game:create",{code,playerName:home.name,ranked:false});
 const joined=await ack(b,"game:join",{code,playerName:away.name});
 return {code,a,b,home,away,homeToken:created.reconnectToken,awayToken:joined.reconnectToken};
}
// Simulate a delayed poll from an approved device. No updater runs here.
async function verifyControlGuard(home,away){
 const deviceId="isolated-control-device";
 const status=async()=>(await api("/control/cloud/status",owner)).json;
 const action="/control/cloud/actions/update";
 assert.equal((await api("/control/cloud/status",home)).status,403);
 const agent={deviceId,protocol:"hgr-control-cloud-v1",secret:crypto.randomUUID()};
 const poll=async()=>(await post("/control/cloud/agent/poll",null,agent)).request;
 await post("/control/cloud/agent/heartbeat",null,{...agent,localControlOnline:true});
 await post("/control/cloud/devices/"+deviceId+"/approve",owner);
 assert.equal((await status()).updateBlocker,null);
 // A lobby can disappear from discovery while its seat is still recoverable.
 for(const [game, label, counter] of [["ayo","Ayo","activeAyoRooms"],["spar","Spar","activeSparRooms"]]){
   const pending=await post(action+"/confirm",owner,{deviceId});
   const code=game==="ayo"?"RES001":"RES002";
   const socket=await connect(home);
   const created=await ack(socket,game+":create",{code,playerName:home.name});
   const secondTab=await connect(home);
   const duplicate=await secondTab.timeout(5000).emitWithAck(game+":join",{code,playerName:"Other tab"});
   assert.equal(duplicate.ok,false,game+" must reserve one seat per signed-in player");
   secondTab.disconnect();
   const live=async()=>(await api("/accounts/live-games",home)).json.rooms.find(r=>r.game===game&&r.code===code);
   const before=await live();
   assert.ok(before?.createdAt);
   socket.disconnect();
   await until(live,row=>!row,game+" remains in discovery after disconnect");
   const stranger=await connect(away);
   const wrong=await stranger.timeout(5000).emitWithAck(game+":reconnect",{code,reconnectToken:created.reconnectToken});
   assert.equal(wrong.ok,false,game+" must keep a shared browser's saved seat with the original account");
   assert.ok(!wrong.state&&!wrong.reconnectToken);
   stranger.disconnect();
   assert.equal((await api("/health")).json[counter],1,game+" disconnected seat must block deployment");
   const blocked=await api(action,owner,{deviceId,confirmationId:pending.confirmationId});
   assert.equal(blocked.status,409);
   assert.ok(blocked.json.reason.includes(label+" (1)")&&!blocked.json.reason.includes(code));
   assert.equal((await api(action+"/confirm",owner,{deviceId})).status,409);
   await setLimits(home,["join",game]);
   const returned=await connect(home);
   const resumed=await ack(returned,game+":reconnect",{code,reconnectToken:created.reconnectToken,playerName:home.name});
   assert.doesNotMatch(JSON.stringify(resumed.state),/progressionIdentity|reconnectToken|rankedAccountId/);
   await setLimits(home,[]);
   assert.equal((await live()).createdAt,before.createdAt);
   await post("/admin/rooms/close-one",owner,{game,code,createdAt:before.createdAt,confirmation:"CLOSE GAME ROOM"});
   returned.disconnect();
   assert.equal((await status()).updateBlocker,null);
   assert.equal((await api(action,owner,{deviceId,confirmationId:pending.confirmationId})).status,409);
   assert.deepEqual((await status()).operations,[]);
   console.log("PASS",label,"hidden seat blocks dispatch, survives reconnect and requires new consent");
 }
 const {confirmationId}=await post(action+"/confirm",owner,{deviceId});
 const board=await room(home,away);
 const health=(await api("/health")).json;
 assert.equal(health.roomCountSchema,1);
 assert.equal(health.activeRooms,1);
 const blocker=(await status()).updateBlocker;
 assert.match(blocker,/Mega Board \(1\)/);
 assert.ok(!blocker.includes(board.code)&&!blocker.includes(home.name));
 for(const response of [await api(action,owner,{deviceId,confirmationId}),await api(action+"/confirm",owner,{deviceId})]){
   assert.equal(response.status,409);
   assert.equal(response.json.reason,blocker);
 }
 assert.deepEqual((await status()).operations,[]);
 assert.equal((await post("/control/cloud/actions/start/confirm",owner,{deviceId})).action,"start");
 board.a.disconnect();board.b.disconnect();
 await until(status,value=>value.updateBlocker?.includes("Continue game"),"Retained room guidance");
 assert.equal((await api("/health")).json.activeRooms,1,"Retained host seat stays protected");
 assert.equal((await api(action+"/confirm",owner,{deviceId})).status,409);
 const host=await connect(home);
 await ack(host,"game:reconnect",{code:board.code,reconnectToken:board.homeToken,playerName:home.name});
 await ack(host,"game:leave",{code:board.code});
 host.disconnect();
 assert.equal((await status()).updateBlocker,null);
 assert.equal((await api(action,owner,{deviceId,confirmationId})).status,409,"Blocked confirmation cannot be replayed");
 const fresh=await post(action+"/confirm",owner,{deviceId});
 const queued=await api(action,owner,{deviceId,confirmationId:fresh.confirmationId});
 assert.equal(queued.status,202);
 const requestId=queued.json.operation.id;
 const late=await room(home,away);
 assert.equal(await poll(),null,"Do not send an update to a PC after a room opens");
 const rejected=(await status()).operations[0];
 assert.equal(rejected.state,"rejected");
 assert.equal(rejected.id,requestId);
 assert.match(rejected.reason,/Mega Board \(1\)/);
 assert.ok(!rejected.reason.includes(late.code)&&!rejected.reason.includes(home.name));
 await ack(late.a,"game:leave",{code:late.code});
 late.a.disconnect();late.b.disconnect();
 assert.equal((await status()).updateBlocker,null);
 assert.equal(await poll(),null,"Draining rooms cannot revive a refused update");
 const progress={...agent,requestId,state:"succeeded",progress:100};
 await post("/control/cloud/agent/progress",null,progress);
 assert.equal((await status()).operations[0].state,"rejected");
 const next=await post(action+"/confirm",owner,{deviceId});
 const approved=await api(action,owner,{deviceId,confirmationId:next.confirmationId});
 assert.equal(approved.status,202);
 const newId=approved.json.operation.id;
 assert.notEqual(newId,requestId);
 assert.equal((await api("/control/cloud/agent/progress",null,{...progress,requestId:newId})).status,409);
 assert.equal((await poll()).requestId,newId);
 assert.equal(await poll(),null,"Dispatch once only");
 await post("/control/cloud/agent/progress",null,{...progress,requestId:newId,state:"rejected",progress:0});
 console.log("PASS Control guards confirmation, queue and PC pickup, then requires new consent");
}
let owner,viewer;
const watchLimits=["host","join","couch","roomChat","guildChat","friends","invites","guilds","tournaments","history","feedback"];
const setLimits=(account,disabledFeatures)=>post("/admin/accounts/"+account.id+"/access",owner,{disabledFeatures});
async function verifyOtherSeats(home,away){
 const games=["blackjack","poker","whot","ludo","cheat","dominoes","hidden-dictator","word-board","anagrams-race","word-game","password","ayo","spar"];
 for(const [i,game] of games.entries()){
  const code="SAVE"+String(i).padStart(2,"0");
  const [a,b,other,guest]=await Promise.all([connect(home),connect(home),connect(away),connect(null)]);
  const created=await ack(a,game+":create",{code,playerName:home.name,aiCount:0});
  assert.ok(created.reconnectToken,game+" should issue a saved seat");
  const request={code:created.code||code,reconnectToken:created.reconnectToken,playerName:home.name};
  const fail=async(socket,action,params)=>{
   const result=await socket.timeout(5000).emitWithAck(game+":"+action,params);
   assert.equal(result.ok,false,game+" "+action+" should be denied");
   assert.ok(!result.state&&!result.room&&!result.reconnectToken);
   return result.reason;
  };
  for(const socket of [a,b])await fail(socket,"join",{code:request.code,playerName:"Second seat"});
  a.disconnect();
  await fail(other,"reconnect",request);
  await fail(guest,"reconnect",request);
  await setLimits(home,["join",game]);
  assert.match(await fail(b,"join",{code:request.code,playerName:"Alternate"}),/limited access/i);
  const accepted=await ack(b,game+":reconnect",request);
  assert.doesNotMatch(JSON.stringify(accepted.state??accepted.room),/progressionIdentity|reconnectToken|rankedAccountId/);
  await setLimits(home,[]);
  const guestCode="FREE"+String(i).padStart(2,"0");
  const portable=await ack(guest,game+":create",{code:guestCode,playerName:"Guest",aiCount:0});
  guest.disconnect();
  const returning=await connect(null);
  await ack(returning,game+":reconnect",{code:portable.code||guestCode,reconnectToken:portable.reconnectToken,playerName:"Guest"});
  for(const socket of [b,other,returning])socket.disconnect();
  console.log("PASS",game,"signed seat, second tab, denied cross-account recovery, limits and guest return");
 }
}
let watches=0;
async function verifySpectator(board) {
 const socket=viewer.socket;
 const rooms=(await api("/accounts/live-games",viewer)).json.rooms;
 const room=rooms.find(row=>row.game==="mega-board"&&row.code===board.code);
 assert.ok(room?.spectatable && room.createdAt);
 const request={code:board.code,expectedRoomCreatedAt:room.createdAt,playerName:"Watcher"};
 const send=(event,payload=request)=>socket.timeout(5000).emitWithAck(event,payload);
 if(!watches){
  assert.match((await send("game:join")).reason,/limited access/i);
  assert.equal((await send("game:spectate",{...request,expectedRoomCreatedAt:room.createdAt-1})).ok,false,
   "A room with the same code and a different creation time must be rejected");
  await setLimits(viewer,[...watchLimits,"watch"]);
  assert.match((await send("game:spectate")).reason,/limited access/i);
  await setLimits(viewer,watchLimits);
 }
 const result=await send("game:spectate");
 assert.ok(result.ok && result.spectator);
 assert.equal(result.room.createdAt,room.createdAt);
 assert.equal(result.room.players.length,2);
 assert.ok(!result.reconnectToken && result.room.players.every(row=>!row.reconnectToken));
 await ack(socket,"game:leave-spectator",{code:board.code});
 watches++;
}
async function startOfficialBoard(board){
 await ack(board.a,"game:start",{code:board.code});
 await verifySpectator(board);
 // Tournament seats use normal Mega Board economics. Their private practice
 // save slots must never be available to rewind an official board.
 for(const event of ["game:saves-list","game:save-slot","game:restore-slot"]){
  const reply=await board.a.timeout(5000).emitWithAck(event,{code:board.code,slot:"slot-1"});
  assert.equal(reply.ok,false,event+" must be unavailable on a bound board");
  assert.match(reply.reason,/tournament|fixture/i);
 }
}
async function finish(board,homeWins){
 await startOfficialBoard(board);
 await ack(homeWins?board.b:board.a,"game:forfeit",{code:board.code});
 board.winner=homeWins?board.a:board.b;
}
async function finishWithDisconnectedWinner(board){
 await startOfficialBoard(board);
 const oldId=board.b.id;
 const offline=new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{board.a.off("lobby:updated",observe);reject(Error("Disconnected seat not reported"));},5000);
  function observe(lobby){if(lobby.players.some(p=>p.id===oldId&&!p.isConnected&&!p.hasLeft)){
   clearTimeout(timeout);board.a.off("lobby:updated",observe);resolve();
  }}
  board.a.on("lobby:updated",observe);
 });
 board.b.disconnect();sockets.delete(board.b);await offline;
 const result=await ack(board.a,"game:forfeit",{code:board.code});
 assert.equal(result.room.hostId,oldId,"The disconnected original winner owns the room");
 assert.equal(result.state.winnerId,oldId,"Disconnect does not forfeit the winning seat");
 board.winner=board.b;board.disconnectedWinner=true;
}
async function recoverFinishedWinner(board){
 if(!board.disconnectedWinner)return;
 // Revoking new entry must not break an existing winning seat or rewrite a receipt.
 await setLimits(board.away,["join","mega-board"]);
 board.b=await connect(board.away);
 assert.match((await board.b.timeout(5000).emitWithAck("game:join",{code:board.code})).reason,/limited access/i);
 const recovered=await ack(board.b,"game:reconnect",{code:board.code,reconnectToken:board.awayToken,playerName:board.away.name});
 assert.equal(recovered.room.hostId,board.b.id,"Recovered host authority follows the original winning seat");
 assert.equal(recovered.state.winnerId,board.b.id,"Winner identity remaps without changing outcome");
 assert.equal(recovered.room.players.filter(p=>p.isHost).length,1,"Exactly one host after recovery");
 board.winner=board.b;
 await setLimits(board.away,[]);
}
// Only use the participant API, never read or modify private ownership files.
const archived = new Map();
async function waitForUnlinkedReplay(board) {
 await until(async()=>{
  const list=(await api("/game-history",board.home)).json.matches;
  for(const row of list.filter(item=>!item.tournament && item.gameId==="mega-board")){
   const replay=(await api("/game-history/"+row.id,board.home)).json.archive;
   if(replay?.roomCode!==board.code)continue;
   assert.equal(replay.tournament,undefined);
   assert.ok(!JSON.stringify(replay).includes("guildProof"));
   return true;
  }
 },Boolean,"Waiting for the independent Guild board archive");
}
async function verifyReplay(board, link, outsider) {
 assert.ok(link.boardMatchId && !archived.has(link.boardMatchId), "Every official board has a distinct identity");
 const match = await until(async () => {
  const listing=await api("/game-history?offset=0",board.home);
  assert.equal(listing.status,200);
  return listing.json.matches.find(row=>row.tournament?.boardMatchId===link.boardMatchId);
 },Boolean,"Missing participant replay for "+link.fixtureId);
 assert.deepEqual(match.tournament,link);
 const path="/game-history/"+match.id;
 const [file,report,denied]=await Promise.all([
  fetch(base+path+"?format=json",{headers:{Cookie:board.away.cookie}}),
  fetch(base+path+"?format=text",{headers:{Cookie:board.home.cookie}}),
  api(path+"?format=json",outsider)
 ]);
 assert.equal(denied.status,404,"Non-playing administrators have no special replay access");
 for(const response of [file,report]){
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.match(response.headers.get("content-disposition"),/^attachment;/);
 }
 const replay=await file.json(),text=await report.text();
 assert.deepEqual(replay.tournament,link);
 assert.equal(replay.track.kind,"mega-board-checkpoints");
 assert.equal(replay.track.frames.at(-1).phase,"finished");
 assert.equal(replay.players.filter(p=>p.result==="winner").length,1);
 assert.ok(text.includes(link.tournamentId) && text.includes(link.fixtureId));
 const exported=JSON.stringify(replay)+text;
 for(const secret of [board.home.id,board.away.id,board.awayToken,board.a.id,board.b.id]){
  if(secret)assert.ok(!exported.includes(secret),"Private player identity leaked in a report");
 }
 archived.set(link.boardMatchId,{path,home:board.home,link});
}
async function close(board){
 await ack(board.winner,"game:end-room",{code:board.code});
 board.a.disconnect();board.b.disconnect();sockets.delete(board.a);sockets.delete(board.b);
}
try{
 await start();
 assert.equal((await api("/tournaments/capabilities")).status,401);
 const code=(await readFile(codeFile,"utf8")).match(/OWNER-[A-Z0-9-]+/)?.[0];assert.ok(code);
 const ownerResult=await api("/auth/setup-owner",null,{bootstrapCode:code,username:"releaseowner",displayName:"Release Owner",password:"isolated-release-owner-2026"});
 assert.equal(ownerResult.status,201,JSON.stringify(ownerResult.json));
 owner={cookie:ownerResult.cookie};
 const invitation=await post("/admin/invites",owner,{label:"Spectator",disabledFeatures:watchLimits});
 const registered=await api("/auth/redeem-invite",null,{inviteCode:invitation.code,username:"fixturewatcher",displayName:"Watcher",password:"isolated-watcher-password-2026"});
 assert.equal(registered.status,201);
 viewer={cookie:registered.cookie,id:registered.json.account.id,socket:await connect(registered)};
 const people=[];
 for(let i=0;i<8;i++){
  const username="releaseplayer"+i;
  const invite=await post("/admin/invites",owner,{label:username,expiryDays:7});
  const created=await api("/auth/redeem-invite",null,{inviteCode:invite.code,username,displayName:"Release Player "+i,password:"isolated-player-password-2026"});
  assert.equal(created.status,201,JSON.stringify(created.json));
  people.push({id:created.json.account.id,name:created.json.account.displayName,cookie:created.cookie});
 }
 assert.equal((await api("/tournaments/capabilities",people[0])).json.solo,true,"4.8 default enables Solo for ordinary accounts");
 await verifyControlGuard(people[0],people[1]);
 const byId=new Map(people.map(p=>[p.id,p]));
 const savedSolo=[];
 for(const format of ["four-player-single-elimination","four-player-double-elimination"]){
  const host=people[0];let t=(await post("/tournaments/solo",host,{name:"Release "+format,format})).tournament;
  for(const p of people.slice(1,4))await post("/tournaments/solo/"+t.id+"/join",p);
  t=(await post("/tournaments/solo/"+t.id+"/seed",host)).tournament;
  const get=async()=>(await api("/tournaments/solo",host)).json.tournament.find(x=>x.id===t.id);
  let matches=0;
  while(t.status!=="completed"){
   const m=t.matches.find(x=>x.status==="awaiting-room");assert.ok(m,"ready Solo match");
   const board=await room(byId.get(m.homeAccountId),byId.get(m.awayAccountId));
   await post("/tournaments/solo/"+t.id+"/matches/"+m.id+"/bind-room",host,{roomCode:board.code});
   if(matches===0){
    const bulk=(await api("/admin/rooms/bulk-status",owner)).json;
    assert.ok(bulk.protected>=1,"Unsettled tournament rooms must be protected even when not Ranked");
    assert.equal((await api("/admin/rooms/close-all-control",owner,{expectedRooms:bulk.count,expectedSnapshotId:bulk.snapshotId,confirmation:"CLOSE ALL GAME ROOMS"})).status,409);
    assert.equal((await api("/admin/rooms/close-all",owner,{})).status,409);
    const live=(await api("/accounts/live-games",owner)).json.rooms;
    const protectedBoard=live.find(r=>r.game==="mega-board"&&r.code===board.code);
    assert.ok(protectedBoard);
    assert.equal((await api("/admin/rooms/close-one",owner,{game:"mega-board",code:board.code,createdAt:protectedBoard.createdAt,confirmation:"CLOSE GAME ROOM"})).status,409);
    assert.equal((await api("/admin/rooms/bulk-status",owner)).json.count,bulk.count,"No partial closure");
   }
   const homeWins=m.id!=="grand-final"; // Force a genuine reset in double elimination.
   if(m.id==="grand-final") await finishWithDisconnectedWinner(board);
   else await finish(board,homeWins);
   t=await until(get,x=>x.matches.find(y=>y.id===m.id).status==="completed","Solo receipt");
   assert.equal(t.matches.find(x=>x.id===m.id).winnerAccountId,homeWins?m.homeAccountId:m.awayAccountId);
   await recoverFinishedWinner(board);
   if(matches===0) assert.match((await api("/control/cloud/status",owner)).json.updateBlocker,/results screen/);
   const receipt=t.matches.find(x=>x.id===m.id);
   await verifyReplay(board,{tournamentId:t.id,fixtureId:m.id,boardMatchId:receipt.boardMatchId},owner);
   await close(board);matches++;
  }
  assert.equal(matches,format.includes("double")?7:3);
  assert.ok(t.championAccountId);savedSolo.push(t);
  console.log("PASS full server Solo "+format+": authenticated registration, "+matches+" played forfeits and durable champion");
 }
 const guilds=[];
 for(let i=0;i<4;i++){
  const members=people.slice(i*2,i*2+2),lead=members[0];
  const guild=(await post("/guilds",lead,{name:"Release Guild "+i})).guild;
  await post("/guilds/join",members[1],{inviteCode:guild.inviteCode});
  guilds.push({id:guild.id,lead,members});
 }
 const guildById=new Map(guilds.map(g=>[g.id,g])), savedGuild=[];
 for(const format of ["four-guild-knockout","four-guild-double-elimination"]){
  const host=guilds[0];let t=(await post("/guild-tournaments",host.lead,{guildId:host.id,name:"Release "+format,format})).tournament;
  for(const g of guilds.slice(1))await post("/guild-tournaments/"+t.id+"/register",g.lead,{guildId:g.id});
  t=(await post("/guild-tournaments/"+t.id+"/start",host.lead)).tournament;
  const visible=(await api("/guild-tournaments",host.lead)).json;
  assert.deepEqual(new Set(Object.values(visible.names)),new Set(guilds.map((_,i)=>"Release Guild "+i)));
  assert.deepEqual((await api("/guild-tournaments",owner)).json.names,{},"Unrelated accounts receive no Guild names");
  const get=async()=>(await api("/guild-tournaments",host.lead)).json.tournaments.find(x=>x.id===t.id);
  let matches=0,deciders=0;
  while(t.status!=="completed"){
   const m=t.matches.find(x=>x.status==="ready");assert.ok(m,"ready Guild match");
   const home=guildById.get(m.homeGuildId),away=guildById.get(m.awayGuildId);
   const fixture=(await post("/guild-fixtures",home.lead,{homeGuildId:home.id,awayGuildId:away.id,homeLineups:home.members.map(p=>[p.id])})).fixture;
   await post("/guild-fixtures/"+fixture.id+"/accept",away.lead,{awayLineups:away.members.map(p=>[p.id])});
   const boards=[await room(home.members[0],away.members[0]),await room(home.members[1],away.members[1])];
   await post("/guild-fixtures/"+fixture.id+"/bind-rooms",home.lead,{roomCodes:boards.map(b=>b.code)});
   const linkFixture=()=>post("/guild-tournaments/"+t.id+"/matches/"+m.id+"/link",home.lead,{fixtureId:fixture.id});
   const linkAfterPlay=format==="four-guild-double-elimination" && m.id==="semi-1";
   if(!linkAfterPlay)await linkFixture();
   if(matches===0){
    const bulk=(await api("/admin/rooms/bulk-status",owner)).json;
    assert.ok(bulk.protected>=1,"Unsettled tournament rooms must be protected even when not Ranked");
    assert.equal((await api("/admin/rooms/close-all-control",owner,{expectedRooms:bulk.count,expectedSnapshotId:bulk.snapshotId,confirmation:"CLOSE ALL GAME ROOMS"})).status,409);
    assert.equal((await api("/admin/rooms/close-all",owner,{})).status,409);
    const live=(await api("/accounts/live-games",owner)).json.rooms;
    const protectedBoard=live.find(r=>r.game==="mega-board"&&r.code===boards[0].code);
    assert.ok(protectedBoard);
    assert.equal((await api("/admin/rooms/close-one",owner,{game:"mega-board",code:boards[0].code,createdAt:protectedBoard.createdAt,confirmation:"CLOSE GAME ROOM"})).status,409);
    assert.equal((await api("/admin/rooms/bulk-status",owner)).json.count,bulk.count,"No partial closure");
   }
   const homeWins=m.id!=="grand-final",tie=m.id==="semi-1";
   await finish(boards[0],tie?true:homeWins);
   if(tie) await finishWithDisconnectedWinner(boards[1]);
   else await finish(boards[1],homeWins);
   if(!linkAfterPlay) t=await until(get,x=>["completed","tied"].includes(x.matches.find(y=>y.id===m.id).status),"Guild fixture receipt");
   const fetchFixture=async()=>(await api("/guild-fixtures",home.lead)).json.fixtures.find(f=>f.id===fixture.id);
   const stored=await until(fetchFixture,f=>f?.boardResults?.length===2,"Both boards must finish");
   async function verifyOriginals(){
    for(const board of boards){
     const result=stored.boardResults.find(r=>r.roomCode===board.code);
     await verifyReplay(board,{tournamentId:t.id,fixtureId:fixture.id,boardMatchId:result.boardMatchId},owner);
    }
   }
   if(!linkAfterPlay)await verifyOriginals();
   if(tie){
    await recoverFinishedWinner(boards[1]);
    assert.equal(t.matches.find(x=>x.id===m.id).status,linkAfterPlay?"ready":"tied");
    await post("/guild-fixtures/"+fixture.id+"/tiebreaker/nominate",home.lead,{guildId:home.id,accountId:home.members[0].id});
    await post("/guild-fixtures/"+fixture.id+"/tiebreaker/nominate",away.lead,{guildId:away.id,accountId:away.members[1].id});
    const third=await room(home.members[0],away.members[1]);
    await post("/guild-fixtures/"+fixture.id+"/tiebreaker/bind-room",home.lead,{roomCode:third.code});
    await finish(third,homeWins);
    if(linkAfterPlay){
     for(const board of [...boards,third])await waitForUnlinkedReplay(board);
     await linkFixture();
     await verifyOriginals();
     console.log("PASS late Guild assignment after archiving the two boards and decider");
    }
    t=await until(get,x=>x.matches.find(y=>y.id===m.id).status==="completed","Guild third-game receipt");
    const saved=(await api("/guild-fixtures",home.lead)).json.fixtures.find(f=>f.id===fixture.id);
    assert.equal(saved.homeBoardWins,1);assert.equal(saved.awayBoardWins,1);
    assert.ok(saved.tiebreaker.result);
    await verifyReplay(third,{tournamentId:t.id,fixtureId:fixture.id,boardMatchId:saved.tiebreaker.result.boardMatchId},owner);
    await close(third);deciders++;
   }
   assert.equal(t.matches.find(x=>x.id===m.id).winnerGuildId,homeWins?home.id:away.id);
   for(const board of boards)await close(board);matches++;
  }
  assert.equal(matches,format.includes("double")?7:3);assert.equal(deciders,1);
  assert.ok(t.championGuildId);savedGuild.push(t);
  console.log("PASS full server Guild "+format+": real membership, "+matches+" fixtures, original-player third game and durable champion");
 }
 const registrations="/accounts/solo-registrations";
 const entrant=people[1];
 const pending=(await post("/tournaments/solo",people[0],{name:"Pending registration"})).tournament;
 await post("/tournaments/solo/"+pending.id+"/join",entrant);
 await setLimits(entrant,["tournaments","mega-board"]);
 assert.equal((await api("/tournaments/solo",entrant)).status,403);
 assert.equal((await api(registrations,null)).status,401);
 assert.deepEqual((await api(registrations,entrant)).json,{ok:true,registrations:[{id:pending.id,name:pending.name}]});
 const withdraw=id=>registrations+"/"+id+"/withdraw";
 const identity=person=>({expectedAccountId:person.id});
 const stale=await fetch(base+registrations,{headers:{Cookie:entrant.cookie,"X-HGR-Expected-Account":people[2].id}});
 assert.equal(stale.status,409);
 assert.equal((await api(withdraw(pending.id),entrant,identity(people[2]))).status,409);
 assert.equal((await api(withdraw(pending.id),entrant,{})).status,409);
 assert.equal((await api(registrations,entrant)).json.registrations.length,1);
 assert.equal((await api(withdraw(pending.id),people[2],{...identity(people[2]),accountId:entrant.id})).status,404);
 assert.equal((await api(withdraw(pending.id),people[0],identity(people[0]))).status,403);
 assert.equal((await api(withdraw(savedSolo[0].id),entrant,identity(entrant))).status,409);
 assert.deepEqual(await post(withdraw(pending.id),entrant,identity(entrant)),{ok:true});
 assert.equal((await api(withdraw(pending.id),entrant,identity(entrant))).status,404);
 assert.equal((await api("/tournaments/solo/"+pending.id+"/join",entrant,{})).status,403);
 await stop();await start();
 assert.deepEqual((await api(registrations,entrant)).json,{ok:true,registrations:[]});
 const unseeded=(await api("/tournaments/solo",people[0])).json.tournament.find(t=>t.id===pending.id);
 assert.deepEqual(unseeded.entrantAccountIds,[people[0].id]);
 await setLimits(entrant,[]);
 console.log("PASS private pre-seed withdrawal persists across restart without granting bracket access");
 assert.equal(archived.size,32);
 assert.equal(watches,32);
 const restored=(await api("/auth/status",viewer)).json.account;
 assert.deepEqual(new Set(restored.disabledFeatures),new Set(watchLimits));
 assert.equal((await api("/tournaments/solo",viewer)).status,403);
 assert.equal((await api("/game-history",viewer)).status,403);
 const resumedViewer=await connect(viewer);
 assert.match((await resumedViewer.timeout(5000).emitWithAck("game:create",{code:"DENIED"})).reason,/limited access/i);
 await setLimits(viewer,[]);
 assert.equal((await api("/tournaments/solo",viewer)).status,200);
 console.log("PASS watch-only access on 32 boards, restricted seat recovery, policy persistence and restoration");
 for(const {path,home,link} of archived.values()){
  const response=await api(path,home);
  assert.equal(response.status,200);
  assert.deepEqual(response.json.archive.tournament,link);
 }
 console.log("PASS all 32 linked replays, participant JSON and text exports, privacy, restore restrictions and restart");
 const soloReload=(await api("/tournaments/solo",people[0])).json.tournament;
 const guildReload=(await api("/guild-tournaments",people[0])).json.tournaments;
 for(const t of savedSolo){const reloaded=soloReload.find(x=>x.id===t.id);assert.equal(reloaded.championAccountId,t.championAccountId);assert.deepEqual(reloaded.matches,t.matches);}
 for(const t of savedGuild){const reloaded=guildReload.find(x=>x.id===t.id);assert.equal(reloaded.championGuildId,t.championGuildId);assert.deepEqual(reloaded.matches,t.matches);}
 console.log("PASS all four completed formats survive full server restart with original receipts");
 await stop();await start("0");
 assert.equal((await api("/tournaments/capabilities",people[0])).json.solo,false);
 assert.equal((await api("/tournaments/solo",people[0])).status,404);
 console.log("PASS explicit legacy opt-out disables both capability and Solo routes");
 await verifyOtherSeats(people[0],people[1]);
}finally{await stop();await rm(data,{recursive:true,force:true,maxRetries:8,retryDelay:100});}
