import assert from "node:assert/strict";
import {createLudoCouchEngine} from "../server/src/games/ludo/handlers.ts";
import {registerProgressionIdentity} from "../server/src/platform/progression.ts";
const roster=[{accountId:"host",name:"Host"},{accountId:"guest",name:"Guest"},{accountId:"third",name:"Third"},{accountId:"fourth",name:"Fourth"}];
for(const [socket,accountId,beta] of [["h","host",false],["h2","host",false],["g","guest",false],["x","outsider",false],["beta","host",true]])registerProgressionIdentity(socket,()=>({accountId,beta}));
assert.equal(createLudoCouchEngine("g",roster),null);
assert.equal(createLudoCouchEngine("beta",roster),null);
assert.equal(createLudoCouchEngine("h",[roster[0],roster[0]]),null);
assert.equal(createLudoCouchEngine("h",[roster[0]]),null);
for(const size of [2,3,4]){
 const engine=createLudoCouchEngine("h",roster.slice(0,size));assert.ok(engine);
 let s=engine.snapshot();const ids=s.players.map(p=>p.id);
 assert.equal(s.players.length,size);assert.equal(new Set(ids).size,size);
 assert.ok(ids.every(id=>id.startsWith("ludo-local-")));
 assert.equal(JSON.stringify(s).includes(engine.recoveryToken),false);
 const action=(name,piece)=>{const reply=engine.act("h",s.actionSequence,name,piece);assert.equal(reply.ok,true,reply.reason);s=reply.state;};
 assert.equal(engine.act("g",s.actionSequence,"start").ok,false);
 action("start");assert.equal(s.phase,"ordering");
 const oldRandom=Math.random;let i=0;
 Math.random=()=>i++===0?0.99:0;
 try{for(let turn=0;turn<size;turn++)action("roll");}finally{Math.random=oldRandom;}
 assert.equal(s.phase,"playing");assert.equal(s.currentTurnPlayerId,ids[0]);
 Math.random=()=>0.99;
 try{action("roll");}finally{Math.random=oldRandom;}
 assert.equal(s.legalPieceIds.length,4);const old=s.actionSequence;
 action("move",s.legalPieceIds[0]);assert.equal(s.players[0].pieces[0].steps,0);
 assert.equal(engine.act("h",old,"roll").ok,false);
 engine.disconnect("h");assert.equal(engine.reserves("guest"),true);
 assert.equal(engine.recover("g",engine.recoveryToken).ok,false);
 assert.equal(engine.recover("h2","wrong").ok,false);
 const recovered=engine.recover("h2",engine.recoveryToken);assert.equal(recovered.ok,true);assert.deepEqual(recovered.state.players.map(p=>p.id),ids);
 assert.equal(engine.act("h",recovered.state.actionSequence,"roll").ok,false);
 assert.equal(engine.withdraw("x"),false);assert.equal(engine.withdraw("g"),true);
 assert.equal(engine.reserves("host"),false);assert.equal(engine.snapshot().winnerPlayerId,null);
 assert.equal(engine.recover("h",engine.recoveryToken).ok,false);
}
console.log("PASS isolated Ludo shared-screen engine: 2/3/4 stable seats, authoritative turns, stale inputs, recovery and consent");

// The coordinator accepts requests from verified sockets, never a roster
// copied from the host's payload. Exercise every supported size.
const {createLudoCouchPairing}=await import("../server/src/games/ludo/couchPairing.ts");
for(const id of ["third","fourth"])registerProgressionIdentity(id,()=>({accountId:id,beta:false}));
const unavailable=new Set(), names=new Map(roster.map(p=>[p.accountId,p.name]));
let time=1000,bound=null,bindings=0;
const pairing=createLudoCouchPairing({
 now:()=>time, available:id=>!unavailable.has(id)&&!bound?.reserves(id),
 displayName:id=>names.get(id),codeInUse:()=>false,
 bind:(engine,accounts)=>{
   assert.deepEqual(accounts,roster.slice(0,accounts.length).map(p=>p.accountId));
   assert.ok(Object.isFrozen(accounts));
   bindings++;bound=engine;return true;
 }
});
for(const mode of ["ranked","tournament","custom"])assert.equal(pairing.create("h",2,mode),null);
for(const size of [0,1,2.5,5])assert.equal(pairing.create("h",size,"casual"),null);
for(const socket of ["beta","unverified"])assert.equal(pairing.create(socket,2,"casual"),null);
for(const size of [2,3,4]){
 const {code}=pairing.create("h",size,"casual");assert.match(code,/^[A-F0-9]{10}$/);
 assert.equal(pairing.request("h2",code,size),false);
 assert.equal(pairing.request("g",code,size+1),false);
 assert.equal(pairing.request("beta",code,size),false);
 assert.equal(pairing.inspect("g",code),null);
 assert.equal(pairing.approve("h",code),null);
 const guests=["g","third","fourth"].slice(0,size-1);
 for(const socket of guests){
   assert.equal(pairing.request(socket,code,size),true);
   assert.equal(pairing.request(socket,code,size),true);
   assert.equal(pairing.create(socket,2,"casual"),null);
   assert.equal(pairing.approve(socket,code),null);
 }
 const preview=pairing.inspect("h",code);
 assert.deepEqual(preview.guests,roster.slice(1,size).map(p=>p.name));
 preview.guests[0]="Wrong";
 const room=pairing.approve("h",code);
 assert.equal(pairing.approve("h",code),null);
 assert.equal(room.state.players.length,size);
 assert.equal(room.state.players[1].name,"Guest");
 assert.equal(room.state.matchMode,"casual");
 assert.equal(JSON.stringify(room.state).includes(room.reconnectToken),false);
 assert.equal(JSON.stringify(room.state).includes("accountId"),false);
 assert.equal(pairing.create("g",2,"casual"),null);
 assert.equal(bound.act("h",0,"start").ok,true);
 assert.equal(bound.withdraw(guests.at(-1)),true);
 assert.equal(bound.reserves("host"),false);
 assert.equal(bound.recover("h",room.reconnectToken).ok,false);
}
assert.equal(bindings,3);
for(const conflict of ["expired","renamed","disconnected","occupied","withdrawn"]){
 const {code}=pairing.create("h",2,"casual");
 assert.ok(pairing.request("g",code,2));
 if(conflict==="expired")time+=300_000;
 if(conflict==="renamed")names.set("guest","Changed");
 if(conflict==="occupied")unavailable.add("guest");
 if(conflict==="disconnected")registerProgressionIdentity("g",()=>null);
 if(conflict==="withdrawn")assert.ok(pairing.cancel("g",code));
 assert.equal(pairing.approve("h",code),null);
 unavailable.clear();names.set("guest","Guest");
 registerProgressionIdentity("g",()=>({accountId:"guest",beta:false}));
 assert.equal(pairing.approve("h",code),null);
}
assert.equal(bindings,3);
console.log("PASS Ludo verified 2–4 player invitations, one-time consent, identity and reservation rechecks");
