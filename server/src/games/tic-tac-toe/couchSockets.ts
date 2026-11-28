import type { Server, Socket } from "socket.io";
import type { Request } from "express";
import { getAuthenticatedAccount, getAccountSummaryById } from "../../platform/accounts.js";
import { getPublicAccessState } from "../../platform/publicAccess.js";
import { finalizeSession, type ArchiveStatus } from "../../platform/sessionArchive.js";
import { recordTicTacToeCouchReplay } from "./couchReplay.js";
import { TicTacToeCouchRoom, type CouchActor, type CouchPair } from "./couchRoom.js";

type Payload=ReturnType<TicTacToeCouchRoom["archivePayload"]>;
type Entry={room:TicTacToeCouchRoom;pairingCode:string;hostSocketId:string;updatedAt:number;archivePending?:Promise<void>;archiveRetry?:{status:ArchiveStatus;payload:Payload}};
function saveTerminal(e:Entry,status:ArchiveStatus):Promise<void>{
 if(e.archivePending)return e.archivePending;
 const record=e.archiveRetry??{status,payload:e.room.archivePayload()};e.archiveRetry=record;
 const p=record.payload;
 const task=finalizeSession("tic-tac-toe",p.code,p.createdAt,record.status,p,{winner:p.winnerPlayerId,matchMode:"casual",playStyle:"couch-coop",format:p.size+"x"+p.size})
  .then(async()=>{if(record.status==="completed")await recordTicTacToeCouchReplay(p);e.archiveRetry=undefined;}).finally(()=>{e.archivePending=undefined;});
 e.archivePending=task;return task;
}
function saveClosure(e:Entry){if(e.room.snapshot().phase==="closed")void saveTerminal(e,"host-ended").catch(error=>console.error("Tic-Tac-Toe closure archive failed",error));}

