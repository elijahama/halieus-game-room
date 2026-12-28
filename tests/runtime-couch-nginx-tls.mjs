import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {randomBytes} from "node:crypto";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {io} from "socket.io-client";
import {startTlsFixture} from "./nginx-tls-fixture.mjs";
const root=resolve(import.meta.dirname,".."), data=await mkdtemp(resolve(tmpdir(),"hgr-couch-sockets-"));
const port=await new Promise((ok,fail)=>{const s=createServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const n=s.address().port;s.close(()=>ok(n))})});
const credential="Bearer "+randomBytes(32).toString("hex");
const authFile=resolve(data,"fixture-auth.header");
await writeFile(authFile,"Authorization: "+credential+"\n",{mode:0o600});
const proxy=await startTlsFixture(port);
const base=proxy.base;
const child=spawn(process.execPath,["--import","tsx",resolve(root,"server/src/index.ts")],{cwd:resolve(root,"server"),env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,USERPROFILE:process.env.USERPROFILE,NODE_ENV:"test",SERVE_CLIENT:"false",HALIEUS_BIND_HOST:"127.0.0.1",HGR_INTERNAL_MAINTENANCE_AUTH_FILE:authFile,PUBLIC_APP_URL:base,CLIENT_ORIGINS:base,PORT:String(port),HALIEUS_DATA_DIR:data,HALIEUS_ACCOUNT_DATA_DIR:resolve(data,"accounts"),MEGA_MONOPOLY_DATA_DIR:resolve(data,"mega-board"),ROOM_SAVE_PATH:resolve(data,"rooms.json"),HALIEUS_OWNER_BOOTSTRAP_FILE:resolve(data,"bootstrap.txt"),HGR_COUCH_COOP_PILOT:"1"},windowsHide:true,stdio:"pipe"});
let output="";child.stdout.on("data",d=>output+=d);child.stderr.on("data",d=>output+=d);
const sockets=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ack=(socket,event,...args)=>new Promise((ok,fail)=>socket.timeout(5000).emit(event,...args,(error,result)=>error?fail(error):ok(result)));
const yes=result=>{assert.equal(result.ok,true,result.reason);return result};
async function post(path,body,cookie){const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json",...(cookie?{cookie}:{})},body:JSON.stringify(body)});const result=await response.json();assert.ok(response.ok,JSON.stringify(result));return {result,cookie:response.headers.get("set-cookie")?.split(";")[0]};}
async function connect(cookie,beta=false,transport="websocket"){
 const socket=io(base,{transports:[transport],reconnection:false,auth:{betaMode:beta},extraHeaders:cookie?{Cookie:cookie}:{}});
 sockets.push(socket);
 await new Promise((ok,fail)=>{socket.once("connect",ok);socket.once("connect_error",fail)});
 assert.equal(socket.io.engine.transport.name,transport);
 return socket;
}
try{
 let ready=false;for(let i=0;i<150;i++){if(child.exitCode!==null)assert.fail(output);try{if((await fetch(base+"/health")).ok){ready=true;break;}}catch{}await wait(100);}
 assert.ok(ready,output);
 await proxy.verifyUntrusted();
 console.log("PASS HTTPS trusted fixture and untrusted certificate rejection");
 const local="http://127.0.0.1:"+port;
 const route="/internal/maintenance";
 const call=(endpoint,path,auth)=>fetch(endpoint+path,{method:"POST",headers:{"Content-Type":"application/json",...(auth?{Authorization:auth}:{})},body:JSON.stringify({state:"clear"})});
 assert.equal((await call(local,route)).status,403);
 assert.equal((await call(local,route,credential)).status,200);
 assert.equal((await call(base,route)).status,404);
 assert.equal((await call(base,route,credential)).status,404);
 assert.equal((await call(base,route+"/",credential)).status,404);
 console.log("PASS 5/5 real Nginx and application private-operation boundary checks");
 const upgradeSocket=io(base,{transports:["polling","websocket"],forceNew:true,reconnection:false,autoConnect:false,timeout:4000});
 sockets.push(upgradeSocket);
 const upgraded=new Promise((ok,fail)=>{
  const timer=setTimeout(()=>fail(Error("No polling-to-WebSocket upgrade")),8000);
  upgradeSocket.io.once("open",()=>{const e=upgradeSocket.io.engine;e.once("upgrade",transport=>{clearTimeout(timer);ok(transport.name);});});
  upgradeSocket.once("connect_error",e=>{clearTimeout(timer);fail(e);});
 });
 upgradeSocket.connect();
 assert.equal(await upgraded,"websocket");
 upgradeSocket.disconnect();
 console.log("PASS actual Engine.IO polling-to-WebSocket upgrade through TLS proxy");
 const bootstrap=(await readFile(resolve(data,"bootstrap.txt"),"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
 const owner=await post("/auth/setup-owner",{bootstrapCode:bootstrap,username:"couchhost",displayName:"Couch Host",password:"isolated-couch-test-password"});
 const invite=await post("/admin/invites",{label:"Couch test"},owner.cookie);
 const guest=await post("/auth/redeem-invite",{inviteCode:invite.result.code,username:"couchguest",displayName:"Couch Guest",password:"isolated-couch-test-password"});
 // Pin one client to each transport. The guest subsequently recovers its online room over WebSocket.
 let hostSocket=await connect(owner.cookie),guestSocket=await connect(guest.cookie,false,"polling");
 const anonymous=await connect(),beta=await connect(guest.cookie,true);
 const pair=(socket,action,payload)=>ack(socket,"couch:pair",action,payload);
 assert.equal((await ack(hostSocket,"couch:capability")).enabled,true);
 assert.equal((await pair(anonymous,"create",{game:"connect-four",matchMode:"casual"})).ok,false);
 assert.equal((await pair(beta,"create",{game:"connect-four",matchMode:"casual"})).ok,false);
 const invitation=yes(await pair(hostSocket,"create",{game:"connect-four",matchMode:"casual"}));
 const code=invitation.code;assert.match(code,/^[A-F0-9]{10}$/);
 assert.equal((await pair(hostSocket,"request",{code})).ok,false);
 yes(await pair(guestSocket,"request",{code}));
 assert.equal((await pair(guestSocket,"inspect",{code})).ok,false);
 assert.equal(yes(await pair(guestSocket,"status",{code})).status,"pending");
 assert.equal(yes(await pair(hostSocket,"inspect",{code})).guestName,"Couch Guest");
 assert.equal((await pair(guestSocket,"approve",{code})).ok,false);
 const approved=yes(await pair(hostSocket,"approve",{code,bestOf:1}));
 const room=approved.room;assert.equal(room.state.playStyle,"couch-coop");assert.equal(room.state.players.length,2);
 assert.equal((await pair(hostSocket,"approve",{code})).ok,false);
 const status=yes(await pair(guestSocket,"status",{code}));assert.equal(status.status,"paired");assert.equal(status.room,undefined);assert.equal(JSON.stringify(status).includes(room.reconnectToken),false);
 let state;hostSocket.on("connect-four:state",next=>state=next);
 yes(await ack(hostSocket,"connect-four:start",{code:room.code}));
 assert.ok(state);const sequence=state.actionLog.at(-1).sequence;
 assert.equal((await ack(guestSocket,"connect-four:drop",{code:room.code,column:0,expectedActionSequence:sequence})).ok,false);
 yes(await ack(hostSocket,"connect-four:drop",{code:room.code,column:0,expectedActionSequence:sequence}));
 assert.equal(state.currentTurnPlayerId,room.state.players[1].id);
 // Both authenticated accounts are reserved, including a second socket.
 for(const socket of [hostSocket,guestSocket,beta]){
  const denied=await ack(socket,"ludo:create",{code:"ABC123",playerName:"Reserved",matchMode:"casual"});
  assert.equal(denied.ok,false);assert.match(denied.reason,/Couch Co-op session/);
 }
 // Losing the primary transport does not release either account's reservation.
 hostSocket.disconnect();
 hostSocket=await connect(owner.cookie);
 const reserved=await ack(hostSocket,"ludo:create",{code:"ABC124",playerName:"Reserved host",matchMode:"casual"});
 assert.equal(reserved.ok,false);assert.match(reserved.reason,/Couch Co-op session/);
 assert.equal((await ack(guestSocket,"connect-four:reconnect",{code:room.code,reconnectToken:room.reconnectToken})).ok,false);
 hostSocket.on("connect-four:state",next=>state=next);
 const recovered=yes(await ack(hostSocket,"connect-four:reconnect",{code:room.code,reconnectToken:room.reconnectToken}));
 state=recovered.state;
 assert.deepEqual(state.players.map(p=>p.id),room.state.players.map(p=>p.id));
 assert.equal(state.currentTurnPlayerId,room.state.players[1].id);
 assert.equal(state.board.filter(Boolean).length,1);
 // Complete a legitimate seven-drop vertical win, then verify durable personal history.
 for(const column of [1,0,1,0,1,0])yes(await ack(hostSocket,"connect-four:drop",{code:room.code,column,expectedActionSequence:state.actionLog.at(-1).sequence}));
 assert.equal(state.phase,"finished");assert.equal(state.winnerPlayerId,room.state.players[0].id);
 for(const [account,won] of [[owner,true],[guest,false]]){
  const id=account.result.account.id;
  let stats;
  for(let attempt=0;attempt<40;attempt++){
   const response=await fetch(base+"/accounts/players/"+encodeURIComponent(id)+"/stats",{headers:{cookie:account.cookie}});
   const json=await response.json();assert.ok(response.ok,JSON.stringify(json));stats=json.stats;
   if(stats.couchCoop?.played===1)break;
   await wait(100);
  }
  assert.equal(stats.couchCoop?.played,1);assert.equal(stats.couchCoop.wins,won?1:0);assert.equal(stats.played,0);
  assert.ok(stats.recent.some(item=>item.playStyle==="couch-coop"&&item.roomCode===room.code&&item.won===won));
 }
 // Completed Couch sessions release reservations, but an unfinished online room
 // must prevent a rematch even if its authenticated occupant disconnects.
 const online=yes(await ack(guestSocket,"ludo:create",{code:"ABC125",playerName:"Couch Guest",matchMode:"casual"}));
 guestSocket.disconnect();
 guestSocket=await connect(guest.cookie);
 const deniedRematch=await ack(hostSocket,"connect-four:start",{code:room.code});
 assert.equal(deniedRematch.ok,false);assert.match(deniedRematch.reason,/another unfinished game/);
 yes(await ack(guestSocket,"ludo:reconnect",{code:online.code,reconnectToken:online.reconnectToken}));
 yes(await ack(guestSocket,"ludo:end-game",{code:online.code}));
 // Same paired roster can rematch when both accounts are available.
 yes(await ack(hostSocket,"connect-four:start",{code:room.code}));

 yes(await pair(guestSocket,"withdraw",{code}));
 assert.equal(state.phase,"finished");assert.equal(state.winnerPlayerId,null);
 assert.equal((await ack(hostSocket,"connect-four:start",{code:room.code})).ok,false);
 // Real competing operations may resolve in either order but cannot both commit.
 const second=yes(await pair(hostSocket,"create",{game:"connect-four",matchMode:"casual"}));
 yes(await pair(guestSocket,"request",{code:second.code}));
 const [mega,paired]=await Promise.all([
  ack(guestSocket,"game:create",{code:"RACE01",playerName:"Couch Guest",ranked:false,blitz:false}),
  pair(hostSocket,"approve",{code:second.code,bestOf:1})
 ]);
 assert.equal(Number(mega.ok)+Number(paired.ok),1,"exactly one conflicting room creation commits");

 console.log("PASS authenticated Couch Co-op over HTTPS/WSS: polling, recovery, history, rematch conflict and simultaneous entry");
}finally{
 for(const socket of sockets)socket.disconnect();
 await proxy.close();
 if(child.exitCode===null){child.kill();await Promise.race([new Promise(r=>child.once("exit",r)),wait(2000)]);}
 await rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:100});
}
