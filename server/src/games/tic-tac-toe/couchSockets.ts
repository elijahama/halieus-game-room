import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, fsyncSync, closeSync } from "node:fs";
import { resolve } from "node:path";
import { getHalieusDataRoot } from "../../platform/dataPaths.js";
import type { Server, Socket } from "socket.io";
import type { Request } from "express";
import { getAuthenticatedAccount, getAccountSummaryById } from "../../platform/accounts.js";
import { getPublicAccessState } from "../../platform/publicAccess.js";
import { finalizeSession, type ArchiveStatus } from "../../platform/sessionArchive.js";
import { recordTicTacToeCouchReplay } from "./couchReplay.js";
import { TicTacToeCouchRoom, type CouchActor, type CouchPair } from "./couchRoom.js";

type Payload=ReturnType<TicTacToeCouchRoom["archivePayload"]>;
type Entry={room:TicTacToeCouchRoom;pairingCode:string;hostSocketId:string;updatedAt:number;terminalStatus?:ArchiveStatus;blocked?:boolean;archivePending?:Promise<void>;archiveRetry?:{status:ArchiveStatus;payload:Payload}};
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
const storage=()=>resolve(getHalieusDataRoot()??resolve(process.cwd(),"data"),"couch","tic-tac-toe");
const checkpointPath=(code:string)=>resolve(storage(),code+".json");
function persist(e:Entry){
 const root=storage();mkdirSync(root,{recursive:true,mode:0o700});
 const path=checkpointPath(e.room.code),temp=path+".tmp";
 const data=JSON.stringify({version:1,room:e.room.checkpoint(),pairingCode:e.pairingCode,updatedAt:e.updatedAt,terminalStatus:e.terminalStatus??null});
 const fd=openSync(temp,"w",0o600);
 try{writeFileSync(fd,data,"utf8");fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(temp,path);
}
function commit(e:Entry){
 e.updatedAt=Date.now();
 try{persist(e);e.blocked=false;}catch(error){e.blocked=true;console.error("Tic-Tac-Toe checkpoint write failed",error);throw error;}
}
export async function loadTicTacToeCouchRooms(){
 if(!ticTacToeCouchEnabled())return;
 mkdirSync(storage(),{recursive:true,mode:0o700});
 const files=readdirSync(storage()).filter(name=>/^[A-F0-9]{12}\.json$/.test(name));
 if(files.length>MAX_ROOMS)throw Error("Too many Tic-Tac-Toe recovery checkpoints");
 for(const name of files){
  const raw=JSON.parse(readFileSync(resolve(storage(),name),"utf8"));
  if(raw.version!==1||!Number.isSafeInteger(raw.updatedAt)||raw.updatedAt<=0||!/^[A-F0-9]{10}$/.test(raw.pairingCode))throw Error("Invalid Tic-Tac-Toe checkpoint envelope");
  const room=TicTacToeCouchRoom.restore(raw.room);
  if(name!==room.code+".json"||rooms.has(room.code)||[...rooms.values()].some(e=>e.pairingCode===raw.pairingCode))throw Error("Duplicate Tic-Tac-Toe recovery identity");
  const phase=room.snapshot().phase;
  const terminalStatus=raw.terminalStatus??undefined;
  if(phase==="finished"?terminalStatus!=="completed":phase==="closed"?terminalStatus!=="host-ended"&&terminalStatus!=="incomplete":terminalStatus!==undefined)throw Error("Invalid Tic-Tac-Toe terminal checkpoint");
  const e:Entry={room,pairingCode:raw.pairingCode,hostSocketId:"",updatedAt:raw.updatedAt,terminalStatus};
  if(room.accountIds().some(id=>room.reserves(id)&&hasTicTacToeCouchReservation(id)))throw Error("Conflicting Tic-Tac-Toe recovery reservations");
  rooms.set(room.code,e);
  // Idempotent canonical session and replay writes reconcile crashes between stores.
  if(terminalStatus)await saveTerminal(e,terminalStatus);
 }
 prune();
}

const MAX_ROOMS=256;
const CLOSED_TTL=30*60*1000;
export const ticTacToeCouchEnabled=()=>process.env.HGR_COUCH_COOP_PILOT==="1"&&process.env.HGR_TIC_TAC_TOE_COUCH_DEV==="1";
function prune(){const now=Date.now();for(const [code,e] of rooms){const s=e.room.snapshot();if(!e.blocked&&!e.archivePending&&!e.archiveRetry&&(s.phase==="finished"||s.phase==="closed")&&now-e.updatedAt>CLOSED_TTL){try{unlinkSync(checkpointPath(code));rooms.delete(code);}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")rooms.delete(code);else console.error("Tic-Tac-Toe checkpoint cleanup failed",error);}}}}
export function hasTicTacToeCouchPairingCode(code:string){prune();return [...rooms.values()].some(e=>e.pairingCode===code);}
function identity(socket:Socket):CouchActor|null{
 const account=getAuthenticatedAccount(socket.request as Request);
 return account?{accountId:account.id,socketId:socket.id,beta:socket.data.betaMode===true}:null;
}
function available(){return ticTacToeCouchEnabled()&&!getPublicAccessState().closed;}
export function hasTicTacToeCouchReservation(id:string,exceptCode?:string){
 return [...rooms.values()].some(e=>e.room.code!==exceptCode&&(e.room.reserves(id)||(e.blocked&&e.room.accountIds().includes(id))));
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
  const entry:Entry={room,pairingCode,hostSocketId:socket.id,updatedAt:Date.now()};
  commit(entry);rooms.set(room.code,entry);
  return result;
 }catch{return null;}
}
function push(io:Server,e:Entry){e.updatedAt=Date.now();if(e.hostSocketId)io.to(e.hostSocketId).emit("tic-tac-toe:couch-state",e.room.snapshot());}
export function ticTacToeGuestStatus(pairingCode:string,id:string){
 prune();
 const e=[...rooms.values()].find(e=>e.pairingCode===pairingCode&&e.room.accountIds()[1]===id);
 if(!e)return null;const s=e.room.snapshot();return {roomCode:e.room.code,withdrawn:s.consentWithdrawn&&!e.blocked,phase:s.phase};
}
export function withdrawTicTacToeGuest(io:Server,socket:Socket,roomCode:string){
 const actor=identity(socket),e=rooms.get(roomCode);if(!actor||actor.beta||!e||e.room.accountIds()[1]!==actor.accountId)return false;
 try{e.room.withdraw(actor);if(e.room.snapshot().phase==="closed")e.terminalStatus??="host-ended";commit(e);push(io,e);saveClosure(e);return true;}catch{return false;}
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
    const wasBlocked=e.blocked;
    const state=e.room.recover(actor,p.token);e.hostSocketId=socket.id;commit(e);
    // Startup already reconciles terminal archives. Retry only an outstanding
    // write, not a successfully archived result on every transport recovery.
    if(e.terminalStatus&&(wasBlocked||e.archiveRetry)&&!e.archivePending)void saveTerminal(e,e.terminalStatus).catch(error=>console.error("Tic-Tac-Toe recovery archive failed",error));
    push(io,e);return ack({ok:true,state});
   }
   if(!e.room.isHost(actor))return ack(reject());
   if(e.blocked){commit(e);if(e.terminalStatus)void saveTerminal(e,e.terminalStatus).catch(error=>console.error("Tic-Tac-Toe archive retry failed",error));push(io,e);return ack({ok:false,reason:"Room checkpoint recovered. Retry your action."});}
   if(action==="withdraw"){const state=e.room.withdraw(actor);if(state.phase==="closed")e.terminalStatus??="host-ended";commit(e);push(io,e);saveClosure(e);return ack({ok:true,state});}
   if(typeof p.sequence!=="number")return ack(reject());
   if(action==="start"){
    if(e.archivePending||e.archiveRetry){const retry=e.archiveRetry?.status??"completed";void saveTerminal(e,retry).then(()=>ack({ok:false,reason:"Previous result saved. Select Play again."}),()=>ack({ok:false,reason:"Previous result is not yet saved. Try again."}));return;}
    if(!bothAvailable())return ack({ok:false,reason:"One of the paired accounts has another unfinished game."});
    const state=e.room.start(actor,p.sequence);e.terminalStatus=undefined;commit(e);push(io,e);return ack({ok:true,state});
   }
   if(action==="move"&&typeof p.index==="number"){
    const state=e.room.move(actor,p.index,p.sequence);if(state.phase==="finished")e.terminalStatus="completed";commit(e);push(io,e);if(state.phase==="finished"){void saveTerminal(e,"completed").then(()=>ack({ok:true,state}),()=>ack({ok:false,reason:"Result archive unavailable. Retry before rematch.",state}));return;}return ack({ok:true,state});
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
 if(!e||e.room.createdAt!==createdAt)return false;
 if(e.blocked&&e.terminalStatus==="incomplete"){commit(e);push(io,e);await saveTerminal(e,"incomplete");return true;}
 if(!["lobby","playing"].includes(e.room.snapshot().phase))return false;
 e.room.closeByOwner();e.terminalStatus="incomplete";commit(e);push(io,e);
 await saveTerminal(e,"incomplete");return true;
}