const rooms=new Map<string,Entry>();
const MAX_ROOMS=256;
const CLOSED_TTL=30*60*1000;
export const ticTacToeCouchEnabled=()=>process.env.HGR_COUCH_COOP_PILOT==="1"&&process.env.HGR_TIC_TAC_TOE_COUCH_DEV==="1";
function prune(){const now=Date.now();for(const [code,e] of rooms){const s=e.room.snapshot();if(!e.archivePending&&!e.archiveRetry&&(s.phase==="finished"||s.phase==="closed")&&now-e.updatedAt>CLOSED_TTL)rooms.delete(code);}}
function identity(socket:Socket):CouchActor|null{
 const account=getAuthenticatedAccount(socket.request as Request);
 return account?{accountId:account.id,socketId:socket.id,beta:socket.data.betaMode===true}:null;
}
function available(){return ticTacToeCouchEnabled()&&!getPublicAccessState().closed;}
export function hasTicTacToeCouchReservation(id:string,exceptCode?:string){
 return [...rooms.values()].some(e=>e.room.code!==exceptCode&&e.room.reserves(id));
}
export function bindTicTacToeCouchRoom(socket:Socket,pair:CouchPair,names:{host:string;guest:string},pairingCode:string){
 if(!available())return null;
 const actor=identity(socket);if(!actor||actor.beta)return null;
 prune();
 if(rooms.size>=MAX_ROOMS||[...rooms.values()].some(e=>e.pairingCode===pairingCode)||pair.hostAccountId===pair.guestAccountId||[pair.hostAccountId,pair.guestAccountId].some(id=>hasTicTacToeCouchReservation(id)))return null;
 try{
  const room=new TicTacToeCouchRoom(actor,pair,names);
  if(rooms.has(room.code))return null;
  const result={ok:true,game:"tic-tac-toe" as const,code:room.code,reconnectToken:room.hostRecoveryToken(actor),state:room.snapshot()};
  rooms.set(room.code,{room,pairingCode,hostSocketId:socket.id,updatedAt:Date.now()});
  return result;
 }catch{return null;}
}
function push(io:Server,e:Entry){e.updatedAt=Date.now();if(e.hostSocketId)io.to(e.hostSocketId).emit("tic-tac-toe:couch-state",e.room.snapshot());}
export function ticTacToeGuestStatus(pairingCode:string,id:string){
 prune();
 const e=[...rooms.values()].find(e=>e.pairingCode===pairingCode&&e.room.accountIds()[1]===id);
 if(!e)return null;const s=e.room.snapshot();return {roomCode:e.room.code,withdrawn:s.consentWithdrawn,phase:s.phase};
}
export function withdrawTicTacToeGuest(io:Server,socket:Socket,roomCode:string){
 const actor=identity(socket),e=rooms.get(roomCode);if(!actor||actor.beta||!e||e.room.accountIds()[1]!==actor.accountId)return false;
 try{e.room.withdraw(actor);push(io,e);saveClosure(e);return true;}catch{return false;}
}
export function registerTicTacToeCouchSockets(io:Server,socket:Socket,hasReservedGame:(id:string,exceptCode?:string)=>boolean){
 const reject=()=>({ok:false,reason:"Tic-Tac-Toe session unavailable."});
 socket.on("tic-tac-toe:couch-action",(action:unknown,payload:unknown,ack:unknown)=>{
  if(typeof ack!=="function")return;
  if(!available()||!payload||typeof payload!=="object")return ack(reject());
  const actor=identity(socket),p=payload as {code?:unknown;token?:unknown;sequence?:unknown;index?:unknown};
  if(!actor||actor.beta||typeof p.code!=="string"||!/^[A-F0-9]{12}$/.test(p.code))return ack(reject());
  const e=rooms.get(p.code);if(!e)return ack(reject());
  const bothAvailable=()=>e.room.accountIds().every(id=>!!getAccountSummaryById(id)&&!hasReservedGame(id,e.room.code));
  try{
   if(action==="recover"){
    if(typeof p.token!=="string"||p.token.length!==48||!bothAvailable())return ack(reject());
    const state=e.room.recover(actor,p.token);e.hostSocketId=socket.id;push(io,e);return ack({ok:true,state});
   }
   if(!e.room.isHost(actor))return ack(reject());
   if(action==="withdraw"){const state=e.room.withdraw(actor);push(io,e);saveClosure(e);return ack({ok:true,state});}
   if(typeof p.sequence!=="number")return ack(reject());
   if(action==="start"){
    if(e.archivePending||e.archiveRetry){const retry=e.archiveRetry?.status??"completed";void saveTerminal(e,retry).then(()=>ack({ok:false,reason:"Previous result saved. Select Play again."}),()=>ack({ok:false,reason:"Previous result is not yet saved. Try again."}));return;}
    if(!bothAvailable())return ack({ok:false,reason:"One of the paired accounts has another unfinished game."});
    const state=e.room.start(actor,p.sequence);push(io,e);return ack({ok:true,state});
   }
   if(action==="move"&&typeof p.index==="number"){
    const state=e.room.move(actor,p.index,p.sequence);push(io,e);if(state.phase==="finished"){void saveTerminal(e,"completed").then(()=>ack({ok:true,state}),()=>ack({ok:false,reason:"Result archive unavailable. Retry before rematch.",state}));return;}return ack({ok:true,state});
   }
   return ack(reject());
  }catch{return ack(reject());}
 });
 socket.on("disconnect",()=>{for(const e of rooms.values())if(e.hostSocketId===socket.id){e.room.disconnect(socket.id);e.hostSocketId="";e.updatedAt=Date.now();}});
}

/** Control bulk snapshot includes disconnected active developer rooms. */
export function getTicTacToeCouchBulkRoomState(){
 const active=[...rooms.values()].filter(e=>["lobby","playing"].includes(e.room.snapshot().phase));
 return {count:active.length,protected:0,rooms:active.map(e=>({game:"tic-tac-toe",code:e.room.code,createdAt:e.room.createdAt,startedAt:e.room.archivePayload().startedAt}))};
}
export function getTicTacToeCouchRoomCount(){return getTicTacToeCouchBulkRoomState().count;}
export async function closeTicTacToeCouchRoom(io:Server,code:string,createdAt:number,_reason:string):Promise<boolean>{
 const e=rooms.get(code);
 if(!e||e.room.createdAt!==createdAt||!["lobby","playing"].includes(e.room.snapshot().phase))return false;
 e.room.closeByOwner();push(io,e);
 await saveTerminal(e,"incomplete");return true;
}
