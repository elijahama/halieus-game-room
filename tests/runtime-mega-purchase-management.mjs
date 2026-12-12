import assert from "node:assert/strict";
import { createInitialGameState } from "../shared/games/mega-board/game-state.ts";
import { BOARD_SPACES, isPropertyBoardSpace } from "../shared/games/mega-board/board.ts";
import { canRaisePurchaseFunds } from "../shared/games/mega-board/purchase-management.ts";
import { rooms } from "../server/src/games/mega-board/state/rooms.ts";
import { registerAssetHandlers } from "../server/src/games/mega-board/handlers/assetHandlers.ts";
import { registerPurchaseHandlers } from "../server/src/games/mega-board/handlers/purchaseHandlers.ts";

const code="PURCH1", players=["buyer","opponent"].map(id=>({id,name:id,isAi:false,isConnected:true}));
const state=createInitialGameState(code,players);
state.phase="playing";state.turnPhase="purchase";state.currentPlayerIndex=0;
const buyer=state.players[0];buyer.autopilotEnabled=false;buyer.isBankrupt=false;
const properties=BOARD_SPACES.filter(isPropertyBoardSpace);
const landed=properties[0], owned=properties.find(p=>p.mortgage>=10&&p.id!==landed.id);
state.pendingPurchase={playerId:buyer.id,spaceId:landed.id,price:landed.price};
buyer.cash=landed.price-1;buyer.position=landed.position;
buyer.properties=[owned.id];state.propertyOwners[owned.id]=buyer.id;
const pending={...state.pendingPurchase};
assert.equal(canRaisePurchaseFunds(state,buyer.id),true);
assert.equal(canRaisePurchaseFunds(state,"opponent"),false);
assert.equal(canRaisePurchaseFunds({...state,pendingCard:{}},buyer.id),false);
assert.equal(canRaisePurchaseFunds({...state,pendingDebt:{}},buyer.id),false);
assert.equal(canRaisePurchaseFunds({...state,pauseState:{}},buyer.id),false);
assert.equal(canRaisePurchaseFunds({...state,turnPhase:"roll"},buyer.id),false);
const io={to(){return{emit(){}}},emit(){}};
const handlers=new Map();
for(const p of players){
 const map=new Map();const socket={id:p.id,on(event,callback){map.set(event,callback)}};
 registerAssetHandlers(io,socket);registerPurchaseHandlers(io,socket);handlers.set(p.id,map);
}
rooms.set(code,{code,hostId:buyer.id,started:true,gameState:state,players,createdAt:Date.now(),updatedAt:Date.now(),ranked:false,blitz:false,betaTournamentTest:true});
function call(id,event,payload={}){
 const fn=handlers.get(id).get(event);assert.equal(typeof fn,"function",event);
 let result;fn({code,...payload},reply=>{result=reply});assert.ok(result,event);return result;
}
try{
 assert.equal(call("opponent","game:mortgage",{spaceId:owned.id}).ok,false);
 assert.equal(call(buyer.id,"game:purchase").ok,false);
 assert.equal(call(buyer.id,"game:mortgage",{spaceId:landed.id}).ok,false);
 const before=buyer.cash;
 const result=call(buyer.id,"game:mortgage",{spaceId:owned.id});
 assert.equal(result.ok,true,result.reason);assert.equal(buyer.cash,before+owned.mortgage);
 assert.deepEqual(state.pendingPurchase,pending);assert.equal(state.turnPhase,"purchase");
 assert.equal(call(buyer.id,"game:unmortgage",{spaceId:owned.id}).ok,false);
 const purchase=call(buyer.id,"game:purchase");assert.equal(purchase.ok,true,purchase.reason);
 assert.equal(state.propertyOwners[landed.id],buyer.id);assert.equal(state.pendingPurchase,null);
 console.log("PASS pending purchase remains authoritative during mortgage and can be completed after raising funds");
}finally{rooms.delete(code);}
