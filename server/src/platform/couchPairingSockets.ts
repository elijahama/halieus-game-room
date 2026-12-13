import type { Server, Socket } from "socket.io";
import type { Request } from "express";
import { canPairGame, getAuthenticatedAccount, getAccountSummaryById } from "./accounts.js";
import { getPublicAccessState } from "./publicAccess.js";
import { bindConnectFourCouchRoom, getConnectFourCouchGuestStatus, withdrawConnectFourCouchConsent, hasConnectFourCouchPairingCode } from "../games/connect-four/handlers.js";
import { bindTicTacToeCouchRoom, ticTacToeCouchEnabled, ticTacToeGuestStatus, withdrawTicTacToeGuest, hasTicTacToeCouchPairingCode } from "../games/tic-tac-toe/couchSockets.js";
import { CouchPairingRegistry } from "./couchPairing.mjs";
import { createCouchPairingBoundary } from "./couchPairingBoundary.mjs";

type Action="create"|"request"|"inspect"|"approve"|"cancel"|"status"|"withdraw";
type Payload={code?:unknown;game?:unknown;matchMode?:unknown;bestOf?:unknown;boardSize?:unknown};
type Context={socket:Socket;source:string;payload:Payload;room?:NonNullable<ReturnType<typeof bindConnectFourCouchRoom>|ReturnType<typeof bindTicTacToeCouchRoom>>};
type Pair={hostAccountId:string;guestAccountId:string;game:string;boardSize?:number};
type Reply={ok:boolean;reason?:string;[key:string]:unknown};
const registry=new CouchPairingRegistry({codeInUse:(code:unknown)=>typeof code==="string"&&(hasConnectFourCouchPairingCode(code)||hasTicTacToeCouchPairingCode(code))});
const statusLimits=new Map<string,{count:number;until:number}>();
const unavailable=():Reply=>({ok:false,reason:"Pairing unavailable."});
function codeOf(value:unknown){return typeof value==="string"&&value.length<=11?value.trim().toUpperCase().replace("-",""):"";}
function authenticate(context:Context){const a=getAuthenticatedAccount(context.socket.request as Request);return a?{id:a.id,beta:context.socket.data.betaMode===true}:null;}
function statusAllowed(id:string,source:string) {
 const now=Date.now();for(const [key,value] of statusLimits)if(value.until<=now)statusLimits.delete(key);
 const keys=[["account:"+id,20],["source:"+source,80]] as const;
 if(statusLimits.size+keys.filter(([k])=>!statusLimits.has(k)).length>4096||keys.some(([k,max])=>(statusLimits.get(k)?.count??0)>=max))return false;
 for(const [k] of keys){const b=statusLimits.get(k);if(b)b.count++;else statusLimits.set(k,{count:1,until:now+60000});}return true;
}
/** Default-off pilot. Live-room visibility is not a full cross-game seat lock;
 * never enable in production until the cross-game exclusivity gate is complete. */
export function createCouchSocketRegistration(io:Server, isInLiveRoom:(accountId:string)=>boolean, enabled=process.env.HGR_COUCH_COOP_PILOT==="1"){
 const eligible=(id:string)=>enabled&&!getPublicAccessState().closed&&!!getAccountSummaryById(id)&&!isInLiveRoom(id);
 const boundary=createCouchPairingBoundary({registry,authenticate,eligible,enabledGames:ticTacToeCouchEnabled()?["connect-four","tic-tac-toe"]:["connect-four"],getName:(id:string)=>getAccountSummaryById(id)?.displayName??null,
  bind:(context:Context,pair:Pair)=>{
   const host=getAccountSummaryById(pair.hostAccountId),guest=getAccountSummaryById(pair.guestAccountId);
   if(!host||!guest||!canPairGame(host.id,pair.game,"host")||!canPairGame(guest.id,pair.game,"join"))return false;
   const names={host:host.displayName,guest:guest.displayName};
   const room=pair.game==="tic-tac-toe"?bindTicTacToeCouchRoom(context.socket,pair,names,codeOf(context.payload.code)):bindConnectFourCouchRoom(context.socket.id,pair,names,context.payload.bestOf,codeOf(context.payload.code));
   if(!room)return false;context.room=room;return true;
  }});
 return (socket:Socket)=>{
  socket.on("couch:capability",(ack:unknown)=>{if(typeof ack==="function")ack({enabled:enabled&&!getPublicAccessState().closed,ticTacToe:enabled&&ticTacToeCouchEnabled()&&!getPublicAccessState().closed});});
  socket.on("couch:pair",(action:Action,payload:Payload,ack:unknown)=>{
   if(typeof ack!=="function")return;
   if(!enabled||getPublicAccessState().closed||!payload||typeof payload!=="object")return ack(unavailable());
   const context:Context={socket,source:socket.handshake.address,payload};
   const identity=authenticate(context);
   if(!identity||identity.beta)return ack(unavailable());
   if(action==="status"||action==="withdraw"){
    if(!statusAllowed(identity.id,context.source))return ack(unavailable());
    const code=codeOf(payload.code);if(!/^[0-9A-F]{10}$/.test(code))return ack(unavailable());
    const ticTacToe=ticTacToeCouchEnabled()?ticTacToeGuestStatus(code,identity.id):null;
    if(ticTacToe){if(action==="withdraw")return ack(ticTacToe.withdrawn||withdrawTicTacToeGuest(io,socket,ticTacToe.roomCode)?{ok:true}:unavailable());return ack({ok:true,status:ticTacToe.withdrawn?"withdrawn":"paired",phase:ticTacToe.phase});}
    const room=getConnectFourCouchGuestStatus(code,identity.id);
    if(action==="withdraw")return ack(room?(room.withdrawn||withdrawConnectFourCouchConsent(io,room.roomCode,identity.id)?{ok:true}:unavailable()):registry.guestPending(code,identity.id)&&registry.cancel(code,identity.id)?{ok:true}:unavailable());
    return ack(room?{ok:true,status:room.withdrawn?"withdrawn":"paired",phase:room.phase}:registry.guestPending(code,identity.id)?{ok:true,status:"pending"}:{ok:true,status:"expired"});
   }
   if ((action==="create" || action==="request") &&
       !canPairGame(identity.id, String(payload.game ?? "connect-four"), action==="create" ? "host" : "join"))
     return ack(unavailable());
   const result=boundary(context,action,payload);
   if(action==="approve"&&result.ok&&context.room)return ack({...result,room:context.room});
   return ack(result);
  });
 };
}
