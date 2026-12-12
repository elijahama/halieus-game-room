import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";

// Isolated harness only. Exercise actual account cookies without registering
// any Ludo Couch events on the production server.
const data = await mkdtemp(join(tmpdir(),"hgr-ludo-couch-"));
process.env.HALIEUS_DATA_DIR = data;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(data,"accounts");
process.env.HALIEUS_OWNER_BOOTSTRAP_FILE = join(data,"setup.txt");
const { loadAccountStore, registerAccountRoutes, getAuthenticatedAccount, getAccountSummaryById } =
  await import("../server/src/platform/accounts.ts");
const { registerProgressionIdentity } = await import("../server/src/platform/progression.ts");
const { createLudoCouchPairing } = await import("../server/src/games/ludo/couchPairing.ts");
const app = express(), http = createServer(app), io = new Server(http);
app.use(express.json());
const clients = [], accounts = [];
let engine;
const busy = new Set();
const pairing = createLudoCouchPairing({
  available:id=>!!getAccountSummaryById(id)&&!busy.has(id)&&!engine?.reserves(id),
  displayName:id=>getAccountSummaryById(id)?.displayName??null,
  codeInUse:()=>false,
  bind:room=>{engine=room;return true;}
});
io.on("connection",socket=>{
  const clear=registerProgressionIdentity(socket.id,()=>{
    const account=getAuthenticatedAccount(socket.request);
    return account?{accountId:account.id,beta:false}:null;
  });
  socket.once("disconnect",clear);
  socket.on("create",(size,ack)=>ack(pairing.create(socket.id,size,"casual")));
  socket.on("request",(code,size,ack)=>ack(pairing.request(socket.id,code,size)));
  socket.on("approve",(code,ack)=>ack(pairing.approve(socket.id,code)));
});
try {
  await loadAccountStore();
  registerAccountRoutes(app);
  await new Promise(resolve=>http.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+http.address().port;
  async function post(path,body,cookie){
    const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json",origin:base,...(cookie?{cookie}:{})},body:JSON.stringify(body)});
    assert.ok(response.ok,path+" "+response.status);
    return {...await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0]};
  }
  const bootstrapCode=(await readFile(process.env.HALIEUS_OWNER_BOOTSTRAP_FILE,"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
  for(let i=0;i<4;i++){
    const credentials={username:"ludotest"+i,displayName:"Ludo player "+i,password:"isolated-ludo-test-password"};
    const account=i===0?await post("/auth/setup-owner",{...credentials,bootstrapCode}):
      await post("/auth/redeem-invite",{...credentials,inviteCode:(await post("/admin/invites",{label:"Guest "+i},accounts[0].cookie)).code});
    accounts.push(account);
    const client=connect(base,{transports:["websocket"],forceNew:true,reconnection:false,extraHeaders:{Cookie:account.cookie}});
    clients.push(client);
    await new Promise((ok,fail)=>{client.once("connect",ok);client.once("connect_error",fail);});
  }
  const host=clients[0],guest=clients[1];
  const ack=(socket,...args)=>socket.timeout(5000).emitWithAck(...args);
  for(const size of [2,3,4]){
    const invite=await ack(host,"create",size);
    for(const client of clients.slice(1,size))assert.ok(await ack(client,"request",invite.code,size));
    const {state,reconnectToken}=await ack(host,"approve",invite.code);
    assert.equal(state.players.length,size);
    assert.equal(engine.act(guest.id,0,"start").ok,false);
    assert.equal(await engine.archiveResult(),false);
    let view=state;
    function act(action,value){
      const random=Math.random;
      let reply;
      // Supply only the die result. Every move below goes through the normal
      // rules engine, legal-piece selection and authoritative current seat.
      try{
        if(action==="roll")Math.random=()=>(value-0.5)/6;
        reply=engine.act(host.id,view.actionSequence,action,action==="move"?value:undefined);
      }finally{Math.random=random;}
      assert.ok(reply.ok,reply.reason);
      view=reply.state;
    }
    act("start");
    for(let seat=0;seat<size;seat++)act("roll",seat?1:6);
    for(let piece=0;piece<4;piece++){
      // Enter on six, advance nine sixes then roll three to reach home.
      const id=state.players[0].pieces[piece].id;
      for(let i=0;i<10;i++){act("roll",6);act("move",id);}
      act("roll",3);act("move",id);
      if(piece!==3)for(let seat=1;seat<size;seat++)act("roll",1);
    }
    assert.equal(view.winnerPlayerId,state.players[0].id);
    assert.equal(engine.act(host.id,view.actionSequence,"start").ok,false,"unsaved rematch");
    assert.ok(await engine.archiveResult());
    assert.ok(await engine.archiveResult());
    busy.add(accounts[1].account.id);
    assert.equal(engine.act(host.id,view.actionSequence,"start").ok,false,"busy guest");
    busy.clear();
    assert.equal(engine.act(host.id,view.actionSequence,"start").ok,true);
    assert.ok(engine.withdraw(guest.id));
    assert.equal(await engine.archiveResult(),false);
    const folder=join(data,"sessions","finalized");
    const files=(await readdir(folder)).filter(f=>f.endsWith(".json"));
    assert.equal(files.length,size-1,"one record per completed match");
    const text=await readFile(join(folder,files.find(f=>f.startsWith("ludo-"+state.code+"-"))),"utf8");
    for(const secret of [invite.code,reconnectToken,...clients.map(c=>c.id)])assert.equal(text.includes(secret),false);
    assert.deepEqual(JSON.parse(text).state.players.map(p=>p.progressionIdentity.accountId),accounts.slice(0,size).map(a=>a.account.id));
  }
  for(const [index,{account,cookie}] of accounts.entries()){
    const response=await fetch(base+"/accounts/players/"+account.id+"/stats",{headers:{cookie}});
    assert.equal(response.status,200);
    const {stats}=await response.json();
    assert.equal(stats.couchCoop.played,[3,3,2,1][index]);
    assert.equal(stats.couchCoop.wins,index===0?3:0);
    assert.equal(stats.played,0);
    assert.equal(stats.progression.played,0);
    assert.ok(stats.recent.every(item=>item.game==="ludo"&&item.playStyle==="couch-coop"));
  }
  console.log("PASS four authenticated accounts, 2/3/4-seat Ludo games, verified history, rematch guards and online-score isolation");
} finally {
  for(const client of clients)client.disconnect();
  await new Promise(resolve=>io.close(resolve));
  await rm(data,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
