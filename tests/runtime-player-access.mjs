import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import express from "express";
import {createServer} from "node:http";
import {Server} from "socket.io";
import {io as connect} from "socket.io-client";
import {accessGames,accessKeys} from "../shared/platform/playerAccess.ts";
import {roomRequirements} from "../server/src/platform/playerAccess.ts";

const data=await mkdtemp(join(tmpdir(),"hgr-player-access-"));
process.env.HALIEUS_DATA_DIR=data;
process.env.HALIEUS_OWNER_BOOTSTRAP_FILE=join(data,"setup.txt");
process.env.ROOM_SAVE_PATH=join(data,"rooms.json");
const {loadAccountStore,registerAccountRoutes,registerPlayerAccess,getAccountSummaryById,canPairGame}=
  await import("../server/src/platform/accounts.ts");
await loadAccountStore();
const app=express();
app.use(express.json());
registerAccountRoutes(app);
app.use((_req,res)=>res.json({ok:true}));
const http=createServer(app), io=new Server(http);
const roomEvents=Object.keys(accessGames).flatMap(game=>
  ["create","join","spectate","watch","reconnect"].map(action=>(game==="mega-board"?"game":game)+":"+action));
io.on("connection",socket=>{
  registerPlayerAccess(socket);
  for(const event of [...roomEvents,"room-chat:send","couch:pair"])
    socket.on(event,(...args)=>args.at(-1)({ok:true}));
});
await new Promise(resolve=>http.listen(0,"127.0.0.1",resolve));
async function api(path,cookie="",body) {
  const res=await fetch("http://127.0.0.1:"+http.address().port+path,{
    method:body===undefined?"GET":"POST",headers:{cookie,"Content-Type":"application/json"},
    body:JSON.stringify(body),
  });
  return {status:res.status,body:await res.json(),cookie:res.headers.get("set-cookie")?.split(";")[0]??cookie};
}
let client;
try {
  const bootstrapCode=(await readFile(process.env.HALIEUS_OWNER_BOOTSTRAP_FILE,"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
  const user=username=>({username,displayName:username,password:"fixture-only-password-2026"});
  const owner=await api("/auth/setup-owner","",{bootstrapCode,...user("ownerfixture")});
  assert.equal(owner.status,201);
  const issue=disabledFeatures=>api("/admin/invites",owner.cookie,{label:"Fixture",disabledFeatures});
  const redeem=(invite,username)=>api("/auth/redeem-invite","",{...user(username),inviteCode:invite.body.code,disabledFeatures:[]});
  assert.equal((await issue(["unknown"])).status,400);
  const restricted=await issue(accessKeys);
  const player=await redeem(restricted,"limitedplayer");
  assert.equal(player.status,201);
  assert.deepEqual(player.body.account.disabledFeatures,accessKeys);
  assert.equal((await redeem(restricted,"secondplayer")).status,403);
  const id=player.body.account.id;
  assert.equal(getAccountSummaryById(id).disabledFeatures,undefined);
  const admin=await redeem(await issue(undefined),"stafffixture");
  assert.equal((await api("/admin/accounts/"+admin.body.account.id+"/role",owner.cookie,{role:"admin"})).status,200);
  const set=(cookie,disabledFeatures,expected)=>api("/admin/accounts/"+id+"/access",cookie,{disabledFeatures,expected});
  for(const cookie of ["",admin.cookie,player.cookie])assert.equal((await set(cookie,[])).status,403);
  for(const target of [owner,admin])assert.equal((await api("/admin/accounts/"+target.body.account.id+"/access",owner.cookie,{disabledFeatures:["watch"]})).status,400);
  assert.equal((await api("/admin/invites",admin.cookie,{disabledFeatures:["chat"]})).status,403);
  assert.equal((await api("/admin/accounts/"+id+"/role",owner.cookie,{role:"admin"})).status,409);
  const snapshot=(await api("/admin/snapshot",admin.cookie)).body;
  assert.ok([...snapshot.accounts,...snapshot.invites].every(row=>!("disabledFeatures" in row)));
  for(const malformed of [null,{},["notReal"],["constructor"],["__proto__"],[3]])assert.equal((await set(owner.cookie,malformed)).status,400);
  assert.equal((await set(owner.cookie,[],[])).status,409);
  for(const route of ["/guilds","/GUILDS/","/guild-fixtures","/guild-tournaments","/tournaments/solo","/game-history/abc","/ranked/matches"])
    assert.equal((await api(route,player.cookie)).status,403,route);
  for(const route of ["/guilds/a/messages","/accounts/friends/requests","/accounts/game-requests","/accounts/game-invites","/feedback"])
    assert.equal((await api(route,player.cookie,{})).status,403,route);
  assert.equal((await api("/auth/status",player.cookie)).body.authenticated,true);
  for(const game of Object.keys(accessGames)) {
    for(const [event,feature] of [["create","host"],["join","join"],["spectate","watch"]])
      assert.deepEqual(roomRequirements((game==="mega-board"?"game":game)+":"+event),[feature,game]);
  }
  client=connect("http://127.0.0.1:"+http.address().port,{transports:["websocket"],extraHeaders:{Cookie:player.cookie}});
  await new Promise((resolve,reject)=>{client.once("connect",resolve);client.once("connect_error",reject);});
  const send=(event,payload={})=>client.timeout(3000).emitWithAck(event,payload);
  // These are middleware decisions. Each game's own eligibility and seat
  // checks still run after an allowed request in the assembled server.
  for(const event of roomEvents){
    assert.equal((await send(event,{role:"owner"})).ok,event.endsWith(":reconnect"),event);
  }
  for(const action of ["create","request","approve"])assert.equal((await send("couch:pair",action)).ok,false);
  for(const event of ["game:create","poker:join","whot:spectate","room-chat:send"])
    assert.equal((await send(event,{role:"owner"})).ok,false,event);
  assert.equal((await send("couch:pair","create")).ok,false);
  assert.equal((await send("game:reconnect")).ok,true);
  assert.equal(canPairGame(id,"tic-tac-toe","join"),false);
  const changed=await set(owner.cookie,["poker","guildChat"],accessKeys);
  assert.equal(changed.status,200);
  const pulse=(await api("/auth/heartbeat",player.cookie,{})).body;
  assert.equal(pulse.accountId,id);
  assert.deepEqual(pulse.disabledFeatures,["guildChat","poker"]);
  assert.equal((await send("whot:join")).ok,true);
  assert.equal((await send("poker:join")).ok,false);
  assert.equal((await send("room-chat:send")).ok,true);
  assert.equal((await api("/guilds/a/messages",player.cookie,{})).status,403);
  assert.equal((await api("/game-history/abc",player.cookie)).status,200);
  await loadAccountStore();
  const updated=(await api("/auth/status",player.cookie)).body.account;
  assert.deepEqual(updated.disabledFeatures,["guildChat","poker"]);
  assert.ok((await api("/admin/snapshot",owner.cookie)).body.audit.some(e=>e.targetId===id&&e.action==="account.access"));
  assert.equal((await set(owner.cookie,[])).status,200);
  for(const event of roomEvents)assert.equal((await send(event)).ok,true,event);
  for(const action of ["create","request","approve"])assert.equal((await send("couch:pair",action)).ok,true);
  console.log("PASS access middleware for all 16 game IDs, 80 event combinations before and after policy changes and Couch pairing actions");
  assert.equal((await send("poker:join")).ok,true);
  await api("/auth/logout",player.cookie,{});
  assert.equal((await send("whot:join")).ok,false);
  console.log("PASS owner-only invite and player limits, staff boundaries, persistence, stale edits, HTTP, live socket changes and recovery");
} finally { client?.disconnect(); await io.close(); await rm(data,{recursive:true,force:true}); }
