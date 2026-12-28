import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {io} from "socket.io-client";
const root=resolve(import.meta.dirname,".."),data=await mkdtemp(resolve(tmpdir(),"hgr-ttt-restart-"));
const port=await new Promise((ok,fail)=>{const s=createServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const n=s.address().port;s.close(()=>ok(n));});});
const base="http://127.0.0.1:"+port;
const wait=ms=>new Promise(r=>setTimeout(r,ms)),sockets=[];
let child,output="";
async function boot(pilot="1",ticTacToe="1"){
 output="";child=spawn(process.execPath,["--import","tsx",resolve(root,"server/src/index.ts")],{cwd:resolve(root,"server"),env:{...process.env,PORT:String(port),HALIEUS_DATA_DIR:data,HALIEUS_OWNER_BOOTSTRAP_FILE:resolve(data,"bootstrap.txt"),HGR_COUCH_COOP_PILOT:pilot??undefined,HGR_TIC_TAC_TOE_COUCH_DEV:ticTacToe??undefined},windowsHide:true,stdio:"pipe"});
 child.stdout.on("data",d=>output+=d);child.stderr.on("data",d=>output+=d);
 for(let i=0;i<200;i++){if(child.exitCode!==null)assert.fail(output);try{if((await fetch(base+"/health")).ok)return;}catch{}await wait(100);}
 assert.fail("Server startup failed: "+output);
}
async function stop(){
 for(const s of sockets.splice(0))s.disconnect();
 if(child&&child.exitCode===null&&child.signalCode===null){const done=new Promise(ok=>child.once("exit",ok));child.kill();await done;}
}
async function post(path,body,cookie){const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json",origin:base,...(cookie?{cookie}:{})},body:JSON.stringify(body)});const result=await response.json();assert.ok(response.ok,JSON.stringify(result));return {result,cookie:response.headers.get("set-cookie")?.split(";")[0]};}
async function get(path,cookie){const response=await fetch(base+path,{headers:{cookie}});assert.ok(response.ok,path+" "+response.status);return response.json();}
async function connect(cookie){const s=io(base,{transports:["websocket"],reconnection:false,extraHeaders:{Cookie:cookie}});sockets.push(s);await new Promise((ok,fail)=>{s.once("connect",ok);s.once("connect_error",fail);});return s;}
const ack=(s,event,...args)=>new Promise((ok,fail)=>s.timeout(10000).emit(event,...args,(error,value)=>error?fail(error):ok(value)));
const yes=r=>{assert.equal(r.ok,true,r.reason);return r;};
const pair=(s,action,payload)=>ack(s,"couch:pair",action,payload);
const action=(s,name,payload)=>ack(s,"tic-tac-toe:couch-action",name,payload);
try{
 await boot();
 const bootstrap=(await readFile(resolve(data,"bootstrap.txt"),"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
 const owner=await post("/auth/setup-owner",{bootstrapCode:bootstrap,username:"restartowner",displayName:"Restart Owner",password:"isolated-restart-test-password"});
 const invite=await post("/admin/invites",{label:"Restart guest"},owner.cookie);
 const guest=await post("/auth/redeem-invite",{inviteCode:invite.result.code,username:"restartguest",displayName:"Restart Guest",password:"isolated-restart-test-password"});
 let h=await connect(owner.cookie),g=await connect(guest.cookie);
 assert.equal((await ack(h,"couch:capability")).ticTacToe,true);
 const {code}=yes(await pair(h,"create",{game:"tic-tac-toe",boardSize:3,matchMode:"casual"}));
 yes(await pair(g,"request",{code,game:"tic-tac-toe"}));
 const room=yes(await pair(h,"approve",{code})).room;
 let state=yes(await action(h,"start",{code:room.code,sequence:room.state.actionSequence})).state;
 const move=async index=>{state=yes(await action(h,"move",{code:room.code,index,sequence:state.actionSequence})).state;};
 assert.equal((await action(g,"move",{code:room.code,index:0,sequence:state.actionSequence})).ok,false);
 for(const i of [0,3,1])await move(i);
 const oldSequence=state.actionSequence,oldSeats=state.seats,oldBoard=state.state.board;
 const checkpoint=await readFile(resolve(data,"couch","tic-tac-toe",room.code+".json"),"utf8");
 assert.equal(checkpoint.includes(room.reconnectToken),false);
 // A saved board must stay dormant until both flags are explicitly enabled.
 // Pass undefined through spawn to omit a flag even when the runner has it set.
 for(const [pilot, game] of [[null,null],[null,"1"],["1",null],["1","0"]]){
  await stop();
  await boot(pilot,game);
  h=await connect(owner.cookie);
  g=await connect(guest.cookie);
  assert.deepEqual(await ack(h,"couch:capability"),{enabled:pilot==="1",ticTacToe:false});
  const denied=[
   await pair(h,"create",{game:"tic-tac-toe",boardSize:3,matchMode:"casual"}),
   await action(h,"recover",{code:room.code,token:room.reconnectToken}),
   await action(h,"move",{code:room.code,index:4,sequence:oldSequence})
  ];
  for(const result of denied){
   assert.equal(result.ok,false);
   assert.equal(result.state,undefined);
   assert.equal(result.room,undefined);
  }
  const status=await pair(g,"status",{code});
  if(pilot==="1")assert.deepEqual(status,{ok:true,status:"expired"});
  else assert.equal(status.ok,false);
  const history=await get("/game-history",guest.cookie);
  assert.ok(!history.matches.some(match=>match.gameId==="tic-tac-toe"));
  await stop();
  const saved=await readFile(resolve(data,"couch","tic-tac-toe",room.code+".json"),"utf8");
  assert.ok(saved===checkpoint,"Disabled pilot changed the saved board");
 }
 console.log("PASS missing or disabled pilot flags preserve the untouched board and hide pairing and history");
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 assert.equal(yes(await pair(g,"status",{code})).status,"paired");
 assert.equal((await action(g,"recover",{code:room.code,token:room.reconnectToken})).ok,false);
 assert.equal((await action(h,"recover",{code:room.code,token:"0".repeat(48)})).ok,false);
 state=yes(await action(h,"recover",{code:room.code,token:room.reconnectToken})).state;
 assert.deepEqual(state.seats,oldSeats);assert.deepEqual(state.state.board,oldBoard);
 assert.ok(state.actionSequence>oldSequence);
 assert.equal((await action(h,"move",{code:room.code,index:4,sequence:oldSequence})).ok,false);
 for(const s of [h,g])assert.equal((await ack(s,"ludo:create",{code:"LOCK01",playerName:"Reserved",matchMode:"casual"})).ok,false);
 await move(4);await move(2);assert.equal(state.phase,"finished");assert.equal(state.state.winner,"X");
 const readHistory=async account=>{const result=await get("/game-history",account.cookie);return result.matches.filter(m=>m.gameId==="tic-tac-toe");};
 const a=await readHistory(owner),b=await readHistory(guest);assert.equal(a.length,1);assert.equal(b.length,1);assert.equal(a[0].id,b[0].id);
 const replay=await get("/game-history/"+a[0].id,guest.cookie);assert.equal(replay.archive.track.kind,"tic-tac-toe-board");assert.equal(JSON.stringify(replay).includes(room.reconnectToken),false);
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 assert.equal((await readHistory(owner)).length,1);
 state=yes(await action(h,"recover",{code:room.code,token:room.reconnectToken})).state;
 assert.equal(state.phase,"finished");state=yes(await action(h,"start",{code:room.code,sequence:state.actionSequence})).state;
 assert.equal(state.state.next,"O");
 yes(await pair(g,"withdraw",{code}));
 assert.equal((await action(h,"start",{code:room.code,sequence:state.actionSequence})).ok,false);
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 assert.equal(yes(await pair(g,"status",{code})).status,"withdrawn");
 assert.equal((await action(h,"recover",{code:room.code,token:room.reconnectToken})).ok,false);
 assert.equal((await readHistory(owner)).length,1);
 // Connect Four has the same durable identity and no raw recovery token on disk.
 const c4Invite=yes(await pair(h,"create",{game:"connect-four",matchMode:"casual"}));
 yes(await pair(g,"request",{code:c4Invite.code,game:"connect-four"}));
 const c4=yes(await pair(h,"approve",{code:c4Invite.code,bestOf:1})).room;
 let c4State=c4.state;
 h.on("connect-four:state",s=>c4State=s);
 yes(await ack(h,"connect-four:start",{code:c4.code}));
 const drop=async column=>yes(await ack(h,"connect-four:drop",{code:c4.code,column,expectedActionSequence:c4State.actionLog.at(-1).sequence}));
 await drop(0);await drop(1);
 const c4Seats=c4State.players.map(p=>p.id),c4Board=c4State.board,c4Sequence=c4State.actionLog.at(-1).sequence;
 assert.equal((await readFile(resolve(data,"couch","connect-four",c4.code+".json"),"utf8")).includes(c4.reconnectToken),false);
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 assert.equal(yes(await pair(g,"status",{code:c4Invite.code})).status,"paired");
 assert.equal((await ack(g,"connect-four:reconnect",{code:c4.code,reconnectToken:c4.reconnectToken})).ok,false);
 h.on("connect-four:state",s=>c4State=s);
 c4State=yes(await ack(h,"connect-four:reconnect",{code:c4.code,reconnectToken:c4.reconnectToken})).state;
 assert.deepEqual(c4State.players.map(p=>p.id),c4Seats);assert.deepEqual(c4State.board,c4Board);
 assert.ok(c4State.actionLog.at(-1).sequence>c4Sequence);
 assert.equal((await ack(h,"connect-four:drop",{code:c4.code,column:0,expectedActionSequence:c4Sequence})).ok,false);
 for(const col of [0,1,0,1,0])await drop(col);
 assert.equal(c4State.phase,"finished");assert.equal(c4State.winnerPlayerId,c4Seats[0]);
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 c4State=yes(await ack(h,"connect-four:reconnect",{code:c4.code,reconnectToken:c4.reconnectToken})).state;
 assert.equal(c4State.winnerPlayerId,c4Seats[0]);
 yes(await pair(g,"withdraw",{code:c4Invite.code}));
 await stop();await boot();h=await connect(owner.cookie);g=await connect(guest.cookie);
 assert.equal(yes(await pair(g,"status",{code:c4Invite.code})).status,"withdrawn");
 assert.equal((await ack(h,"connect-four:reconnect",{code:c4.code,reconnectToken:c4.reconnectToken})).ok,false);
 console.log("PASS authenticated Tic-Tac-Toe and Connect Four restart, seat locking, recovery, result preservation and persistent withdrawal");
}finally{await stop();await rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
