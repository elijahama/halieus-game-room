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
